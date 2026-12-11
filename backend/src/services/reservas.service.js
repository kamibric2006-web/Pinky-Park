const { pool } = require('../config/db');

async function recalcularEstadoCelda(conn, espacioId, liberarOcupada) {
  const [[espacio]] = await conn.query('SELECT id, estado FROM espacios WHERE id = ? FOR UPDATE', [espacioId]);
  if (!espacio) return;

  const [[ingreso]] = await conn.query(
    'SELECT vehiculo_id FROM ingresos_salidas WHERE espacio_id = ? AND hora_salida IS NULL LIMIT 1', [espacioId]);
  if (ingreso) {
    await conn.query("UPDATE espacios SET estado = 'ocupado', vehiculo_id = ? WHERE id = ?",
      [ingreso.vehiculo_id, espacioId]);
    return;
  }

  if (espacio.estado === 'mantenimiento') {
    await conn.query('UPDATE espacios SET vehiculo_id = NULL WHERE id = ?', [espacioId]);
    return;
  }

  const [[reservaActiva]] = await conn.query(
    `SELECT id FROM reservas WHERE espacio_id = ? AND estado = 'confirmada'
     AND reserva_slot IS NOT NULL AND DATE_ADD(reserva_slot, INTERVAL 1 HOUR) > NOW()
     ORDER BY reserva_slot LIMIT 1`, [espacioId]);
  if (reservaActiva) {
    await conn.query("UPDATE espacios SET estado = 'reservado', vehiculo_id = NULL WHERE id = ?", [espacioId]);
  } else if (espacio.estado === 'reservado' || (liberarOcupada && espacio.estado === 'ocupado')) {
    await conn.query("UPDATE espacios SET estado = 'disponible', vehiculo_id = NULL WHERE id = ?", [espacioId]);
  }
}

async function vencerReservas() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [celdas] = await conn.query(
      `SELECT DISTINCT espacio_id FROM reservas
       WHERE estado IN ('pendiente','confirmada') AND reserva_slot IS NOT NULL
         AND DATE_ADD(reserva_slot, INTERVAL 1 HOUR) <= NOW()
       ORDER BY espacio_id`);
    for (const celda of celdas) {
      if (celda.espacio_id !== null) {
        await conn.query('SELECT id FROM espacios WHERE id = ? FOR UPDATE', [celda.espacio_id]);
      }
    }

    const [vencidas] = await conn.query(
      `SELECT id, espacio_id FROM reservas
       WHERE estado IN ('pendiente','confirmada') AND reserva_slot IS NOT NULL
         AND DATE_ADD(reserva_slot, INTERVAL 1 HOUR) <= NOW()
       ORDER BY espacio_id, id FOR UPDATE`);
    if (!vencidas.length) {
      await conn.commit();
      return 0;
    }

    await conn.query(
      `UPDATE reservas SET estado = 'vencida', reserva_slot = NULL
       WHERE id IN (?)`, [vencidas.map((reserva) => reserva.id)]);

    const espaciosARevisar = [...new Set(vencidas.map((reserva) => reserva.espacio_id).filter(Boolean))];
    for (const espacioId of espaciosARevisar) {
      await recalcularEstadoCelda(conn, espacioId, false);
    }

    await conn.commit();
    return vencidas.length;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

module.exports = { vencerReservas, recalcularEstadoCelda };
