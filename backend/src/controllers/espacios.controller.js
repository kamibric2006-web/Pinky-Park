const { pool } = require('../config/db');
const { HttpError, requerir, armarSet } = require('../utils/helpers');
const { vencerReservas } = require('../services/reservas.service');

const TIPOS = ['moto', 'auto', 'bicicleta'];
const ZONAS = ['general', 'cerca_entrada', 'techado', 'embarazadas_movilidad'];
const ESTADOS = ['disponible', 'ocupado', 'reservado', 'mantenimiento'];

function validarPiso(piso) {
  const valor = typeof piso === 'number' ? piso :
    typeof piso === 'string' && /^\d+$/.test(piso.trim()) ? Number(piso.trim()) : NaN;
  if (!Number.isInteger(valor) || valor < 1 || valor > 10) {
    throw new HttpError(400, 'piso debe ser un entero entre 1 y 10');
  }
  return valor;
}

function validarNivel(nivel) {
  if (typeof nivel !== 'string' || !nivel.trim() || Array.from(nivel.trim()).length > 20) {
    throw new HttpError(400, 'nivel debe tener entre 1 y 20 caracteres');
  }
  return nivel.trim();
}

// GET /api/espacios?estado=&tipo=&zona=&piso=
exports.listar = async (req, res) => {
  await vencerReservas();
  const { estado, tipo, zona, piso } = req.query;
  const where = []; const p = [];
  if (estado) { where.push('e.estado = ?'); p.push(estado); }
  if (tipo) { where.push('e.tipo = ?'); p.push(tipo); }
  if (zona) { where.push('e.zona = ?'); p.push(zona); }
  if (piso !== undefined && piso !== '') { where.push('e.piso = ?'); p.push(validarPiso(piso)); }
  // Las clientas no ven qué vehículo ocupa cada celda
  const extra = req.usuario.rol === 'clienta' ? '' :
    `, e.vehiculo_id, v.placa, v.marca, v.modelo, v.color,
       r.id AS reserva_id, r.fecha_reserva, ur.nombre AS reserva_clienta`;
  const [rows] = await pool.query(
    `SELECT e.id, e.codigo, e.tipo, e.zona, e.piso, e.nivel, e.estado ${extra}
     FROM espacios e LEFT JOIN vehiculos v ON v.id = e.vehiculo_id
     LEFT JOIN (
       SELECT espacio_id, MIN(reserva_slot) AS reserva_slot
       FROM reservas
       WHERE estado = 'confirmada' AND reserva_slot IS NOT NULL
         AND DATE_ADD(reserva_slot, INTERVAL 1 HOUR) > NOW()
       GROUP BY espacio_id
     ) proxima ON proxima.espacio_id = e.id
     LEFT JOIN reservas r ON r.espacio_id = proxima.espacio_id
       AND r.reserva_slot = proxima.reserva_slot AND r.estado = 'confirmada'
     LEFT JOIN usuarios ur ON ur.id = r.usuario_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY e.piso, e.nivel, e.codigo`, p);
  res.json({ ok: true, total: rows.length, data: rows });
};

exports.crear = async (req, res) => {
  requerir(req.body, ['codigo', 'tipo']);
  if (!TIPOS.includes(req.body.tipo)) throw new HttpError(400, `tipo debe ser: ${TIPOS.join(', ')}`);
  if (req.body.zona && !ZONAS.includes(req.body.zona)) throw new HttpError(400, `zona debe ser: ${ZONAS.join(', ')}`);
  const piso = req.body.piso === undefined ? 1 : validarPiso(req.body.piso);
  const nivel = req.body.nivel === undefined ? 'Nivel 1' : validarNivel(req.body.nivel);
  const [r] = await pool.query(
    'INSERT INTO espacios (parqueadero_id, codigo, tipo, zona, piso, nivel) VALUES (?,?,?,?,?,?)',
    [req.body.parqueadero_id || 1, req.body.codigo, req.body.tipo, req.body.zona || 'general', piso, nivel]);
  res.status(201).json({ ok: true, mensaje: 'Celda creada', id: r.insertId });
};

exports.actualizar = async (req, res) => {
  const { codigo, tipo, zona } = req.body;
  if (tipo && !TIPOS.includes(tipo)) throw new HttpError(400, `tipo debe ser: ${TIPOS.join(', ')}`);
  if (zona && !ZONAS.includes(zona)) throw new HttpError(400, `zona debe ser: ${ZONAS.join(', ')}`);
  const piso = req.body.piso === undefined ? undefined : validarPiso(req.body.piso);
  const nivel = req.body.nivel === undefined ? undefined : validarNivel(req.body.nivel);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[celda]] = await conn.query('SELECT tipo FROM espacios WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!celda) throw new HttpError(404, 'Celda no encontrada');
    if (tipo && tipo !== celda.tipo) {
      const [[uso]] = await conn.query(
        `SELECT EXISTS(SELECT 1 FROM ingresos_salidas WHERE espacio_id = ? AND hora_salida IS NULL)
          OR EXISTS(SELECT 1 FROM reservas WHERE espacio_id = ? AND estado IN ('pendiente','confirmada')) AS asignada`,
        [req.params.id, req.params.id]);
      if (uso.asignada) throw new HttpError(409, 'No puedes cambiar el tipo de una celda con una entrada o reserva activa');
    }
    const { sets, valores } = armarSet({ codigo, tipo, zona, piso, nivel });
    await conn.query(`UPDATE espacios SET ${sets} WHERE id = ?`, [...valores, req.params.id]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  res.json({ ok: true, mensaje: 'Celda actualizada' });
};

// PATCH /api/espacios/:id/estado   { estado, vehiculo_id? }
exports.cambiarEstado = async (req, res) => {
  requerir(req.body, ['estado']);
  const { estado } = req.body;
  if (!ESTADOS.includes(estado)) throw new HttpError(400, `Estado debe ser: ${ESTADOS.join(', ')}`);
  if (estado === 'ocupado' || estado === 'reservado') {
    throw new HttpError(400, 'Las celdas se ocupan con una entrada o una reserva confirmada');
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[celda]] = await conn.query('SELECT id FROM espacios WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!celda) throw new HttpError(404, 'Celda no encontrada');
    const [[uso]] = await conn.query(
      `SELECT EXISTS(SELECT 1 FROM ingresos_salidas WHERE espacio_id = ? AND hora_salida IS NULL)
        OR EXISTS(SELECT 1 FROM reservas WHERE espacio_id = ? AND estado = 'confirmada'
          AND reserva_slot IS NOT NULL AND DATE_ADD(reserva_slot, INTERVAL 1 HOUR) > NOW()) AS asignada`,
      [req.params.id, req.params.id]);
    if (uso.asignada) throw new HttpError(409, 'No puedes liberar ni poner en mantenimiento una celda con una entrada o reserva activa');
    await conn.query('UPDATE espacios SET estado = ?, vehiculo_id = NULL WHERE id = ?', [estado, req.params.id]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  res.json({ ok: true, mensaje: `Celda ${estado}` });
};
