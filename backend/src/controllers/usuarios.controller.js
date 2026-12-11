const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs').promises;
const path = require('path');
const { pool } = require('../config/db');
const { HttpError, requerir, validarContrasena, armarSet, tienePermiso } = require('../utils/helpers');

const COLS = `u.id, u.tipo_documento, u.documento, u.nombre, u.telefono, u.correo, u.foto, u.estado, u.verificada,
              u.fecha_verificacion, u.rol_id, r.nombre AS rol, u.fecha_registro`;
const DIRECTORIO_FOTOS = path.join(__dirname, '..', '..', '..', 'frontend', 'public', 'uploads', 'avatars');

function tipoImagen(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

// La foto es opcional y solo se acepta si fue subida como archivo con /api/usuarios/foto.
const RUTA_FOTO_SUBIDA = /^\/uploads\/avatars\/[a-f0-9]{32}\.(jpg|png|webp)$/;
function normalizarFoto(valor) {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '') return null;
  if (typeof valor !== 'string' || !RUTA_FOTO_SUBIDA.test(valor)) {
    throw new HttpError(400, 'La foto debe subirse como archivo JPG, PNG o WebP (máximo 2 MB)');
  }
  return valor;
}

exports.subirFoto = async (req, res) => {
  if (req.usuario.rol !== 'clienta' && req.usuario.rol !== 'administradora' &&
      !tienePermiso(req, 'gestionar_clientas')) {
    throw new HttpError(403, 'Tu cuenta no tiene permiso para subir fotos de cuentas');
  }
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Selecciona una imagen válida');
  if (req.body.length > 2 * 1024 * 1024) throw new HttpError(413, 'La foto no puede superar los 2 MB');
  const extension = tipoImagen(req.body);
  if (!extension) throw new HttpError(400, 'La foto debe ser JPEG, PNG o WebP');
  const nombre = `${crypto.randomBytes(16).toString('hex')}.${extension}`;
  await fs.mkdir(DIRECTORIO_FOTOS, { recursive: true });
  await fs.writeFile(path.join(DIRECTORIO_FOTOS, nombre), req.body, { flag: 'wx' });
  res.status(201).json({ ok: true, foto: `/uploads/avatars/${nombre}` });
};

function leerArreglo(valor, campo) {
  if (valor === undefined) return undefined;
  if (typeof valor === 'string') {
    try { valor = JSON.parse(valor); } catch (_) {
      throw new HttpError(400, `${campo} debe ser un arreglo válido`);
    }
  }
  if (!Array.isArray(valor)) throw new HttpError(400, `${campo} debe ser un arreglo`);
  return valor;
}

function normalizarIds(ids, campo) {
  if (ids === undefined) return undefined;
  const normalizados = ids.map((id) => {
    if ((typeof id !== 'number' && typeof id !== 'string') || !/^\d+$/.test(String(id))) {
      throw new HttpError(400, `Cada elemento de ${campo} debe ser un id válido`);
    }
    const numero = Number(id);
    if (!Number.isSafeInteger(numero) || numero < 1) {
      throw new HttpError(400, `Cada elemento de ${campo} debe ser un id válido`);
    }
    return numero;
  });
  if (new Set(normalizados).size !== normalizados.length) {
    throw new HttpError(400, `${campo} no debe contener elementos duplicados`);
  }
  return normalizados;
}

function normalizarPermisos(permisos) {
  if (permisos === undefined) return undefined;
  const normalizados = permisos.map((nombre) => {
    if (typeof nombre !== 'string' || !nombre.trim()) {
      throw new HttpError(400, 'Cada permiso debe ser un nombre válido');
    }
    return nombre.trim();
  });
  if (new Set(normalizados).size !== normalizados.length) {
    throw new HttpError(400, 'permisos no debe contener nombres duplicados');
  }
  return normalizados;
}

async function validarCargos(conn, cargoIds) {
  const [disponibles] = await conn.query(
    `SELECT id_cargo FROM cargos WHERE activo = 1 AND id_cargo IN (${cargoIds.map(() => '?').join(',')})`,
    cargoIds);
  if (disponibles.length !== cargoIds.length) throw new HttpError(400, 'La lista contiene cargos inexistentes o inactivos');
}

async function validarPermisos(conn, permisos) {
  if (!permisos.length) return;
  const [disponibles] = await conn.query(
    `SELECT nombre FROM permisos WHERE nombre IN (${permisos.map(() => '?').join(',')})`, permisos);
  if (disponibles.length !== permisos.length) throw new HttpError(400, 'La lista contiene permisos inexistentes');
}

async function guardarCargos(conn, usuarioId, cargoIds) {
  await conn.query('DELETE FROM usuario_cargos WHERE id_usuario = ?', [usuarioId]);
  for (const cargoId of cargoIds) {
    await conn.query('INSERT INTO usuario_cargos (id_usuario, id_cargo) VALUES (?,?)', [usuarioId, cargoId]);
  }
}

async function guardarPermisos(conn, usuarioId, permisos) {
  await conn.query(
    `INSERT INTO usuario_permisos_config (id_usuario, personalizado) VALUES (?,1)
     ON DUPLICATE KEY UPDATE personalizado = 1`, [usuarioId]);
  await conn.query('DELETE FROM usuario_permisos WHERE id_usuario = ?', [usuarioId]);
  if (!permisos.length) return;
  const [disponibles] = await conn.query(
    `SELECT id, nombre FROM permisos WHERE nombre IN (${permisos.map(() => '?').join(',')})`, permisos);
  if (disponibles.length !== permisos.length) throw new HttpError(400, 'La lista contiene permisos inexistentes');
  for (const permiso of disponibles) {
    await conn.query('INSERT INTO usuario_permisos (id_usuario, id_permiso) VALUES (?,?)', [usuarioId, permiso.id]);
  }
}

async function adjuntarRelaciones(cuentas) {
  if (!cuentas.length) return cuentas;
  const ids = cuentas.map((cuenta) => Number(cuenta.id));
  const rolIds = [...new Set(cuentas.map((cuenta) => Number(cuenta.rol_id)))];
  const placeholders = ids.map(() => '?').join(',');
  const [cargos, configuraciones, permisosUsuarios, permisosRoles] = await Promise.all([
    pool.query(
      `SELECT uc.id_usuario, c.id_cargo, c.nombre
       FROM usuario_cargos uc JOIN cargos c ON c.id_cargo = uc.id_cargo
       WHERE uc.id_usuario IN (${placeholders}) AND c.activo = 1 ORDER BY c.nombre`, ids),
    pool.query(`SELECT id_usuario FROM usuario_permisos_config WHERE id_usuario IN (${placeholders})`, ids),
    pool.query(
      `SELECT up.id_usuario, p.nombre FROM usuario_permisos up
       JOIN permisos p ON p.id = up.id_permiso WHERE up.id_usuario IN (${placeholders})`, ids),
    pool.query(
      `SELECT rp.rol_id, p.nombre FROM roles_permisos rp JOIN permisos p ON p.id = rp.permiso_id
       WHERE rp.rol_id IN (${rolIds.map(() => '?').join(',')})`, rolIds)
  ]);
  const cargosPorUsuario = new Map(ids.map((id) => [id, []]));
  cargos[0].forEach((fila) => cargosPorUsuario.get(Number(fila.id_usuario)).push({
    id_cargo: Number(fila.id_cargo), nombre: fila.nombre
  }));
  const usuariosPersonalizados = new Set(configuraciones[0].map((fila) => Number(fila.id_usuario)));
  const permisosPersonalizados = new Map(ids.map((id) => [id, []]));
  permisosUsuarios[0].forEach((fila) => permisosPersonalizados.get(Number(fila.id_usuario)).push(fila.nombre));
  const permisosPorRol = new Map(rolIds.map((id) => [id, []]));
  permisosRoles[0].forEach((fila) => permisosPorRol.get(Number(fila.rol_id)).push(fila.nombre));

  return cuentas.map((cuenta) => {
    const id = Number(cuenta.id);
    const personalizado = usuariosPersonalizados.has(id);
    return {
      ...cuenta,
      cargos: cargosPorUsuario.get(id) || [],
      permisos: personalizado
        ? permisosPersonalizados.get(id) || []
        : permisosPorRol.get(Number(cuenta.rol_id)) || [],
      permisos_personalizados: personalizado
    };
  });
}

exports.listar = async (req, res) => {
  const { rol_id, estado, verificada, q } = req.query;
  const where = []; const p = [];
  if (req.usuario.rol !== 'administradora') where.push("r.nombre = 'clienta'");
  if (rol_id) { where.push('u.rol_id = ?'); p.push(rol_id); }
  if (estado) { where.push('u.estado = ?'); p.push(estado); }
  if (verificada !== undefined) { where.push('u.verificada = ?'); p.push(verificada === '1' ? 1 : 0); }
  if (q) { where.push('(u.nombre LIKE ? OR u.documento LIKE ? OR u.correo LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const [rows] = await pool.query(
    `SELECT ${COLS} FROM usuarios u JOIN roles r ON r.id = u.rol_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY u.id DESC`, p);
  res.json({ ok: true, total: rows.length, data: await adjuntarRelaciones(rows) });
};

exports.obtener = async (req, res) => {
  const [[u]] = await pool.query(`SELECT ${COLS} FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = ?`, [req.params.id]);
  if (!u) throw new HttpError(404, 'Clienta o cuenta de personal no encontrada');
  if (req.usuario.rol !== 'administradora' && u.rol !== 'clienta') {
    throw new HttpError(404, 'Clienta o cuenta de personal no encontrada');
  }
  const [cuenta] = await adjuntarRelaciones([u]);
  res.json({ ok: true, data: cuenta });
};

exports.listarCargos = async (_req, res) => {
  const [rows] = await pool.query(
    'SELECT id_cargo, nombre, descripcion FROM cargos WHERE activo = 1 ORDER BY nombre');
  res.json({ ok: true, data: rows });
};

// Las operadoras con gestionar_clientas pueden registrar clientas; el personal sigue reservado a administración.
exports.crear = async (req, res) => {
  const esAdministradora = req.usuario.rol === 'administradora';
  if (!esAdministradora && !tienePermiso(req, 'gestionar_clientas')) {
    throw new HttpError(403, 'Tu cuenta no tiene permiso para registrar clientas');
  }
  requerir(req.body, ['tipo_documento', 'documento', 'nombre', 'telefono', 'correo', 'contrasena', 'contrasena_confirmacion']);
  const {
    tipo_documento, documento, nombre, telefono, correo, contrasena, contrasena_confirmacion,
    contacto_nombre, contacto_telefono, contacto_parentesco
  } = req.body;
  const foto = normalizarFoto(req.body.foto);
  const tieneRolNombre = req.body.rol !== undefined;
  const rolSolicitado = tieneRolNombre ? req.body.rol : req.body.rol_id;
  if (!rolSolicitado) throw new HttpError(400, 'Debes indicar el rol de la cuenta');
  if (tieneRolNombre && typeof rolSolicitado !== 'string') throw new HttpError(400, 'El rol indicado no es válido');
  if (!tieneRolNombre && !/^\d+$/.test(String(rolSolicitado))) throw new HttpError(400, 'El rol indicado no es válido');
  const consultaRol = tieneRolNombre
    ? 'SELECT id, nombre, estado FROM roles WHERE nombre = ?'
    : 'SELECT id, nombre, estado FROM roles WHERE id = ?';
  const [[rol]] = await pool.query(consultaRol, [rolSolicitado]);
  if (!rol) throw new HttpError(400, 'El rol indicado no existe');
  if (rol.estado !== 'activo') throw new HttpError(400, 'No puedes asignar un rol inactivo');
  if (!esAdministradora && rol.nombre !== 'clienta') {
    throw new HttpError(403, 'Solo la administradora puede registrar cuentas de personal');
  }
  const cargoIds = normalizarIds(leerArreglo(req.body.cargos, 'cargos'), 'cargos');
  const permisos = normalizarPermisos(leerArreglo(req.body.permisos, 'permisos'));
  if (rol.nombre === 'operadora' && (!cargoIds || !cargoIds.length)) {
    throw new HttpError(400, 'Selecciona al menos un cargo para la operaria');
  }
  if (rol.nombre !== 'operadora' && cargoIds && cargoIds.length) {
    throw new HttpError(400, 'Los cargos solo aplican a cuentas con rol operadora');
  }
  validarContrasena(contrasena);
  if (typeof contrasena_confirmacion !== 'string' || contrasena !== contrasena_confirmacion) {
    throw new HttpError(400, 'La confirmación no coincide con la contraseña');
  }
  const nombreContacto = typeof contacto_nombre === 'string' ? contacto_nombre.trim() : '';
  const telefonoContacto = typeof contacto_telefono === 'string' ? contacto_telefono.trim() : '';
  const parentesco = typeof contacto_parentesco === 'string' ? contacto_parentesco.trim() : '';
  if (contacto_parentesco !== undefined && contacto_parentesco !== null && typeof contacto_parentesco !== 'string') {
    throw new HttpError(400, 'Los datos del contacto de emergencia no son válidos');
  }
  if (contacto_nombre || contacto_telefono || contacto_parentesco) {
    if (rol.nombre !== 'clienta') throw new HttpError(400, 'El contacto de emergencia solo aplica a cuentas de clientas');
    if (!nombreContacto || !telefonoContacto) throw new HttpError(400, 'Para guardar el contacto debes indicar su nombre y teléfono');
    if (nombreContacto.length < 2 || nombreContacto.length > 50 ||
        !/^\d{10}$/.test(telefonoContacto) || parentesco.length > 40) {
      throw new HttpError(400, 'Los datos del contacto de emergencia no son válidos');
    }
  }
  const hash = await bcrypt.hash(contrasena, 10);
  const conn = await pool.getConnection();
  let r;
  try {
    await conn.beginTransaction();
    if (cargoIds && cargoIds.length) await validarCargos(conn, cargoIds);
    if (permisos) await validarPermisos(conn, permisos);
    [r] = await conn.query(
      `INSERT INTO usuarios (tipo_documento, documento, nombre, telefono, correo, foto, contrasena, rol_id, verificada, fecha_verificacion)
       VALUES (?,?,?,?,?,?,?,?,1,NOW())`, [tipo_documento, documento, nombre, telefono, correo, foto || null, hash, rol.id]);
    if (contacto_nombre && contacto_telefono) {
      await conn.query('INSERT INTO contactos_emergencia (usuario_id, nombre, telefono, parentesco) VALUES (?,?,?,?)',
        [r.insertId, nombreContacto, telefonoContacto, parentesco || null]);
    }
    if (cargoIds) await guardarCargos(conn, r.insertId, cargoIds);
    if (permisos) await guardarPermisos(conn, r.insertId, permisos);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  res.status(201).json({ ok: true, mensaje: 'Cuenta creada y verificada', id: r.insertId });
};

// PUT /api/usuarios/:id  (administradora)
exports.actualizar = async (req, res) => {
  const { tipo_documento, documento, nombre, telefono, correo, rol, rol_id, contrasena, contrasena_confirmacion } = req.body;
  const foto = normalizarFoto(req.body.foto);
  const esAdministradora = req.usuario.rol === 'administradora';
  if (!esAdministradora && !tienePermiso(req, 'gestionar_clientas')) {
    throw new HttpError(403, 'Tu cuenta no tiene permiso para actualizar clientas');
  }
  if (!esAdministradora && (
    rol !== undefined || rol_id !== undefined ||
    req.body.permisos !== undefined || req.body.cargos !== undefined
  )) {
    throw new HttpError(403, 'Solo la administradora puede cambiar roles o permisos de cuentas');
  }
  if (rol !== undefined && rol_id !== undefined) throw new HttpError(400, 'Envía el rol por nombre o por id, no ambos');
  const cargoIds = normalizarIds(leerArreglo(req.body.cargos, 'cargos'), 'cargos');
  const permisos = normalizarPermisos(leerArreglo(req.body.permisos, 'permisos'));
  if (contrasena !== undefined || contrasena_confirmacion !== undefined) {
    if (typeof contrasena !== 'string' || typeof contrasena_confirmacion !== 'string') {
      throw new HttpError(400, 'Envía la contraseña nueva y su confirmación para actualizarla');
    }
    validarContrasena(contrasena);
    if (contrasena !== contrasena_confirmacion) {
      throw new HttpError(400, 'La confirmación no coincide con la contraseña');
    }
  }
  const hash = contrasena === undefined ? undefined : await bcrypt.hash(contrasena, 10);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[actual]] = await conn.query(
      `SELECT u.id, u.rol_id, r.nombre AS rol, r.estado AS rol_estado
       FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = ? FOR UPDATE`, [req.params.id]);
    if (!actual) throw new HttpError(404, 'Cuenta no encontrada');
    if (!esAdministradora && actual.rol !== 'clienta') {
      throw new HttpError(404, 'Clienta o cuenta de personal no encontrada');
    }

    let rolActualizado = { id: actual.rol_id };
    if (rol !== undefined) {
      if (typeof rol !== 'string') throw new HttpError(400, 'El rol indicado no es válido');
      [[rolActualizado]] = await conn.query('SELECT id, nombre, estado FROM roles WHERE nombre = ?', [rol]);
    } else if (rol_id !== undefined) {
      if (!/^\d+$/.test(String(rol_id))) throw new HttpError(400, 'El rol indicado no es válido');
      [[rolActualizado]] = await conn.query('SELECT id, nombre, estado FROM roles WHERE id = ?', [rol_id]);
    } else {
      [[rolActualizado]] = await conn.query('SELECT id, nombre, estado FROM roles WHERE id = ?', [actual.rol_id]);
    }
    if (!rolActualizado) {
      throw new HttpError(400, 'El rol indicado no es válido');
    }

    const cambioRol = Number(actual.rol_id) !== Number(rolActualizado.id);
    if (cambioRol && rolActualizado.estado !== 'activo') {
      throw new HttpError(400, 'No puedes asignar un rol inactivo');
    }
    if (rolActualizado.nombre === 'operadora') {
      if (cargoIds && !cargoIds.length) throw new HttpError(400, 'Selecciona al menos un cargo para la operaria');
      if (cambioRol && !cargoIds) throw new HttpError(400, 'Selecciona al menos un cargo para la operaria');
      if (cargoIds) await validarCargos(conn, cargoIds);
      else {
        const [[asignacion]] = await conn.query(
          'SELECT COUNT(*) AS total FROM usuario_cargos WHERE id_usuario = ?', [req.params.id]);
        if (!Number(asignacion.total)) throw new HttpError(400, 'Selecciona al menos un cargo para la operaria');
      }
    } else if (cargoIds && cargoIds.length) {
      throw new HttpError(400, 'Los cargos solo aplican a cuentas con rol operadora');
    }
    if (permisos) await validarPermisos(conn, permisos);

    const campos = {
      tipo_documento, documento, nombre, telefono, correo, foto, rol_id: rol !== undefined || rol_id !== undefined
        ? rolActualizado.id : undefined,
      contrasena: hash
    };
    const { sets, valores } = armarSet(campos);
    await conn.query(`UPDATE usuarios SET ${sets} WHERE id = ?`, [...valores, req.params.id]);
    if (rolActualizado.nombre === 'operadora' && cargoIds) {
      await guardarCargos(conn, req.params.id, cargoIds);
    } else if (rolActualizado.nombre !== 'operadora' || cambioRol) {
      await conn.query('DELETE FROM usuario_cargos WHERE id_usuario = ?', [req.params.id]);
    }
    if (permisos) await guardarPermisos(conn, req.params.id, permisos);
    else if (cambioRol) {
      await conn.query('DELETE FROM usuario_permisos WHERE id_usuario = ?', [req.params.id]);
      await conn.query('DELETE FROM usuario_permisos_config WHERE id_usuario = ?', [req.params.id]);
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  res.json({ ok: true, mensaje: 'Datos actualizados' });
};

// PATCH /api/usuarios/:id/estado  { estado: activo | inactivo | suspendido }  (administradora)
exports.cambiarEstado = async (req, res) => {
  requerir(req.body, ['estado']);
  if (!['activo', 'inactivo', 'suspendido'].includes(req.body.estado)) throw new HttpError(400, "Estado debe ser 'activo', 'inactivo' o 'suspendido'");
  if (Number(req.params.id) === req.usuario.id) throw new HttpError(400, 'No puedes cambiar tu propio estado');
  if (req.usuario.rol !== 'administradora') {
    const [[cuenta]] = await pool.query(
      `SELECT r.nombre AS rol FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = ?`,
      [req.params.id]);
    if (!cuenta || cuenta.rol !== 'clienta') throw new HttpError(404, 'Clienta o cuenta de personal no encontrada');
  }
  const [r] = await pool.query('UPDATE usuarios SET estado = ? WHERE id = ?', [req.body.estado, req.params.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Clienta o cuenta de personal no encontrada');
  res.json({ ok: true, mensaje: `Cuenta ${req.body.estado}` });
};

// PATCH /api/usuarios/:id/verificar  (permiso verificar_identidad)
exports.verificar = async (req, res) => {
  if (req.usuario.rol !== 'administradora') {
    const [[cuenta]] = await pool.query(
      `SELECT r.nombre AS rol FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = ?`,
      [req.params.id]);
    if (!cuenta || cuenta.rol !== 'clienta') throw new HttpError(404, 'Clienta no encontrada');
  }
  const [r] = await pool.query('UPDATE usuarios SET verificada = 1, fecha_verificacion = NOW() WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Cuenta no encontrada');
  await pool.query('INSERT INTO notificaciones (usuario_id, mensaje) VALUES (?, ?)',
    [req.params.id, 'Tu identidad fue verificada. Ya puedes reservar tu celda.']);
  res.json({ ok: true, mensaje: 'Identidad verificada' });
};

// PUT /api/usuarios/perfil/mis-datos  -> notifica a las administradoras (HU-UM-003)
exports.actualizarMisDatos = async (req, res) => {
  const { nombre, correo, telefono } = req.body;
  // Un campo de foto vacío significa "sin cambios": no se borra la foto ya guardada.
  const foto = req.body.foto === '' ? undefined : normalizarFoto(req.body.foto);
  const { sets, valores } = armarSet({ nombre, correo, telefono, foto });
  await pool.query(`UPDATE usuarios SET ${sets} WHERE id = ?`, [...valores, req.usuario.id]);
  await pool.query(
    `INSERT INTO notificaciones (usuario_id, mensaje)
     SELECT u.id, ? FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE r.nombre = 'administradora' AND u.estado = 'activo'`,
    [`${req.usuario.nombre} (doc. ${req.usuario.documento}) actualizó sus datos personales.`]);
  res.json({ ok: true, mensaje: 'Datos actualizados. Se notificó a la administración.' });
};

// ---------- Contactos de emergencia ----------
exports.listarContactos = async (req, res) => {
  const id = req.usuario.rol === 'clienta' ? req.usuario.id : (req.query.usuario_id || req.usuario.id);
  const [rows] = await pool.query('SELECT * FROM contactos_emergencia WHERE usuario_id = ?', [id]);
  res.json({ ok: true, data: rows });
};
exports.crearContacto = async (req, res) => {
  requerir(req.body, ['nombre', 'telefono']);
  const [r] = await pool.query('INSERT INTO contactos_emergencia (usuario_id, nombre, telefono, parentesco) VALUES (?,?,?,?)',
    [req.usuario.id, req.body.nombre, req.body.telefono, req.body.parentesco || null]);
  res.status(201).json({ ok: true, mensaje: 'Contacto de emergencia guardado', id: r.insertId });
};
exports.eliminarContacto = async (req, res) => {
  const [r] = await pool.query('DELETE FROM contactos_emergencia WHERE id = ? AND usuario_id = ?', [req.params.id, req.usuario.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Contacto no encontrado');
  res.json({ ok: true, mensaje: 'Contacto eliminado' });
};
