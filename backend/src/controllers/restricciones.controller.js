const { pool } = require('../config/db');
const { HttpError, requerir } = require('../utils/helpers');

const validar = (b) => {
  const dia = Number(b.dia_semana);
  if (!Number.isInteger(dia) || dia < 0 || dia > 6) throw new HttpError(400, 'dia_semana debe estar entre 0 (domingo) y 6 (sábado)');
  if (!/^\d(,\d)*$/.test(String(b.digitos).replace(/\s/g, ''))) throw new HttpError(400, "digitos debe tener el formato '1,2'");
};

exports.listar = async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM restricciones ORDER BY dia_semana');
  res.json({ ok: true, data: rows });
};

exports.crear = async (req, res) => {
  requerir(req.body, ['dia_semana', 'digitos']);
  validar(req.body);
  const [r] = await pool.query('INSERT INTO restricciones (dia_semana, digitos, descripcion) VALUES (?,?,?)',
    [req.body.dia_semana, String(req.body.digitos).replace(/\s/g, ''), req.body.descripcion || null]);
  res.status(201).json({ ok: true, mensaje: 'Restricción creada', id: r.insertId });
};

exports.actualizar = async (req, res) => {
  requerir(req.body, ['dia_semana', 'digitos']);
  validar(req.body);
  const [r] = await pool.query('UPDATE restricciones SET dia_semana=?, digitos=?, descripcion=? WHERE id=?',
    [req.body.dia_semana, String(req.body.digitos).replace(/\s/g, ''), req.body.descripcion || null, req.params.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Restricción no encontrada');
  res.json({ ok: true, mensaje: 'Restricción actualizada' });
};

exports.eliminar = async (req, res) => {
  const [r] = await pool.query('DELETE FROM restricciones WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw new HttpError(404, 'Restricción no encontrada');
  res.json({ ok: true, mensaje: 'Restricción eliminada' });
};
