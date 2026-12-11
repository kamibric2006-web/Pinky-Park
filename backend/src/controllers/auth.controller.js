const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { pool } = require('../config/db');
const { HttpError, requerir, validarContrasena } = require('../utils/helpers');

const MENSAJE_RECUPERACION = 'Si existe una cuenta asociada a ese correo, recibirás instrucciones para recuperar el acceso.';
const VIGENCIA_TOKEN_MINUTOS = 15;

function crearCorreoRecuperacion() {
  const { SMTP_HOST, SMTP_FROM, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_FROM) return null;
  if (Boolean(SMTP_USER) !== Boolean(SMTP_PASS)) throw new Error('La autenticación SMTP está incompleta');

  const port = Number(process.env.SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('El puerto SMTP no es válido');
  const baseUrl = process.env.APP_URL || (process.env.NODE_ENV === 'development'
    ? `http://localhost:${process.env.PORT || 3000}`
    : '');
  if (!baseUrl) throw new Error('APP_URL no está configurada');
  const appUrl = new URL(baseUrl);
  if (!['http:', 'https:'].includes(appUrl.protocol) || appUrl.username || appUrl.password) {
    throw new Error('APP_URL debe ser una dirección HTTP o HTTPS válida');
  }

  const opciones = {
    host: SMTP_HOST,
    port,
    secure: String(process.env.SMTP_SECURE).toLowerCase() === 'true',
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000
  };
  if (SMTP_USER) opciones.auth = { user: SMTP_USER, pass: SMTP_PASS };

  return { transporter: nodemailer.createTransport(opciones), from: SMTP_FROM, appUrl };
}

function escaparHtml(valor) {
  return String(valor).replace(/[&<>"']/g, (caracter) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[caracter]));
}

async function guardarTokenRecuperacion(usuarioId, token) {
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await pool.query(
    `INSERT INTO recuperacion_contrasenas (usuario_id, token_hash, expira_en, usado_en, creado_en)
     VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ${VIGENCIA_TOKEN_MINUTOS} MINUTE), NULL, NOW())
     ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), expira_en = VALUES(expira_en),
       usado_en = NULL, creado_en = NOW()`,
    [usuarioId, tokenHash]);
  return tokenHash;
}

async function invalidarTokenNoEnviado(usuarioId, tokenHash, error) {
  try {
    await pool.query(
      'UPDATE recuperacion_contrasenas SET usado_en = NOW() WHERE usuario_id = ? AND token_hash = ?',
      [usuarioId, tokenHash]);
  } catch (errorInvalidacion) {
    console.error('No se pudo invalidar un token de recuperación sin entregar:', errorInvalidacion.code || 'DB_ERROR');
  }
  console.error('No se pudo enviar el correo de recuperación:', error.code || 'SMTP_ERROR');
}

// Emite el token con permisos personalizados de la cuenta o, en su defecto, del rol.
async function emitirToken(res, u) {
  const [[configuracion]] = await pool.query(
    'SELECT personalizado FROM usuario_permisos_config WHERE id_usuario = ?', [u.id]);
  const [perm] = configuracion && configuracion.personalizado
    ? await pool.query(
      'SELECT p.nombre FROM usuario_permisos up JOIN permisos p ON p.id = up.id_permiso WHERE up.id_usuario = ?', [u.id])
    : await pool.query(
      'SELECT p.nombre FROM roles_permisos rp JOIN permisos p ON p.id = rp.permiso_id WHERE rp.rol_id = ?', [u.rol_id]);
  const payload = {
    id: u.id, nombre: u.nombre, rol: u.rol, rol_id: u.rol_id, documento: u.documento,
    debe_cambiar_contrasena: !!u.debe_cambiar_contrasena, permisos: perm.map((p) => p.nombre)
  };
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES || '8h' });
  res.cookie('token', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 3600 * 1000 });
  return token;
}

// POST /api/auth/login   { documento, contrasena }
exports.login = async (req, res) => {
  requerir(req.body, ['documento', 'contrasena']);
  const { documento, contrasena } = req.body;
  if (typeof documento !== 'string' || typeof contrasena !== 'string') {
    throw new HttpError(400, 'El documento y la contraseña deben enviarse como texto');
  }
  const [[u]] = await pool.query(
    `SELECT u.*, r.nombre AS rol, r.estado AS rol_estado
     FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.documento = ?`, [documento]);
  if (!u || !(await bcrypt.compare(contrasena, u.contrasena))) throw new HttpError(401, 'Credenciales incorrectas');
  if (u.estado !== 'activo') throw new HttpError(403, `Tu usuario está ${u.estado}. Comunícate con la administración.`);
  if (u.rol_estado !== 'activo') throw new HttpError(403, 'El rol de tu cuenta está inactivo. Comunícate con la administración.');
  const token = await emitirToken(res, u);
  res.json({
    ok: true, mensaje: 'Bienvenida', token,
    usuario: {
      id: u.id, nombre: u.nombre, rol: u.rol, verificada: !!u.verificada,
      debe_cambiar_contrasena: !!u.debe_cambiar_contrasena
    }
  });
};

// POST /api/auth/registro: las cuentas creadas públicamente siempre son de clienta.
exports.registrarClienta = async (req, res) => {
  requerir(req.body, [
    'tipo_documento', 'documento', 'nombre', 'telefono', 'correo',
    'contrasena', 'contrasena_confirmacion'
  ]);
  const { tipo_documento, documento, nombre, telefono, correo, contrasena, contrasena_confirmacion } = req.body;
  const datosTexto = [tipo_documento, documento, nombre, telefono, correo];
  if (datosTexto.some((valor) => typeof valor !== 'string')) {
    throw new HttpError(400, 'Los datos de la cuenta deben enviarse como texto');
  }

  const cuenta = {
    tipo_documento: tipo_documento.trim(),
    documento: documento.trim(),
    nombre: nombre.trim(),
    telefono: telefono.trim(),
    correo: correo.trim()
  };
  if (!['CC', 'CE', 'TI', 'PAS'].includes(cuenta.tipo_documento) ||
      !cuenta.documento || cuenta.documento.length > 20 ||
      cuenta.nombre.length < 2 || cuenta.nombre.length > 100 ||
      !/^\d{10}$/.test(cuenta.telefono) ||
      cuenta.correo.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cuenta.correo)) {
    throw new HttpError(400, 'Revisa el tipo y número de documento, nombre, teléfono y correo');
  }
  validarContrasena(contrasena);
  if (typeof contrasena_confirmacion !== 'string' || contrasena !== contrasena_confirmacion) {
    throw new HttpError(400, 'La confirmación no coincide con la contraseña');
  }

  const [[rol]] = await pool.query("SELECT id FROM roles WHERE nombre = 'clienta' AND estado = 'activo'");
  if (!rol) throw new HttpError(500, 'El rol de clienta no está configurado');
  const hash = await bcrypt.hash(contrasena, 10);
  const [resultado] = await pool.query(
    `INSERT INTO usuarios
       (tipo_documento, documento, nombre, telefono, correo, contrasena, rol_id, verificada, fecha_verificacion)
     VALUES (?,?,?,?,?,?,?,0,NULL)`,
    [cuenta.tipo_documento, cuenta.documento, cuenta.nombre, cuenta.telefono, cuenta.correo, hash, rol.id]);
  res.status(201).json({ ok: true, mensaje: 'Cuenta de clienta creada. Ya puedes iniciar sesión.', id: resultado.insertId });
};

// POST /api/auth/cambiar-contrasena
exports.cambiarContrasena = async (req, res) => {
  requerir(req.body, ['contrasena_actual', 'contrasena_nueva', 'contrasena_confirmacion']);
  const { contrasena_actual, contrasena_nueva, contrasena_confirmacion } = req.body;
  validarContrasena(contrasena_nueva);
  if (typeof contrasena_actual !== 'string' || typeof contrasena_confirmacion !== 'string') {
    throw new HttpError(400, 'Los datos de contraseña no son válidos');
  }
  if (contrasena_nueva !== contrasena_confirmacion) throw new HttpError(400, 'La confirmación no coincide con la nueva contraseña');

  const [[u]] = await pool.query(
    `SELECT u.id, u.nombre, u.documento, u.contrasena, u.rol_id, r.nombre AS rol, u.debe_cambiar_contrasena
     FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = ?`, [req.usuario.id]);
  if (!u || !(await bcrypt.compare(contrasena_actual, u.contrasena))) {
    throw new HttpError(401, 'La contraseña actual es incorrecta');
  }
  if (await bcrypt.compare(contrasena_nueva, u.contrasena)) {
    throw new HttpError(400, 'La nueva contraseña debe ser diferente a la actual');
  }

  const hash = await bcrypt.hash(contrasena_nueva, 10);
  await pool.query('UPDATE usuarios SET contrasena = ?, debe_cambiar_contrasena = 0 WHERE id = ?', [hash, u.id]);
  u.debe_cambiar_contrasena = 0;
  const token = await emitirToken(res, u);
  res.json({ ok: true, mensaje: 'Contraseña actualizada', token });
};

// POST /api/auth/solicitar-recuperacion
exports.solicitarRecuperacion = async (req, res) => {
  requerir(req.body, ['correo']);
  if (typeof req.body.correo !== 'string') throw new HttpError(400, 'El correo debe enviarse como texto');
  const correo = req.body.correo.trim().toLowerCase();
  if (correo.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
    throw new HttpError(400, 'Ingresa un correo válido');
  }

  let servicioCorreo;
  try {
    servicioCorreo = crearCorreoRecuperacion();
  } catch (error) {
    console.error('La configuración de correo de recuperación no es válida:', error.message);
  }

  const [[usuario]] = await pool.query('SELECT id, correo FROM usuarios WHERE LOWER(correo) = ? LIMIT 1', [correo]);
  const tokenVisibleEnDesarrollo = process.env.NODE_ENV === 'development' && !servicioCorreo;
  if (!usuario) {
    const respuesta = { ok: true, mensaje: MENSAJE_RECUPERACION };
    if (tokenVisibleEnDesarrollo) respuesta.token_desarrollo = crypto.randomBytes(32).toString('hex');
    return res.json(respuesta);
  }

  if (!servicioCorreo) {
    if (tokenVisibleEnDesarrollo) {
      const token = crypto.randomBytes(32).toString('hex');
      await guardarTokenRecuperacion(usuario.id, token);
      return res.json({ ok: true, mensaje: MENSAJE_RECUPERACION, token_desarrollo: token });
    }
    console.error('No hay correo SMTP configurado para recuperación de contraseña');
    return res.json({ ok: true, mensaje: MENSAJE_RECUPERACION });
  }

  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = await guardarTokenRecuperacion(usuario.id, token);
  const enlace = new URL('/recuperar-contrasena', servicioCorreo.appUrl);
  enlace.hash = `token=${token}`;
  const url = enlace.toString();
  try {
    servicioCorreo.transporter.sendMail({
      from: servicioCorreo.from,
      to: usuario.correo,
      subject: 'Recuperar contraseña · Pinky Park',
      text: `Recibimos una solicitud para cambiar tu contraseña. Abre este enlace dentro de ${VIGENCIA_TOKEN_MINUTOS} minutos: ${url}\n\nSi no solicitaste el cambio, ignora este mensaje.`,
      html: `<p>Recibimos una solicitud para cambiar la contraseña de tu cuenta de Pinky Park.</p>
        <p><a href="${escaparHtml(url)}">Definir una nueva contraseña</a></p>
        <p>Este enlace vence en ${VIGENCIA_TOKEN_MINUTOS} minutos y solo puede usarse una vez. Si no solicitaste el cambio, ignora este mensaje.</p>`
    }).catch((error) => invalidarTokenNoEnviado(usuario.id, tokenHash, error));
  } catch (error) {
    await invalidarTokenNoEnviado(usuario.id, tokenHash, error);
  }

  res.json({ ok: true, mensaje: MENSAJE_RECUPERACION });
};

// POST /api/auth/restablecer-contrasena
exports.restablecerContrasena = async (req, res) => {
  requerir(req.body, ['token', 'contrasena_nueva', 'contrasena_confirmacion']);
  const { token, contrasena_nueva, contrasena_confirmacion } = req.body;
  if (typeof token !== 'string' || !/^[a-f\d]{64}$/i.test(token)) {
    throw new HttpError(400, 'El enlace de recuperación no es válido o ha expirado');
  }
  validarContrasena(contrasena_nueva);
  if (typeof contrasena_confirmacion !== 'string') {
    throw new HttpError(400, 'La confirmación debe enviarse como texto');
  }
  if (contrasena_nueva !== contrasena_confirmacion) {
    throw new HttpError(400, 'La confirmación no coincide con la nueva contraseña');
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const conn = await pool.getConnection();
  let enTransaccion = false;
  try {
    await conn.beginTransaction();
    enTransaccion = true;
    const [[recuperacion]] = await conn.query(
      `SELECT r.usuario_id, u.contrasena FROM recuperacion_contrasenas r
       JOIN usuarios u ON u.id = r.usuario_id
       WHERE r.token_hash = ? AND r.usado_en IS NULL AND r.expira_en > NOW()
       FOR UPDATE`,
      [tokenHash]);
    if (!recuperacion) throw new HttpError(400, 'El enlace de recuperación no es válido o ha expirado');
    if (await bcrypt.compare(contrasena_nueva, recuperacion.contrasena)) {
      throw new HttpError(400, 'La nueva contraseña debe ser diferente a la actual');
    }

    const hash = await bcrypt.hash(contrasena_nueva, 10);
    const [resultado] = await conn.query(
      `UPDATE recuperacion_contrasenas SET usado_en = NOW()
       WHERE usuario_id = ? AND token_hash = ? AND usado_en IS NULL AND expira_en > NOW()`,
      [recuperacion.usuario_id, tokenHash]);
    if (resultado.affectedRows !== 1) {
      throw new HttpError(400, 'El enlace de recuperación no es válido o ha expirado');
    }
    await conn.query(
      'UPDATE usuarios SET contrasena = ?, debe_cambiar_contrasena = 0 WHERE id = ?',
      [hash, recuperacion.usuario_id]);
    await conn.commit();
    enTransaccion = false;
  } catch (error) {
    if (enTransaccion) await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  res.json({ ok: true, mensaje: 'Contraseña actualizada. Ya puedes iniciar sesión.' });
};

exports.logout = (req, res) => {
  res.clearCookie('token');
  res.json({ ok: true, mensaje: 'Sesión cerrada' });
};

// GET /api/auth/perfil
exports.perfil = async (req, res) => {
  const [[u]] = await pool.query(
    `SELECT u.id, u.tipo_documento, u.documento, u.nombre, u.telefono, u.correo, u.foto, u.estado, u.verificada, r.nombre AS rol
     FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = ?`, [req.usuario.id]);
  res.json({ ok: true, data: { ...u, verificada: !!u.verificada, permisos: req.usuario.permisos } });
};
