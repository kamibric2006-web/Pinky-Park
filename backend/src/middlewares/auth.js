const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const { HttpError } = require('../utils/helpers');

// Roles definidos en la base de datos
const R = { ADMIN: 'administradora', OPERADORA: 'operadora', CLIENTA: 'clienta' };

function leerToken(req) {
  const h = req.headers.authorization;
  if (h && h.startsWith('Bearer ')) return h.slice(7);
  return req.cookies && req.cookies.token;
}

function establecerLocales(req, res) {
  res.locals.usuario = req.usuario || null;
  res.locals.puede = (p) => !!req.usuario && (req.usuario.permisos || []).includes(p);
  res.locals.esPersonal = !!req.usuario && req.usuario.rol !== R.CLIENTA;
}

// Deja la sesión disponible en la API (req.usuario) y en Pug (usuario, puede())
async function cargarSesion(req, res, next) {
  let sesion;
  try {
    const t = leerToken(req);
    if (t) {
      sesion = jwt.verify(t, process.env.JWT_SECRET);
    }
  } catch (_) {
    establecerLocales(req, res);
    return next();
  }
  if (!sesion || !sesion.id || !sesion.rol) {
    establecerLocales(req, res);
    return next();
  }
  try {
    const [[cuenta]] = await pool.query(
      `SELECT u.estado AS usuario_estado, r.estado AS rol_estado
       FROM usuarios u JOIN roles r ON r.id = u.rol_id
       WHERE u.id = ? AND r.nombre = ?`,
      [sesion.id, sesion.rol]);
    if (cuenta && cuenta.usuario_estado === 'activo' && cuenta.rol_estado === 'activo') req.usuario = sesion;
    establecerLocales(req, res);
    next();
  } catch (error) {
    next(error);
  }
}

function autenticar(req, res, next) {
  if (!req.usuario) return next(new HttpError(401, 'Debes iniciar sesión'));
  next();
}

// Exige uno de los roles indicados
const permitir = (...roles) => (req, res, next) => {
  if (!req.usuario) return next(new HttpError(401, 'Debes iniciar sesión'));
  if (!roles.includes(req.usuario.rol)) return next(new HttpError(403, 'No tienes permisos para esta acción'));
  next();
};

const rolOPermiso = (nombrePermiso, ...roles) => (req, res, next) => {
  if (!req.usuario) return next(new HttpError(401, 'Debes iniciar sesión'));
  if (!roles.includes(req.usuario.rol) && !(req.usuario.permisos || []).includes(nombrePermiso)) {
    return next(new HttpError(403, `Tu cuenta no tiene acceso al permiso "${nombrePermiso}"`));
  }
  next();
};

// Exige un permiso de la tabla permisos / roles_permisos
const permiso = (nombre) => (req, res, next) => {
  if (!req.usuario) return next(new HttpError(401, 'Debes iniciar sesión'));
  if (!(req.usuario.permisos || []).includes(nombre)) return next(new HttpError(403, `Tu rol no tiene el permiso "${nombre}"`));
  next();
};

function protegerVista(req, res, next) {
  if (!req.usuario) return res.redirect('/login');
  if (req.usuario.debe_cambiar_contrasena && req.path !== '/cambiar-contrasena') return res.redirect('/cambiar-contrasena');
  if (!req.usuario.debe_cambiar_contrasena && req.path === '/cambiar-contrasena') {
    return res.redirect(req.usuario.rol === R.CLIENTA ? '/' : '/panel');
  }
  next();
}

module.exports = { R, cargarSesion, autenticar, permitir, rolOPermiso, permiso, protegerVista };
