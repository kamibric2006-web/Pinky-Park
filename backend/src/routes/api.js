const express = require('express');
const router = express.Router();
const { asyncHandler: h } = require('../utils/helpers');
const { R, autenticar, permitir, rolOPermiso, permiso } = require('../middlewares/auth');

const auth = require('../controllers/auth.controller');
const usuarios = require('../controllers/usuarios.controller');
const vehiculos = require('../controllers/vehiculos.controller');
const restricciones = require('../controllers/restricciones.controller');
const espacios = require('../controllers/espacios.controller');
const accesos = require('../controllers/accesos.controller');
const reservas = require('../controllers/reservas.controller');
const incidentes = require('../controllers/incidentes.controller');
const seguridad = require('../controllers/seguridad.controller');
const cfg = require('../controllers/configuracion.controller');
const reportes = require('../controllers/reportes.controller');
const publico = require('../controllers/publico.controller');

const ADMIN = permitir(R.ADMIN);
const STAFF = permitir(R.ADMIN, R.OPERADORA);
const CLIENTAS = rolOPermiso('gestionar_clientas', R.ADMIN);
const VEHICULOS = rolOPermiso('gestionar_vehiculos', R.ADMIN, R.CLIENTA);
const VEHICULOS_EDITAR = rolOPermiso('gestionar_vehiculos', R.ADMIN);
const CELDAS_RESERVAS = rolOPermiso('ver_celdas_reservas', R.ADMIN, R.CLIENTA);
const ACCESOS = rolOPermiso('registrar_ingreso_salida', R.ADMIN);
const ROLES_PERMISOS = rolOPermiso('gestionar_roles_permisos', R.ADMIN);
const TODOS = autenticar;
const ventanasRecuperacion = new Map();
const LIMITE_RECUPERACION = 5;
const VENTANA_RECUPERACION_MS = 15 * 60 * 1000;

function limitarRecuperacion(req, res, next) {
  const ahora = Date.now();
  const ip = req.ip || req.socket.remoteAddress || 'desconocida';
  let ventana = ventanasRecuperacion.get(ip);
  if (!ventana || ventana.renueva <= ahora) {
    ventana = { intentos: 0, renueva: ahora + VENTANA_RECUPERACION_MS };
  }
  if (ventana.intentos >= LIMITE_RECUPERACION) {
    res.set('Retry-After', String(Math.ceil((ventana.renueva - ahora) / 1000)));
    return res.status(429).json({ ok: false, mensaje: 'Demasiadas solicitudes. Intenta de nuevo más tarde.' });
  }
  ventana.intentos += 1;
  ventanasRecuperacion.set(ip, ventana);
  if (ventanasRecuperacion.size > 1000) {
    for (const [direccion, registro] of ventanasRecuperacion) {
      if (registro.renueva <= ahora) ventanasRecuperacion.delete(direccion);
    }
  }
  next();
}

// ---------- Públicas ----------
router.get('/health', (req, res) => res.json({ ok: true, mensaje: 'API Softpark funcionando', fecha: new Date() }));
router.get('/publico/info', h(publico.info));
router.post('/publico/contacto', h(publico.contacto));

// ---------- Autenticación ----------
router.post('/auth/login', h(auth.login));
router.post('/auth/registro', h(auth.registrarClienta));
router.post('/auth/solicitar-recuperacion', limitarRecuperacion, h(auth.solicitarRecuperacion));
router.post('/auth/restablecer-contrasena', limitarRecuperacion, h(auth.restablecerContrasena));
router.post('/auth/logout', auth.logout);
router.post('/auth/cambiar-contrasena', TODOS, h(auth.cambiarContrasena));
router.use((req, res, next) => {
  if (req.usuario && req.usuario.debe_cambiar_contrasena) {
    return res.status(403).json({ ok: false, mensaje: 'Debes cambiar tu contraseña antes de continuar' });
  }
  next();
});
router.get('/auth/perfil', TODOS, h(auth.perfil));

// ---------- Clientas y personal ----------
router.put('/usuarios/perfil/mis-datos', TODOS, h(usuarios.actualizarMisDatos));
router.get('/cargos', ADMIN, h(usuarios.listarCargos));
router.get('/usuarios', CLIENTAS, h(usuarios.listar));
router.get('/usuarios/:id', CLIENTAS, h(usuarios.obtener));
router.post('/usuarios/foto', TODOS, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '2mb' }), h(usuarios.subirFoto));
router.post('/usuarios', CLIENTAS, h(usuarios.crear));
router.put('/usuarios/:id', CLIENTAS, h(usuarios.actualizar));
router.patch('/usuarios/:id/estado', CLIENTAS, h(usuarios.cambiarEstado));
router.patch('/usuarios/:id/verificar', permiso('verificar_identidad'), h(usuarios.verificar));

// ---------- Contactos de emergencia ----------
router.get('/contactos-emergencia', TODOS, h(usuarios.listarContactos));
router.post('/contactos-emergencia', TODOS, h(usuarios.crearContacto));
router.delete('/contactos-emergencia/:id', TODOS, h(usuarios.eliminarContacto));

// ---------- Vehículos ----------
router.get('/vehiculos', VEHICULOS, h(vehiculos.listar));
router.get('/vehiculos/:id', VEHICULOS, h(vehiculos.obtener));
router.post('/vehiculos', VEHICULOS, h(vehiculos.crear));
router.put('/vehiculos/:id', VEHICULOS_EDITAR, h(vehiculos.actualizar));
router.patch('/vehiculos/:id/asignar', VEHICULOS_EDITAR, h(vehiculos.asignar));

// ---------- Pico y placa ----------
router.get('/restricciones', TODOS, h(restricciones.listar));
router.post('/restricciones', STAFF, h(restricciones.crear));
router.put('/restricciones/:id', STAFF, h(restricciones.actualizar));
router.delete('/restricciones/:id', STAFF, h(restricciones.eliminar));

// ---------- Celdas ----------
router.get('/espacios', CELDAS_RESERVAS, h(espacios.listar));
router.post('/espacios', ADMIN, h(espacios.crear));
router.put('/espacios/:id', ADMIN, h(espacios.actualizar));
router.patch('/espacios/:id/estado', ADMIN, h(espacios.cambiarEstado));

// ---------- Entradas y salidas ----------
router.get('/accesos', ACCESOS, h(accesos.listar));
router.get('/accesos/verificar/:placa', ACCESOS, h(accesos.verificar));
router.post('/accesos/entrada', ACCESOS, h(accesos.entrada));
router.post('/accesos/salida', ACCESOS, h(accesos.salida));

// ---------- Reservas (agendamiento) ----------
router.get('/reservas', CELDAS_RESERVAS, h(reservas.listar));
router.post('/reservas', permiso('crear_reserva'), h(reservas.crear));
router.patch('/reservas/:id/estado', STAFF, h(reservas.cambiarEstado));

// ---------- Incidencias ----------
router.get('/incidentes', TODOS, h(incidentes.listar));
router.post('/incidentes', TODOS, h(incidentes.crear));
router.patch('/incidentes/:id/estado', permiso('gestionar_incidentes'), h(incidentes.cambiarEstado));

// ---------- Seguridad de las clientas ----------
router.post('/alertas', permiso('activar_alerta_panico'), h(seguridad.crearAlerta));
router.get('/alertas', permiso('atender_alertas'), h(seguridad.listarAlertas));
router.patch('/alertas/:id/atender', permiso('atender_alertas'), h(seguridad.atenderAlerta));
router.post('/acompanamientos', permiso('solicitar_acompanamiento'), h(seguridad.solicitarAcompanamiento));
router.get('/acompanamientos', TODOS, h(seguridad.listarAcompanamientos));
router.patch('/acompanamientos/:id', TODOS, h(seguridad.actualizarAcompanamiento));

// ---------- Tarifas y membresías ----------
router.get('/tarifas', h(cfg.listarTarifas));
router.put('/tarifas', permiso('gestionar_tarifas'), h(cfg.guardarTarifa));
router.get('/membresias', ADMIN, h(cfg.listarMembresias));
router.post('/membresias', ADMIN, h(cfg.crearMembresia));

// ---------- Roles y permisos ----------
router.get('/roles', ROLES_PERMISOS, h(cfg.listarRoles));
router.post('/roles', ADMIN, h(cfg.crearRol));
router.put('/roles/:id', ROLES_PERMISOS, h(cfg.actualizarRol));
router.patch('/roles/:id/estado', ROLES_PERMISOS, h(cfg.cambiarEstadoRol));
router.put('/roles/:id/permisos', ROLES_PERMISOS, h(cfg.asignarPermisos));
router.get('/permisos', ROLES_PERMISOS, h(cfg.listarPermisos));
router.post('/permisos', ROLES_PERMISOS, h(cfg.crearPermiso));
router.put('/permisos/:id', ROLES_PERMISOS, h(cfg.actualizarPermiso));

// ---------- Notificaciones ----------
router.get('/notificaciones', TODOS, h(cfg.misNotificaciones));
router.patch('/notificaciones/:id/leida', TODOS, h(cfg.marcarLeida));

// ---------- Reportes (permiso ver_reportes) ----------
const REP = permiso('ver_reportes');
router.get('/reportes/clientas', REP, h(reportes.clientas));
router.get('/reportes/roles', REP, h(reportes.roles));
router.get('/reportes/permisos-usuarios', REP, h(reportes.permisosUsuarios));
router.get('/reportes/vehiculos', REP, h(reportes.vehiculos));
router.get('/reportes/entradas', REP, h(reportes.entradas));
router.get('/reportes/salidas', REP, h(reportes.salidas));
router.get('/reportes/incidencias', REP, h(reportes.incidencias));
router.get('/reportes/alertas', REP, h(reportes.alertas));
router.get('/reportes/disponibilidad', REP, h(reportes.disponibilidad));
router.get('/reportes/restringidos-hoy', REP, h(reportes.restringidosHoy));
router.get('/reportes/celdas-ocupadas-por-dia', REP, h(reportes.celdasOcupadasPorDia));
router.get('/reportes/celdas-mas-usadas', REP, h(reportes.celdasMasUsadas));
router.get('/reportes/vehiculos-frecuentes', REP, h(reportes.vehiculosFrecuentes));
router.get('/reportes/horas-pico', REP, h(reportes.horasPico));

module.exports = router;
