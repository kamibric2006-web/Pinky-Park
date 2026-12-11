require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { pool } = require('../config/db');

const MIGRATION_ID = 'spaces-sixty-reservation-slots-expiry-v1';
const TARGETS = { auto: 40, moto: 20 };
const PREFIXES = { auto: 'A', moto: 'M' };

async function columnaExiste(conn, tabla, columna) {
  const [[result]] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [tabla, columna]);
  return !!result;
}

async function indiceExiste(conn, tabla, indice) {
  const [[result]] = await conn.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`, [tabla, indice]);
  return !!result;
}

async function indiceUnicoExiste(conn, tabla, columna) {
  const [[result]] = await conn.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND NON_UNIQUE = 0
     GROUP BY INDEX_NAME HAVING COUNT(*) = 1 AND MAX(COLUMN_NAME) = ? LIMIT 1`, [tabla, columna]);
  return !!result;
}

async function asegurarEsquema(conn) {
  await conn.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       id VARCHAR(120) NOT NULL PRIMARY KEY,
       applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
     ) ENGINE=InnoDB`);

  if (!await columnaExiste(conn, 'usuarios', 'tipo_documento')) {
    await conn.query("ALTER TABLE usuarios ADD COLUMN tipo_documento ENUM('CC','CE','TI','PAS') NOT NULL DEFAULT 'CC' AFTER nombre");
  }
  if (!await columnaExiste(conn, 'usuarios', 'foto')) {
    await conn.query('ALTER TABLE usuarios ADD COLUMN foto VARCHAR(255) DEFAULT NULL AFTER correo');
  }
  if (!await columnaExiste(conn, 'vehiculos', 'modelo')) {
    await conn.query('ALTER TABLE vehiculos ADD COLUMN modelo VARCHAR(30) DEFAULT NULL AFTER color');
  }
  if (!await columnaExiste(conn, 'espacios', 'vehiculo_id')) {
    await conn.query('ALTER TABLE espacios ADD COLUMN vehiculo_id INT DEFAULT NULL');
  }
  const [[fkVehiculo]] = await conn.query(
    `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'espacios' AND COLUMN_NAME = 'vehiculo_id'
       AND REFERENCED_TABLE_NAME = 'vehiculos' LIMIT 1`);
  if (!fkVehiculo) {
    await conn.query(
      'ALTER TABLE espacios ADD CONSTRAINT fk_espacios_veh FOREIGN KEY (vehiculo_id) REFERENCES vehiculos (id) ON DELETE SET NULL');
  }
  if (!await columnaExiste(conn, 'ingresos_salidas', 'registrado_por')) {
    await conn.query('ALTER TABLE ingresos_salidas ADD COLUMN registrado_por INT DEFAULT NULL');
  }
  const [[fkRegistro]] = await conn.query(
    `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ingresos_salidas' AND COLUMN_NAME = 'registrado_por'
       AND REFERENCED_TABLE_NAME = 'usuarios' LIMIT 1`);
  if (!fkRegistro) {
    await conn.query(
      'ALTER TABLE ingresos_salidas ADD CONSTRAINT fk_is_registrado_por FOREIGN KEY (registrado_por) REFERENCES usuarios (id) ON DELETE SET NULL');
  }
  if (!await columnaExiste(conn, 'ingresos_salidas', 'puerta_entrada')) {
    await conn.query("ALTER TABLE ingresos_salidas ADD COLUMN puerta_entrada VARCHAR(30) NOT NULL DEFAULT 'Principal'");
  }
  if (!await columnaExiste(conn, 'ingresos_salidas', 'puerta_salida')) {
    await conn.query('ALTER TABLE ingresos_salidas ADD COLUMN puerta_salida VARCHAR(30) DEFAULT NULL');
  }
  if (!await columnaExiste(conn, 'incidentes', 'vehiculo_id')) {
    await conn.query('ALTER TABLE incidentes ADD COLUMN vehiculo_id INT DEFAULT NULL');
  }
  const [[fkIncidenteVehiculo]] = await conn.query(
    `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'incidentes' AND COLUMN_NAME = 'vehiculo_id'
       AND REFERENCED_TABLE_NAME = 'vehiculos' LIMIT 1`);
  if (!fkIncidenteVehiculo) {
    await conn.query(
      'ALTER TABLE incidentes ADD CONSTRAINT fk_inc_veh FOREIGN KEY (vehiculo_id) REFERENCES vehiculos (id) ON DELETE SET NULL');
  }

  await conn.query(
    `CREATE TABLE IF NOT EXISTS restricciones (
       id INT NOT NULL AUTO_INCREMENT,
       dia_semana TINYINT NOT NULL,
       digitos VARCHAR(20) NOT NULL,
       descripcion VARCHAR(255) DEFAULT NULL,
       PRIMARY KEY (id),
       UNIQUE KEY uk_restriccion_dia (dia_semana)
     ) ENGINE=InnoDB`);
  const [diasDuplicados] = await conn.query(
    'SELECT dia_semana FROM restricciones GROUP BY dia_semana HAVING COUNT(*) > 1 LIMIT 1');
  if (diasDuplicados.length) {
    throw new Error('Hay días duplicados en restricciones; resuélvelos antes de agregar la restricción única.');
  }
  if (!await indiceUnicoExiste(conn, 'restricciones', 'dia_semana')) {
    await conn.query('ALTER TABLE restricciones ADD UNIQUE KEY uk_restriccion_dia (dia_semana)');
  }
  await conn.query(
    `INSERT IGNORE INTO restricciones (dia_semana, digitos, descripcion) VALUES
     (1,'1,2','Lunes'), (2,'3,4','Martes'), (3,'5,6','Miércoles'),
     (4,'7,8','Jueves'), (5,'9,0','Viernes')`);

  const [documentosDuplicados] = await conn.query(
    `SELECT documento FROM usuarios GROUP BY documento HAVING COUNT(*) > 1 LIMIT 1`);
  if (documentosDuplicados.length) {
    throw new Error('Hay documentos duplicados; resuélvelos antes de agregar la restricción única.');
  }
  if (!await indiceUnicoExiste(conn, 'usuarios', 'documento')) {
    await conn.query('ALTER TABLE usuarios ADD UNIQUE KEY uk_usuarios_documento (documento)');
  }

  const [[estadoColumna]] = await conn.query(
    `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservas' AND COLUMN_NAME = 'estado'`);
  if (!estadoColumna) throw new Error('No existe reservas.estado; no se modificó la base.');
  if (!estadoColumna.COLUMN_TYPE.includes("'vencida'")) {
    const [estados] = await conn.query('SELECT DISTINCT estado FROM reservas');
    const noReconocidos = estados.map((r) => r.estado)
      .filter((estado) => !['pendiente', 'confirmada', 'cancelada', 'cumplida'].includes(estado));
    if (noReconocidos.length) {
      throw new Error(`Hay estados de reserva no reconocidos; resuélvelos antes de migrar: ${noReconocidos.join(', ')}`);
    }
    await conn.query(
      `ALTER TABLE reservas MODIFY estado
       ENUM('pendiente','confirmada','cancelada','cumplida','vencida') NOT NULL DEFAULT 'pendiente'`);
  }

  if (!await columnaExiste(conn, 'reservas', 'reserva_slot')) {
    await conn.query('ALTER TABLE reservas ADD COLUMN reserva_slot DATETIME DEFAULT NULL AFTER fecha_reserva');
  }
}

async function poblarCeldas(conn) {
  const [parqueaderos] = await conn.query('SELECT id FROM parqueaderos ORDER BY id');
  if (!parqueaderos.length) throw new Error('No hay parqueaderos configurados para agregar celdas.');

  for (const parqueadero of parqueaderos) {
    const [espacios] = await conn.query(
      'SELECT codigo, tipo FROM espacios WHERE parqueadero_id = ?', [parqueadero.id]);
    const codigos = new Set(espacios.map((espacio) => espacio.codigo));
    const conteo = { auto: 0, moto: 0 };
    espacios.forEach((espacio) => { if (conteo[espacio.tipo] !== undefined) conteo[espacio.tipo]++; });

    for (const tipo of ['auto', 'moto']) {
      let numero = 1;
      while (conteo[tipo] < TARGETS[tipo]) {
        const codigo = `${PREFIXES[tipo]}-${String(numero).padStart(2, '0')}`;
        numero++;
        if (codigos.has(codigo)) continue;
        const zona = numero % 8 === 0 ? 'cerca_entrada' : (numero % 4 === 0 ? 'techado' : 'general');
        await conn.query(
          `INSERT INTO espacios (parqueadero_id, codigo, tipo, zona, estado)
           VALUES (?, ?, ?, ?, 'disponible')`, [parqueadero.id, codigo, tipo, zona]);
        codigos.add(codigo);
        conteo[tipo]++;
      }
    }

    const [totales] = await conn.query(
      `SELECT tipo, COUNT(*) AS cantidad FROM espacios WHERE parqueadero_id = ? GROUP BY tipo`,
      [parqueadero.id]);
    const conteos = { auto: 0, moto: 0 };
    totales.forEach((fila) => { conteos[fila.tipo] = Number(fila.cantidad); });
    const total = conteos.auto + conteos.moto;
    if (total < 60) throw new Error(`No fue posible asegurar 60 celdas para el parqueadero ${parqueadero.id}.`);
    await conn.query(
      `UPDATE parqueaderos SET capacidad_total = ?, capacidad_autos = ?, capacidad_motos = ? WHERE id = ?`,
      [total, conteos.auto, conteos.moto, parqueadero.id]);
  }
}

async function reconciliarEstados(conn) {
  const [entradasDuplicadas] = await conn.query(
    `SELECT espacio_id, COUNT(*) AS cantidad FROM ingresos_salidas
     WHERE hora_salida IS NULL GROUP BY espacio_id HAVING COUNT(*) > 1 LIMIT 1`);
  if (entradasDuplicadas.length) {
    throw new Error(`La celda ${entradasDuplicadas[0].espacio_id} tiene más de una entrada abierta; resuélvela antes de migrar.`);
  }
  const [placasIncompatibles] = await conn.query(
    `SELECT i.id FROM ingresos_salidas i
     JOIN espacios e ON e.id = i.espacio_id
     JOIN vehiculos v ON v.id = i.vehiculo_id
     WHERE i.hora_salida IS NULL AND e.tipo <> v.tipo LIMIT 1`);
  if (placasIncompatibles.length) {
    throw new Error(`La entrada abierta ${placasIncompatibles[0].id} tiene un vehículo incompatible con su celda.`);
  }

  await conn.query(
    `UPDATE espacios e
     JOIN ingresos_salidas i ON i.espacio_id = e.id AND i.hora_salida IS NULL
     SET e.estado = 'ocupado', e.vehiculo_id = i.vehiculo_id`);
  await conn.query(
    `UPDATE espacios e
     SET e.estado = 'reservado', e.vehiculo_id = NULL
     WHERE e.estado = 'disponible'
       AND EXISTS (SELECT 1 FROM reservas r WHERE r.espacio_id = e.id AND r.estado = 'confirmada'
         AND r.reserva_slot IS NOT NULL AND DATE_ADD(r.reserva_slot, INTERVAL 1 HOUR) > NOW())
       AND NOT EXISTS (SELECT 1 FROM ingresos_salidas i WHERE i.espacio_id = e.id AND i.hora_salida IS NULL)`);
  await conn.query(
    `UPDATE espacios e
     SET e.estado = 'disponible', e.vehiculo_id = NULL
     WHERE e.estado = 'reservado'
       AND NOT EXISTS (SELECT 1 FROM reservas r WHERE r.espacio_id = e.id AND r.estado = 'confirmada'
         AND r.reserva_slot IS NOT NULL AND DATE_ADD(r.reserva_slot, INTERVAL 1 HOUR) > NOW())
       AND NOT EXISTS (SELECT 1 FROM ingresos_salidas i WHERE i.espacio_id = e.id AND i.hora_salida IS NULL)`);
}

async function run() {
  const conn = await pool.getConnection();
  let enTransaccion = false;
  try {
    await asegurarEsquema(conn);
    await conn.beginTransaction();
    enTransaccion = true;
    await conn.query(
      `UPDATE reservas SET reserva_slot = TIMESTAMP(DATE(fecha_reserva), MAKETIME(HOUR(fecha_reserva),0,0))
       WHERE estado IN ('pendiente','confirmada') AND reserva_slot IS NULL`);
    await conn.query(
      `UPDATE reservas SET estado = 'vencida', reserva_slot = NULL
       WHERE estado IN ('pendiente','confirmada') AND reserva_slot IS NOT NULL
         AND DATE_ADD(reserva_slot, INTERVAL 1 HOUR) <= NOW()`);
    await conn.commit();
    enTransaccion = false;

    const [duplicadas] = await conn.query(
      `SELECT espacio_id, reserva_slot, GROUP_CONCAT(id ORDER BY id) AS reservas
       FROM reservas WHERE espacio_id IS NOT NULL AND reserva_slot IS NOT NULL
       GROUP BY espacio_id, reserva_slot HAVING COUNT(*) > 1 LIMIT 5`);
    if (duplicadas.length) {
      const detalle = duplicadas.map((fila) => `celda ${fila.espacio_id}, ${fila.reserva_slot}, reservas ${fila.reservas}`).join('; ');
      throw new Error(`Hay reservas duplicadas por celda y hora (${detalle}); no se borró ningún registro.`);
    }
    if (!await indiceExiste(conn, 'reservas', 'uk_reserva_espacio_slot')) {
      await conn.query('ALTER TABLE reservas ADD UNIQUE KEY uk_reserva_espacio_slot (espacio_id, reserva_slot)');
    }
    if (!await indiceExiste(conn, 'reservas', 'idx_reserva_estado_slot')) {
      await conn.query('ALTER TABLE reservas ADD KEY idx_reserva_estado_slot (estado, reserva_slot)');
    }

    await conn.beginTransaction();
    enTransaccion = true;
    await poblarCeldas(conn);
    await reconciliarEstados(conn);
    await conn.query('INSERT IGNORE INTO schema_migrations (id) VALUES (?)', [MIGRATION_ID]);
    await conn.commit();
    enTransaccion = false;
  } catch (error) {
    if (enTransaccion) await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  run()
    .then(() => console.log('Migración de celdas y reservas completada'))
    .catch((error) => {
      console.error('No se pudo completar la migración de celdas:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { run };
