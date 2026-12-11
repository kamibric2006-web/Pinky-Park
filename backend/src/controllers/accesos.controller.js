const { pool } = require('../config/db');
const { HttpError, requerir, normalizarPlaca, ultimoDigito, ahora, aSql, calcularTarifa } = require('../utils/helpers');
const { vencerReservas, recalcularEstadoCelda } = require('../services/reservas.service');

// ¿La placa tiene pico y placa hoy?
async function placaRestringida(conn, placa) {
  const [rows] = await conn.query('SELECT digitos FROM restricciones WHERE dia_semana = ?', [ahora().getDay()]);
  if (!rows[0]) return false;
  const d = ultimoDigito(placa);
  return d !== null && rows[0].digitos.split(',').includes(d);
}

// POST /api/accesos/entrada  { placa, puerta?, espacio_id? }
exports.entrada = async (req, res) => {
  requerir(req.body, ['placa']);
  const placa = normalizarPlaca(req.body.placa);
  await vencerReservas();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[veh]] = await conn.query(
      `SELECT v.*, u.estado AS estado_clienta FROM vehiculos v JOIN usuarios u ON u.id = v.usuario_id WHERE v.placa = ?`, [placa]);
    if (!veh) throw new HttpError(404, 'El vehículo no está registrado. Regístralo antes de permitir el ingreso.');
    if (veh.estado_clienta !== 'activo') throw new HttpError(403, `Acceso denegado: la clienta propietaria está ${veh.estado_clienta}.`);
    if (await placaRestringida(conn, placa)) throw new HttpError(403, `Acceso denegado: la placa ${placa} tiene pico y placa hoy.`);

    const [abiertos] = await conn.query('SELECT id FROM ingresos_salidas WHERE vehiculo_id = ? AND hora_salida IS NULL', [veh.id]);
    if (abiertos.length) throw new HttpError(409, 'El vehículo ya se encuentra dentro del parqueadero');

    // Celda: la indicada, la que reservó hoy la propietaria, o la primera disponible del tipo
    let espacio;
    if (req.body.espacio_id) {
      [[espacio]] = await conn.query('SELECT * FROM espacios WHERE id = ? FOR UPDATE', [req.body.espacio_id]);
      if (!espacio) throw new HttpError(404, 'Celda no encontrada');
      if (espacio.tipo !== veh.tipo) throw new HttpError(400, `La celda es para ${espacio.tipo} y el vehículo es ${veh.tipo}`);
    } else {
      [[espacio]] = await conn.query(
        `SELECT e.* FROM reservas r JOIN espacios e ON e.id = r.espacio_id
         WHERE r.usuario_id = ? AND r.estado = 'confirmada'
           AND r.reserva_slot = TIMESTAMP(DATE(NOW()), MAKETIME(HOUR(NOW()),0,0))
           AND e.estado = 'reservado' AND e.tipo = ?
         LIMIT 1 FOR UPDATE`, [veh.usuario_id, veh.tipo]);
      if (!espacio) {
        [[espacio]] = await conn.query(
          "SELECT * FROM espacios WHERE estado = 'disponible' AND tipo = ? ORDER BY codigo LIMIT 1 FOR UPDATE", [veh.tipo]);
      }
      if (!espacio) throw new HttpError(409, 'No hay celdas disponibles para este tipo de vehículo');
    }
    if (espacio.estado === 'reservado') {
      const [ok] = await conn.query(
        `SELECT id FROM reservas WHERE espacio_id = ? AND usuario_id = ? AND estado = 'confirmada'
         AND reserva_slot = TIMESTAMP(DATE(NOW()), MAKETIME(HOUR(NOW()),0,0))`,
        [espacio.id, veh.usuario_id]);
      if (!ok.length) throw new HttpError(409, 'La celda está reservada por otra clienta');
    } else if (espacio.estado !== 'disponible') throw new HttpError(409, `La celda no está disponible (${espacio.estado})`);

    const [r] = await conn.query(
      `INSERT INTO ingresos_salidas (vehiculo_id, parqueadero_id, espacio_id, puerta_entrada, hora_entrada, registrado_por)
       VALUES (?,?,?,?,?,?)`, [veh.id, espacio.parqueadero_id, espacio.id, req.body.puerta || 'Principal', aSql(ahora()), req.usuario.id]);
    await conn.query("UPDATE espacios SET estado = 'ocupado', vehiculo_id = ? WHERE id = ?", [veh.id, espacio.id]);
    await conn.query(    `UPDATE reservas SET estado = 'cumplida', reserva_slot = NULL
     WHERE usuario_id = ? AND espacio_id = ? AND estado = 'confirmada'
       AND reserva_slot = TIMESTAMP(DATE(NOW()), MAKETIME(HOUR(NOW()),0,0))`,
      [veh.usuario_id, espacio.id]);
    await conn.commit();
    res.status(201).json({ ok: true, mensaje: 'Entrada registrada', id: r.insertId, placa, celda: espacio.codigo, zona: espacio.zona });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
};

// POST /api/accesos/salida  { placa, puerta?, tarifa_plana? }
// Cierra la estadía, calcula el importe según la tarifa configurada y libera la celda.
exports.salida = async (req, res) => {
  requerir(req.body, ['placa']);
  const placa = normalizarPlaca(req.body.placa);
  await vencerReservas();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[referencia]] = await conn.query(
      `SELECT i.id, i.espacio_id FROM ingresos_salidas i JOIN vehiculos v ON v.id = i.vehiculo_id
       WHERE v.placa = ? AND i.hora_salida IS NULL LIMIT 1`, [placa]);
    if (!referencia) throw new HttpError(404, 'No hay una entrada abierta para esa placa');
    await conn.query('SELECT id FROM espacios WHERE id = ? FOR UPDATE', [referencia.espacio_id]);
    const [[reg]] = await conn.query(
      `SELECT i.*, v.tipo FROM ingresos_salidas i JOIN vehiculos v ON v.id = i.vehiculo_id
       WHERE i.id = ? AND i.hora_salida IS NULL FOR UPDATE`, [referencia.id]);
    if (!reg) throw new HttpError(404, 'No hay una entrada abierta para esa placa');

    const salida = ahora();
    const entrada = new Date(reg.hora_entrada.replace(' ', 'T'));
    const minutos = Math.max(1, Math.ceil((salida - entrada) / 60000));
    const tarifaPlanaSolicitada = req.body.tarifa_plana;
    const usarTarifaPlana = tarifaPlanaSolicitada === true || tarifaPlanaSolicitada === 1 ||
      ['1', 'true', 'on'].includes(tarifaPlanaSolicitada);
    if (tarifaPlanaSolicitada !== undefined && !usarTarifaPlana &&
        ![false, 0, '0', 'false'].includes(tarifaPlanaSolicitada)) {
      throw new HttpError(400, 'tarifa_plana debe ser un valor booleano');
    }
    const [tar] = await conn.query('SELECT tiempo, precio FROM tarifas WHERE tipo_vehiculo = ?', [reg.tipo]);
    const t = Object.fromEntries(tar.map((x) => [x.tiempo, x.precio]));
    if (usarTarifaPlana && t.plana === undefined) {
      throw new HttpError(400, 'No hay tarifa plana configurada para este tipo de vehículo');
    }
    if (!usarTarifaPlana && t.minuto === undefined && !t.hora) {
      throw new HttpError(500, 'No hay tarifa por hora ni por minuto configurada para este tipo de vehículo');
    }
    const importeCalculado = usarTarifaPlana
      ? Number(t.plana)
      : calcularTarifa(minutos, t, entrada, salida);

    await conn.query('UPDATE ingresos_salidas SET hora_salida = ?, puerta_salida = ? WHERE id = ?',
      [aSql(salida), req.body.puerta || 'Principal', reg.id]);
    await recalcularEstadoCelda(conn, reg.espacio_id, true);
    await conn.commit();
    res.json({ ok: true, mensaje: 'Salida registrada', placa, minutos, importe_calculado: importeCalculado });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
};

// GET /api/accesos?abiertos=1&desde=&hasta=
exports.listar = async (req, res) => {
  const where = []; const p = [];
  if (req.query.abiertos === '1') where.push('i.hora_salida IS NULL');
  if (req.query.desde) { where.push('i.hora_entrada >= ?'); p.push(req.query.desde); }
  if (req.query.hasta) { where.push('i.hora_entrada <= ?'); p.push(req.query.hasta + ' 23:59:59'); }
  const [rows] = await pool.query(
    `SELECT i.id, v.placa, v.tipo, e.codigo AS celda, i.puerta_entrada, i.hora_entrada, i.puerta_salida, i.hora_salida
     FROM ingresos_salidas i JOIN vehiculos v ON v.id = i.vehiculo_id JOIN espacios e ON e.id = i.espacio_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.hora_entrada DESC LIMIT 500`, p);
  res.json({ ok: true, total: rows.length, data: rows });
};

// GET /api/accesos/verificar/:placa
exports.verificar = async (req, res) => {
  const placa = normalizarPlaca(req.params.placa);
  const restringida = await placaRestringida(pool, placa);
  res.json({ ok: true, placa, restringida, mensaje: restringida ? 'Placa con pico y placa hoy' : 'Placa autorizada hoy' });
};
