const { pool } = require('../config/db');
const { HttpError, requerir } = require('../utils/helpers');
const { vencerReservas, recalcularEstadoCelda } = require('../services/reservas.service');

// GET /api/reservas  (clientas: las suyas | personal: todas)
exports.listar = async (req, res) => {
  await vencerReservas();
  const p = []; let where = '';
  if (req.usuario.rol === 'clienta') { where = 'WHERE r.usuario_id = ?'; p.push(req.usuario.id); }
  const [rows] = await pool.query(
    `SELECT r.id, r.fecha_reserva, r.reserva_slot, r.estado, e.codigo AS celda, e.tipo, e.zona, u.nombre AS clienta
     FROM reservas r LEFT JOIN espacios e ON e.id = r.espacio_id JOIN usuarios u ON u.id = r.usuario_id
     ${where} ORDER BY r.fecha_reserva DESC`, p);
  res.json({ ok: true, total: rows.length, data: rows });
};

// POST /api/reservas  { espacio_id, fecha_reserva }   (permiso crear_reserva)
exports.crear = async (req, res) => {
  requerir(req.body, ['espacio_id', 'fecha_reserva']);
  if (typeof req.body.fecha_reserva !== 'string') throw new HttpError(400, 'La fecha de reserva no es válida');
  const fechaSql = req.body.fecha_reserva.replace('T', ' ');
  const partes = fechaSql.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})(?::\d{2})?$/);
  const fecha = new Date(req.body.fecha_reserva);
  if (isNaN(fecha) || fecha < new Date()) throw new HttpError(400, 'La fecha de reserva debe ser futura');
  if (!partes) throw new HttpError(400, 'La fecha de reserva no es válida');
  const reservaSlot = `${partes[1]} ${partes[2]}:00:00`;
  const usuario_id = req.usuario.rol === 'clienta' ? req.usuario.id : (req.body.usuario_id || req.usuario.id);
  await vencerReservas();
  const conn = await pool.getConnection();
  let r;
  try {
    await conn.beginTransaction();
    const [[usr]] = await conn.query('SELECT verificada, estado FROM usuarios WHERE id = ?', [usuario_id]);
    if (!usr) throw new HttpError(404, 'Clienta no encontrada');
    if (usr.estado !== 'activo') throw new HttpError(403, 'La clienta no está activa');
    if (!usr.verificada) throw new HttpError(403, 'Tu identidad aún no ha sido verificada. Acércate al parqueadero con tu documento para poder agendar.');

    const [[esp]] = await conn.query('SELECT * FROM espacios WHERE id = ? FOR UPDATE', [req.body.espacio_id]);
    if (!esp) throw new HttpError(404, 'Celda no encontrada');
    if (esp.estado !== 'disponible') throw new HttpError(409, 'La celda no está disponible');
    const [[duplicada]] = await conn.query(
      `SELECT id FROM reservas WHERE espacio_id = ? AND reserva_slot = ?
       AND estado IN ('pendiente','confirmada') LIMIT 1 FOR UPDATE`, [esp.id, reservaSlot]);
    if (duplicada) throw new HttpError(409, 'Esa celda ya tiene una reserva para esa hora');
    [r] = await conn.query(
      `INSERT INTO reservas (usuario_id, parqueadero_id, espacio_id, fecha_reserva, reserva_slot)
       VALUES (?,?,?,?,?)`, [usuario_id, esp.parqueadero_id, esp.id, fechaSql, reservaSlot]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Esa celda ya tiene una reserva para esa hora');
    throw e;
  } finally {
    conn.release();
  }
  res.status(201).json({ ok: true, mensaje: 'Reserva creada. Queda pendiente de confirmación.', id: r.insertId });
};

// PATCH /api/reservas/:id/estado  { estado }
exports.cambiarEstado = async (req, res) => {
  requerir(req.body, ['estado']);
  const { estado } = req.body;
  if (!['confirmada', 'cancelada'].includes(estado)) throw new HttpError(400, 'Solo puedes confirmar o cancelar una reserva desde esta ruta');
  await vencerReservas();
  const conn = await pool.getConnection();
  let rsv;
  try {
    await conn.beginTransaction();
    const [[referencia]] = await conn.query('SELECT espacio_id FROM reservas WHERE id = ?', [req.params.id]);
    if (!referencia) throw new HttpError(404, 'Reserva no encontrada');
    if (referencia.espacio_id) {
      await conn.query('SELECT id FROM espacios WHERE id = ? FOR UPDATE', [referencia.espacio_id]);
    }
    [[rsv]] = await conn.query('SELECT * FROM reservas WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!rsv) throw new HttpError(404, 'Reserva no encontrada');
    if (req.usuario.rol === 'clienta') {
      if (rsv.usuario_id !== req.usuario.id) throw new HttpError(403, 'No puedes modificar esta reserva');
      if (estado !== 'cancelada') throw new HttpError(403, 'Solo puedes cancelar tu reserva');
    }
    if (!['pendiente', 'confirmada'].includes(rsv.estado)) {
      throw new HttpError(409, `La reserva ya está ${rsv.estado} y no se puede modificar`);
    }

    if (estado === 'confirmada') {
      if (rsv.estado !== 'pendiente') throw new HttpError(409, 'La reserva ya fue confirmada');
      if (!rsv.espacio_id || !rsv.reserva_slot) {
        throw new HttpError(409, 'La hora reservada ya venció');
      }
      const [[vigencia]] = await conn.query(
        'SELECT DATE_ADD(reserva_slot, INTERVAL 1 HOUR) > NOW() AS vigente FROM reservas WHERE id = ?', [rsv.id]);
      if (!vigencia || !vigencia.vigente) throw new HttpError(409, 'La hora reservada ya venció');
      const [[celda]] = await conn.query('SELECT id, estado FROM espacios WHERE id = ? FOR UPDATE', [rsv.espacio_id]);
      if (!celda || celda.estado !== 'disponible') throw new HttpError(409, 'La celda ya no está disponible');
      const [[otraReserva]] = await conn.query(
        `SELECT id FROM reservas WHERE espacio_id = ? AND id <> ?
         AND estado = 'confirmada' AND reserva_slot IS NOT NULL
         AND DATE_ADD(reserva_slot, INTERVAL 1 HOUR) > NOW() LIMIT 1 FOR UPDATE`,
        [rsv.espacio_id, rsv.id]);
      if (otraReserva) throw new HttpError(409, 'La celda ya tiene otra reserva confirmada');
      await conn.query("UPDATE reservas SET estado = 'confirmada' WHERE id = ?", [rsv.id]);
      await conn.query("UPDATE espacios SET estado = 'reservado', vehiculo_id = NULL WHERE id = ?", [rsv.espacio_id]);
    } else {
      await conn.query("UPDATE reservas SET estado = 'cancelada', reserva_slot = NULL WHERE id = ?", [rsv.id]);
      if (rsv.espacio_id) await recalcularEstadoCelda(conn, rsv.espacio_id, false);
    }
    await conn.query('INSERT INTO notificaciones (usuario_id, mensaje) VALUES (?, ?)',
      [rsv.usuario_id, `Tu reserva #${rsv.id} quedó ${estado}.`]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Esa celda ya tiene una reserva para esa hora');
    throw e;
  } finally {
    conn.release();
  }
  res.json({ ok: true, mensaje: `Reserva ${estado}` });
};
