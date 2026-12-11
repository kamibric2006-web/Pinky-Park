const { pool } = require('../config/db');
const { HttpError, requerir } = require('../utils/helpers');

// Avisa a la administradora y a las operadoras activas
async function avisarPersonalDeSeguridad(mensaje) {
  await pool.query(
    `INSERT INTO notificaciones (usuario_id, mensaje)
     SELECT u.id, ? FROM usuarios u JOIN roles r ON r.id = u.rol_id
     WHERE r.nombre IN ('administradora','operadora') AND u.estado = 'activo'`, [mensaje]);
}

// ---------- Alertas de seguridad (botón de pánico) ----------
// POST /api/alertas  { tipo?: panico|ayuda|sospechoso, espacio_id? }   (permiso activar_alerta_panico)
exports.crearAlerta = async (req, res) => {
  const tipo = req.body.tipo || 'panico';
  if (!['panico', 'ayuda', 'sospechoso'].includes(tipo)) throw new HttpError(400, 'tipo debe ser panico, ayuda o sospechoso');
  let textoUbicacion = '';
  if (tipo === 'panico') {
    const latitud = Number(req.body.latitud);
    const longitud = Number(req.body.longitud);
    if (req.body.latitud === undefined || req.body.longitud === undefined ||
        String(req.body.latitud).trim() === '' || String(req.body.longitud).trim() === '' ||
        !Number.isFinite(latitud) || latitud < -90 || latitud > 90 ||
        !Number.isFinite(longitud) || longitud < -180 || longitud > 180) {
      throw new HttpError(400, 'Comparte una ubicación válida para enviar la alerta de pánico');
    }
    textoUbicacion = ` Ubicación: https://maps.google.com/?q=${latitud.toFixed(6)},${longitud.toFixed(6)}`;
  }
  const [r] = await pool.query('INSERT INTO alertas_seguridad (usuario_id, parqueadero_id, espacio_id, tipo) VALUES (?,1,?,?)',
    [req.usuario.id, req.body.espacio_id || null, tipo]);
  await avisarPersonalDeSeguridad(`🚨 Alerta de ${tipo} de ${req.usuario.nombre}${req.body.espacio_id ? ' (celda id ' + req.body.espacio_id + ')' : ''}.${textoUbicacion} Atender de inmediato.`);
  res.status(201).json({ ok: true, mensaje: 'Alerta enviada. El personal de seguridad fue notificado.', id: r.insertId });
};

// GET /api/alertas?pendientes=1   (permiso atender_alertas)
exports.listarAlertas = async (req, res) => {
  const where = req.query.pendientes === '1' ? 'WHERE a.atendida = 0' : '';
  const [rows] = await pool.query(
    `SELECT a.id, a.tipo, a.atendida, a.fecha, u.nombre AS clienta, u.telefono, e.codigo AS celda, at.nombre AS atendida_por
     FROM alertas_seguridad a JOIN usuarios u ON u.id = a.usuario_id
     LEFT JOIN espacios e ON e.id = a.espacio_id LEFT JOIN usuarios at ON at.id = a.atendida_por
     ${where} ORDER BY a.atendida, a.fecha DESC LIMIT 200`);
  res.json({ ok: true, total: rows.length, data: rows });
};

// PATCH /api/alertas/:id/atender
exports.atenderAlerta = async (req, res) => {
  const [r] = await pool.query('UPDATE alertas_seguridad SET atendida = 1, atendida_por = ? WHERE id = ?', [req.usuario.id, req.params.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Alerta no encontrada');
  res.json({ ok: true, mensaje: 'Alerta marcada como atendida' });
};

// ---------- Acompañamiento hasta el vehículo o la salida ----------
// POST /api/acompanamientos  { destino: hacia_vehiculo | hacia_salida }   (permiso solicitar_acompanamiento)
exports.solicitarAcompanamiento = async (req, res) => {
  requerir(req.body, ['destino']);
  if (!['hacia_vehiculo', 'hacia_salida'].includes(req.body.destino)) throw new HttpError(400, 'destino debe ser hacia_vehiculo o hacia_salida');
  const [r] = await pool.query('INSERT INTO solicitudes_acompanamiento (usuario_id, parqueadero_id, destino) VALUES (?,1,?)',
    [req.usuario.id, req.body.destino]);
  await avisarPersonalDeSeguridad(`🚶‍♀️ ${req.usuario.nombre} solicita acompañamiento (${req.body.destino.replace('_', ' ')}).`);
  res.status(201).json({ ok: true, mensaje: 'Solicitud enviada. Una operadora te acompañará.', id: r.insertId });
};

// GET /api/acompanamientos  (clientas: las suyas | personal con atender_alertas: todas)
exports.listarAcompanamientos = async (req, res) => {
  const p = []; let where = '';
  if (req.usuario.rol === 'clienta') { where = 'WHERE s.usuario_id = ?'; p.push(req.usuario.id); }
  else if (!(req.usuario.permisos || []).includes('atender_alertas')) throw new HttpError(403, 'Tu rol no tiene el permiso "atender_alertas"');
  const [rows] = await pool.query(
    `SELECT s.id, s.destino, s.estado, s.fecha, u.nombre AS clienta, a.nombre AS asignada_a
     FROM solicitudes_acompanamiento s JOIN usuarios u ON u.id = s.usuario_id LEFT JOIN usuarios a ON a.id = s.asignada_a
     ${where} ORDER BY s.fecha DESC LIMIT 200`, p);
  res.json({ ok: true, total: rows.length, data: rows });
};

// PATCH /api/acompanamientos/:id  { estado }   (la clienta solo puede cancelar la suya)
exports.actualizarAcompanamiento = async (req, res) => {
  requerir(req.body, ['estado']);
  const { estado } = req.body;
  if (!['pendiente', 'en_camino', 'completada', 'cancelada'].includes(estado)) throw new HttpError(400, 'Estado inválido');
  const [[s]] = await pool.query('SELECT * FROM solicitudes_acompanamiento WHERE id = ?', [req.params.id]);
  if (!s) throw new HttpError(404, 'Solicitud no encontrada');
  if (req.usuario.rol === 'clienta') {
    if (s.usuario_id !== req.usuario.id || estado !== 'cancelada') throw new HttpError(403, 'Solo puedes cancelar tus propias solicitudes');
  } else if (!(req.usuario.permisos || []).includes('atender_alertas')) throw new HttpError(403, 'Tu rol no tiene el permiso "atender_alertas"');
  await pool.query('UPDATE solicitudes_acompanamiento SET estado = ?, asignada_a = IF(? = \'en_camino\', ?, asignada_a) WHERE id = ?',
    [estado, estado, req.usuario.id, req.params.id]);
  if (estado === 'en_camino') await pool.query('INSERT INTO notificaciones (usuario_id, mensaje) VALUES (?, ?)', [s.usuario_id, 'Una operadora va en camino a acompañarte.']);
  res.json({ ok: true, mensaje: `Solicitud ${estado}` });
};
