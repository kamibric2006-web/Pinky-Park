const { pool } = require('../config/db');
const { HttpError, requerir } = require('../utils/helpers');

const TIPOS_VEHICULO = ['moto', 'auto', 'bicicleta'];
const TIEMPOS_TARIFA = ['hora', 'fraccion_30min', 'dia', 'noche', 'minuto', 'plana'];
const ROLES_BASE = new Set(['administradora', 'operadora', 'clienta']);

function validarNombreRol(valor) {
  if (typeof valor !== 'string') throw new HttpError(400, 'El nombre del rol debe ser texto');
  const nombre = valor.trim();
  if (nombre.length < 2 || nombre.length > 50 || !/^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u.test(nombre)) {
    throw new HttpError(400, 'El nombre debe tener entre 2 y 50 caracteres y usar solo letras, números, espacios, punto, guion o guion bajo');
  }
  return nombre;
}

// HU-CONF-003: avisa a las administradoras activas qué se modificó, con fecha y hora.
// `db` puede ser el pool o una conexión (para quedar dentro de la misma transacción).
async function notificarAdministradoras(db, detalle) {
  const [[momento]] = await db.query(
    "SELECT DATE_FORMAT(NOW(), '%d/%m/%Y') AS fecha, DATE_FORMAT(NOW(), '%H:%i:%s') AS hora");
  const mensaje = `Configuración modificada: ${detalle}. Fecha: ${momento.fecha}; hora: ${momento.hora}.`;
  await db.query(
    `INSERT INTO notificaciones (usuario_id, mensaje)
     SELECT u.id, ? FROM usuarios u JOIN roles r ON r.id = u.rol_id
     WHERE r.nombre = 'administradora' AND u.estado = 'activo'`, [mensaje]);
}

// ---------- Roles ----------
exports.listarRoles = async (req, res) => {
  const [rows] = await pool.query(
    `SELECT r.id, r.nombre, r.estado, GROUP_CONCAT(p.nombre ORDER BY p.nombre) AS permisos
     FROM roles r LEFT JOIN roles_permisos rp ON rp.rol_id = r.id LEFT JOIN permisos p ON p.id = rp.permiso_id
     GROUP BY r.id ORDER BY r.id`);
  res.json({ ok: true, data: rows.map((r) => ({ ...r, permisos: r.permisos ? r.permisos.split(',') : [] })) });
};
exports.crearRol = async (req, res) => {
  requerir(req.body, ['nombre']);
  const nombre = validarNombreRol(req.body.nombre);
  if (ROLES_BASE.has(nombre.toLocaleLowerCase())) {
    throw new HttpError(400, 'Ese nombre está reservado para un rol del sistema');
  }
  const [resultado] = await pool.query('INSERT INTO roles (nombre, estado) VALUES (?, \'activo\')', [nombre]);
  await notificarAdministradoras(pool, `se creó el rol "${nombre}" (activo)`);
  res.status(201).json({ ok: true, mensaje: 'Rol creado', id: resultado.insertId });
};
exports.actualizarRol = async (req, res) => {
  requerir(req.body, ['nombre']);
  const nombre = validarNombreRol(req.body.nombre);
  const [[r]] = await pool.query('SELECT nombre FROM roles WHERE id = ?', [req.params.id]);
  if (!r) throw new HttpError(404, 'Rol no encontrado');
  if (ROLES_BASE.has(r.nombre.toLocaleLowerCase())) {
    throw new HttpError(403, 'Los roles base del sistema no se pueden renombrar');
  }
  if (nombre === r.nombre) return res.json({ ok: true, mensaje: 'El rol no tuvo cambios' });
  await pool.query('UPDATE roles SET nombre = ? WHERE id = ?', [nombre, req.params.id]);
  await notificarAdministradoras(pool, `el rol "${r.nombre}" ahora se llama "${nombre}"`);
  res.json({ ok: true, mensaje: 'Rol actualizado' });
};
exports.cambiarEstadoRol = async (req, res) => {
  requerir(req.body, ['estado']);
  if (!['activo', 'inactivo'].includes(req.body.estado)) {
    throw new HttpError(400, "Estado debe ser 'activo' o 'inactivo'");
  }
  const [[rol]] = await pool.query('SELECT nombre, estado FROM roles WHERE id = ?', [req.params.id]);
  if (!rol) throw new HttpError(404, 'Rol no encontrado');
  if (ROLES_BASE.has(rol.nombre.toLocaleLowerCase())) {
    throw new HttpError(403, 'Los roles base del sistema no se pueden desactivar');
  }
  if (rol.estado === req.body.estado) {
    return res.json({ ok: true, mensaje: `El rol ya está ${req.body.estado}` });
  }
  await pool.query('UPDATE roles SET estado = ? WHERE id = ?', [req.body.estado, req.params.id]);
  await notificarAdministradoras(pool, `el rol "${rol.nombre}" pasó de ${rol.estado} a ${req.body.estado}`);
  res.json({ ok: true, mensaje: `Rol ${req.body.estado}` });
};
// PUT /api/roles/:id/permisos  { permisos: [1,2,3] }  -> reemplaza los permisos del rol
exports.asignarPermisos = async (req, res) => {
  if (!Array.isArray(req.body.permisos)) throw new HttpError(400, 'permisos debe ser un arreglo de ids');
  const permisosSolicitados = req.body.permisos.map((id) => {
    if ((typeof id !== 'number' && typeof id !== 'string') || !/^\d+$/.test(String(id))) {
      throw new HttpError(400, 'Cada permiso debe ser un id válido');
    }
    const idNumerico = Number(id);
    if (!Number.isSafeInteger(idNumerico) || idNumerico < 1) throw new HttpError(400, 'Cada permiso debe ser un id válido');
    return idNumerico;
  });
  if (new Set(permisosSolicitados).size !== permisosSolicitados.length) {
    throw new HttpError(400, 'La lista de permisos no debe contener ids duplicados');
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[rol]] = await conn.query('SELECT id, nombre FROM roles WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!rol) throw new HttpError(404, 'Rol no encontrado');

    const [permisosDisponibles] = await conn.query('SELECT id, nombre FROM permisos');
    const permisosPorId = new Map(permisosDisponibles.map((permiso) => [Number(permiso.id), permiso.nombre]));
    if (permisosSolicitados.some((id) => !permisosPorId.has(id))) {
      throw new HttpError(400, 'La lista contiene permisos inexistentes');
    }

    if (rol.nombre === 'administradora') {
      const permisosAdministradora = new Set(permisosSolicitados.map((id) => permisosPorId.get(id)));
      const obligatorios = ['gestionar_clientas', 'ver_reportes'];
      if (obligatorios.some((nombre) => !permisosAdministradora.has(nombre))) {
        throw new HttpError(400, 'La administradora debe conservar los permisos gestionar_clientas y ver_reportes');
      }
    }

    const [permisosAnteriores] = await conn.query(
      `SELECT p.nombre FROM roles_permisos rp JOIN permisos p ON p.id = rp.permiso_id
       WHERE rp.rol_id = ?`, [req.params.id]);
    const nombresAnteriores = new Set(permisosAnteriores.map((permiso) => permiso.nombre));
    const nombresSolicitados = new Set(permisosSolicitados.map((id) => permisosPorId.get(id)));
    const agregados = [...nombresSolicitados].filter((nombre) => !nombresAnteriores.has(nombre));
    const retirados = [...nombresAnteriores].filter((nombre) => !nombresSolicitados.has(nombre));

    await conn.query('DELETE FROM roles_permisos WHERE rol_id = ?', [req.params.id]);
    for (const pid of permisosSolicitados) {
      await conn.query('INSERT INTO roles_permisos (rol_id, permiso_id) VALUES (?,?)', [req.params.id, pid]);
    }
    if (agregados.length || retirados.length) {
      await notificarAdministradoras(conn,
        `permisos del rol ${rol.nombre}; agregados: ${agregados.join(', ') || 'ninguno'}; retirados: ${retirados.join(', ') || 'ninguno'}`);
    }
    await conn.commit();
    res.json({ ok: true, mensaje: 'Permisos asignados al rol (se aplican en el próximo inicio de sesión)' });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
};

// ---------- Permisos ----------
exports.listarPermisos = async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM permisos ORDER BY nombre');
  res.json({ ok: true, data: rows });
};
exports.crearPermiso = async (req, res) => {
  requerir(req.body, ['nombre', 'descripcion']);
  const nombre = String(req.body.nombre).trim();
  const descripcion = String(req.body.descripcion).trim();
  if (nombre.length > 100) throw new HttpError(400, 'El nombre del permiso no puede superar 100 caracteres');
  if (descripcion.length > 255) throw new HttpError(400, 'La descripción no puede superar 255 caracteres');
  const [r] = await pool.query('INSERT INTO permisos (nombre, descripcion) VALUES (?,?)', [nombre, descripcion]);
  await notificarAdministradoras(pool, `se creó el permiso "${nombre}"`);
  res.status(201).json({ ok: true, mensaje: 'Permiso creado', id: r.insertId });
};
exports.actualizarPermiso = async (req, res) => {
  requerir(req.body, ['descripcion']);
  const descripcion = String(req.body.descripcion).trim();
  if (descripcion.length > 255) throw new HttpError(400, 'La descripción no puede superar 255 caracteres');
  const [[permiso]] = await pool.query('SELECT id, nombre FROM permisos WHERE id = ?', [req.params.id]);
  if (!permiso) throw new HttpError(404, 'Permiso no encontrado');
  await pool.query('UPDATE permisos SET descripcion = ? WHERE id = ?', [descripcion, req.params.id]);
  await notificarAdministradoras(pool, `se actualizó la descripción del permiso "${permiso.nombre}"`);
  res.json({ ok: true, mensaje: 'Descripción del permiso actualizada' });
};

// ---------- Tarifas ----------
exports.listarTarifas = async (req, res) => {
  const [rows] = await pool.query('SELECT id, tipo_vehiculo, tiempo, precio FROM tarifas ORDER BY tipo_vehiculo, precio');
  res.json({ ok: true, data: rows });
};
// PUT /api/tarifas  { tipo_vehiculo, tiempo, precio }  -> actualiza o crea
exports.guardarTarifa = async (req, res) => {
  requerir(req.body, ['tipo_vehiculo', 'tiempo', 'precio']);
  const { tipo_vehiculo, tiempo, precio } = req.body;
  const precioNumero = Number(precio);
  if (!TIPOS_VEHICULO.includes(tipo_vehiculo)) throw new HttpError(400, 'tipo_vehiculo no es válido');
  if (!TIEMPOS_TARIFA.includes(tiempo)) throw new HttpError(400, 'tiempo no es válido');
  if (!Number.isFinite(precioNumero) || precioNumero < 0) throw new HttpError(400, 'precio debe ser un número mayor o igual a cero');
  const [u] = await pool.query('UPDATE tarifas SET precio = ? WHERE tipo_vehiculo = ? AND tiempo = ?', [precioNumero, tipo_vehiculo, tiempo]);
  if (!u.affectedRows) await pool.query('INSERT INTO tarifas (parqueadero_id, tipo_vehiculo, tiempo, precio) VALUES (1,?,?,?)', [tipo_vehiculo, tiempo, precioNumero]);
  await notificarAdministradoras(pool, `tarifa ${tiempo} de ${tipo_vehiculo} fijada en $${precioNumero}`);
  res.json({ ok: true, mensaje: 'Tarifa guardada' });
};

// ---------- Membresías ----------
exports.listarMembresias = async (req, res) => {
  const [rows] = await pool.query(
    `SELECT m.*, u.nombre AS clienta FROM membresias m JOIN usuarios u ON u.id = m.usuario_id ORDER BY m.fecha_fin DESC`);
  res.json({ ok: true, data: rows });
};
// POST /api/membresias  { usuario_id, tipo: mensual|anual, precio?, fecha_inicio, fecha_fin }
exports.crearMembresia = async (req, res) => {
  requerir(req.body, ['usuario_id', 'tipo', 'fecha_inicio', 'fecha_fin']);
  const [r] = await pool.query('INSERT INTO membresias (usuario_id, tipo, precio, fecha_inicio, fecha_fin) VALUES (?,?,?,?,?)',
    [req.body.usuario_id, req.body.tipo, req.body.precio || 0, req.body.fecha_inicio, req.body.fecha_fin]);
  res.status(201).json({ ok: true, mensaje: 'Membresía registrada', id: r.insertId });
};

// ---------- Notificaciones ----------
exports.misNotificaciones = async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM notificaciones WHERE usuario_id = ? ORDER BY fecha DESC LIMIT 100', [req.usuario.id]);
  res.json({ ok: true, data: rows });
};
exports.marcarLeida = async (req, res) => {
  await pool.query('UPDATE notificaciones SET leido = 1 WHERE id = ? AND usuario_id = ?', [req.params.id, req.usuario.id]);
  res.json({ ok: true, mensaje: 'Notificación leída' });
};

