const { pool } = require('../config/db');
const { HttpError, requerir, tienePermiso } = require('../utils/helpers');

const TIPOS = ['acoso', 'robo', 'dano_vehiculo', 'intento_ingreso_no_autorizado', 'otro'];

// GET /api/incidentes  (clientas: los suyos | personal con permiso gestionar_incidentes: todos)
exports.listar = async (req, res) => {
  const p = []; let where = '';
  if (req.usuario.rol === 'clienta') { where = 'WHERE i.usuario_id = ?'; p.push(req.usuario.id); }
  else if (!tienePermiso(req, 'gestionar_incidentes')) throw new HttpError(403, 'Tu rol no tiene el permiso "gestionar_incidentes"');
  const [rows] = await pool.query(
    `SELECT i.id AS codigo, i.tipo, i.severidad, i.estado, i.descripcion, i.fecha, u.nombre AS clienta, v.placa
     FROM incidentes i LEFT JOIN usuarios u ON u.id = i.usuario_id LEFT JOIN vehiculos v ON v.id = i.vehiculo_id
     ${where} ORDER BY i.fecha DESC`, p);
  res.json({ ok: true, total: rows.length, data: rows });
};

// POST /api/incidentes  { tipo, descripcion, severidad?, vehiculo_id?, usuario_id? }
exports.crear = async (req, res) => {
  requerir(req.body, ['tipo', 'descripcion']);
  if (!TIPOS.includes(req.body.tipo)) throw new HttpError(400, `tipo debe ser: ${TIPOS.join(', ')}`);
  const esClienta = req.usuario.rol === 'clienta';
  if (!esClienta && !tienePermiso(req, 'gestionar_incidentes')) throw new HttpError(403, 'Tu rol no tiene el permiso "gestionar_incidentes"');
  const usuario_id = esClienta ? req.usuario.id : (req.body.usuario_id || null);
  let vehiculo_id = req.body.vehiculo_id || null;
  if (esClienta && vehiculo_id) {
    const [[v]] = await pool.query('SELECT id FROM vehiculos WHERE id = ? AND usuario_id = ?', [vehiculo_id, req.usuario.id]);
    if (!v) throw new HttpError(403, 'Ese vehículo no es tuyo');
  }
  const [r] = await pool.query(
    'INSERT INTO incidentes (parqueadero_id, usuario_id, vehiculo_id, tipo, severidad, descripcion) VALUES (1,?,?,?,?,?)',
    [usuario_id, vehiculo_id, req.body.tipo, req.body.severidad || 'media', req.body.descripcion]);
  res.status(201).json({ ok: true, mensaje: 'Incidencia registrada', codigo: r.insertId });
};

// PATCH /api/incidentes/:id/estado  { estado }   (permiso gestionar_incidentes)
exports.cambiarEstado = async (req, res) => {
  requerir(req.body, ['estado']);
  if (!['abierto', 'en_revision', 'cerrado'].includes(req.body.estado)) throw new HttpError(400, 'Estado inválido');
  const [r] = await pool.query('UPDATE incidentes SET estado = ? WHERE id = ?', [req.body.estado, req.params.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Incidencia no encontrada');
  res.json({ ok: true, mensaje: `Incidencia ${req.body.estado}` });
};
