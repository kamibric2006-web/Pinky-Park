const { pool } = require('../config/db');
const { HttpError, requerir, armarSet, normalizarPlaca } = require('../utils/helpers');

const TIPOS = ['moto', 'auto', 'bicicleta'];
const SEL = `SELECT v.*, u.nombre AS propietaria, u.documento AS documento_propietaria
             FROM vehiculos v JOIN usuarios u ON u.id = v.usuario_id`;

exports.listar = async (req, res) => {
  const p = []; let where = '';
  if (req.usuario.rol === 'clienta') { where = 'WHERE v.usuario_id = ?'; p.push(req.usuario.id); }
  else if (req.query.usuario_id) { where = 'WHERE v.usuario_id = ?'; p.push(req.query.usuario_id); }
  const [rows] = await pool.query(`${SEL} ${where} ORDER BY v.id DESC`, p);
  res.json({ ok: true, total: rows.length, data: rows });
};

exports.obtener = async (req, res) => {
  const [[v]] = await pool.query(`${SEL} WHERE v.id = ?`, [req.params.id]);
  if (!v) throw new HttpError(404, 'Vehículo no encontrado');
  if (req.usuario.rol === 'clienta' && v.usuario_id !== req.usuario.id) throw new HttpError(403, 'No tienes acceso a este vehículo');
  res.json({ ok: true, data: v });
};

// POST /api/vehiculos  (personal indica usuario_id; la clienta registra el suyo)
exports.crear = async (req, res) => {
  requerir(req.body, ['placa', 'tipo', 'color', 'marca', 'modelo']);
  const usuario_id = req.usuario.rol === 'clienta' ? req.usuario.id : req.body.usuario_id;
  if (!usuario_id) throw new HttpError(400, 'Debes indicar la clienta propietaria (usuario_id)');
  const { tipo, color, marca, modelo } = req.body;
  if (!TIPOS.includes(tipo)) throw new HttpError(400, `tipo debe ser: ${TIPOS.join(', ')}`);
  const [r] = await pool.query('INSERT INTO vehiculos (placa, tipo, color, marca, modelo, usuario_id) VALUES (?,?,?,?,?,?)',
    [normalizarPlaca(req.body.placa), tipo, color, marca, modelo, usuario_id]);
  res.status(201).json({ ok: true, mensaje: 'Vehículo registrado', id: r.insertId });
};

// PUT /api/vehiculos/:id  (administradora)
exports.actualizar = async (req, res) => {
  const { placa, tipo, color, marca, modelo } = req.body;
  if (tipo !== undefined && !TIPOS.includes(tipo)) throw new HttpError(400, `tipo debe ser: ${TIPOS.join(', ')}`);
  const { sets, valores } = armarSet({ placa: placa ? normalizarPlaca(placa) : undefined, tipo, color, marca, modelo });
  const [r] = await pool.query(`UPDATE vehiculos SET ${sets} WHERE id = ?`, [...valores, req.params.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Vehículo no encontrado');
  res.json({ ok: true, mensaje: 'Vehículo actualizado' });
};

// PATCH /api/vehiculos/:id/asignar  { usuario_id }
exports.asignar = async (req, res) => {
  requerir(req.body, ['usuario_id']);
  const [[u]] = await pool.query('SELECT id FROM usuarios WHERE id = ?', [req.body.usuario_id]);
  if (!u) throw new HttpError(404, 'La clienta indicada no está registrada');
  const [r] = await pool.query('UPDATE vehiculos SET usuario_id = ? WHERE id = ?', [req.body.usuario_id, req.params.id]);
  if (!r.affectedRows) throw new HttpError(404, 'El vehículo no está registrado');
  res.json({ ok: true, mensaje: 'Vehículo asignado a la clienta' });
};
