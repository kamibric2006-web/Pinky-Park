require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { pool } = require('../config/db');

const ENUMS = [
  { table: 'vehiculos', column: 'tipo', values: ['moto', 'auto', 'bicicleta'] },
  { table: 'espacios', column: 'tipo', values: ['moto', 'auto', 'bicicleta'] },
  { table: 'tarifas', column: 'tipo_vehiculo', values: ['moto', 'auto', 'bicicleta'] },
  { table: 'tarifas', column: 'tiempo', values: ['hora', 'fraccion_30min', 'dia', 'noche', 'minuto', 'plana'] }
];

const TARIFAS_EJEMPLO = [
  ['auto', 'plana', 18000],
  ['moto', 'plana', 9000],
  ['bicicleta', 'minuto', 20],
  ['bicicleta', 'hora', 1200],
  ['bicicleta', 'fraccion_30min', 700],
  ['bicicleta', 'dia', 6000],
  ['bicicleta', 'noche', 3500],
  ['bicicleta', 'plana', 5000]
];

const identificador = (nombre) => '`' + nombre.replace(/`/g, '``') + '`';

async function inspeccionarEnum(conn, definicion) {
  const [[columna]] = await conn.query(
    `SELECT COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_COMMENT, CHARACTER_SET_NAME, COLLATION_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [definicion.table, definicion.column]);
  if (!columna) throw new Error(`No existe ${definicion.table}.${definicion.column}; no se modificó esa columna.`);
  if (!/^enum\(/i.test(columna.COLUMN_TYPE)) {
    throw new Error(`${definicion.table}.${definicion.column} no es ENUM; no se modificó esa columna.`);
  }

  const opcionesActuales = [];
  const patronOpcion = /'((?:''|[^'])*)'/g;
  let coincidencia;
  while ((coincidencia = patronOpcion.exec(columna.COLUMN_TYPE))) {
    opcionesActuales.push(coincidencia[1].replace(/''/g, "'"));
  }
  const opcionesDesconocidas = opcionesActuales.filter((opcion) => !definicion.values.includes(opcion));
  if (opcionesDesconocidas.length) {
    throw new Error(
      `${definicion.table}.${definicion.column} contiene opciones no reconocidas (${opcionesDesconocidas.join(', ')}); no se alteró ningún ENUM.`);
  }

  const [filas] = await conn.query(
    `SELECT DISTINCT ${identificador(definicion.column)} AS valor FROM ${identificador(definicion.table)}`);
  const valoresDesconocidos = filas.map((fila) => fila.valor)
    .filter((valor) => valor !== null && !definicion.values.includes(valor));
  if (valoresDesconocidos.length) {
    throw new Error(
      `${definicion.table}.${definicion.column} contiene datos no reconocidos (${valoresDesconocidos.join(', ')}); no se alteró ningún ENUM.`);
  }
  return { definicion, columna, requiereCambio: definicion.values.some((valor) => !opcionesActuales.includes(valor)) };
}

async function ampliarEnum(conn, inspeccion) {
  if (!inspeccion.requiereCambio) return;
  const { definicion, columna } = inspeccion;
  const opciones = definicion.values.map((valor) => conn.escape(valor)).join(',');
  const charset = columna.CHARACTER_SET_NAME ? ` CHARACTER SET ${columna.CHARACTER_SET_NAME}` : '';
  const collation = columna.COLLATION_NAME ? ` COLLATE ${columna.COLLATION_NAME}` : '';
  const nullable = columna.IS_NULLABLE === 'YES' ? ' NULL' : ' NOT NULL';
  const defaultValue = columna.COLUMN_DEFAULT === null ? '' : ` DEFAULT ${conn.escape(columna.COLUMN_DEFAULT)}`;
  const comment = columna.COLUMN_COMMENT ? ` COMMENT ${conn.escape(columna.COLUMN_COMMENT)}` : '';
  await conn.query(
    `ALTER TABLE ${identificador(definicion.table)} MODIFY COLUMN ${identificador(definicion.column)}
     ENUM(${opciones})${charset}${collation}${nullable}${defaultValue}${comment}`);
}

async function agregarTarifasEjemplo(conn) {
  const [[parqueadero]] = await conn.query('SELECT id FROM parqueaderos WHERE id = 1');
  if (!parqueadero) throw new Error('No existe el parqueadero 1 para agregar las tarifas de ejemplo.');

  for (const [tipo, tiempo, precio] of TARIFAS_EJEMPLO) {
    const [[existente]] = await conn.query(
      `SELECT id FROM tarifas
       WHERE tipo_vehiculo = ? AND tiempo = ? AND (parqueadero_id = 1 OR parqueadero_id IS NULL)
       LIMIT 1`, [tipo, tiempo]);
    if (!existente) {
      await conn.query(
        'INSERT INTO tarifas (parqueadero_id, tipo_vehiculo, tiempo, precio) VALUES (1,?,?,?)',
        [tipo, tiempo, precio]);
    }
  }
}

async function run() {
  const conn = await pool.getConnection();
  try {
    const inspecciones = [];
    for (const definicion of ENUMS) inspecciones.push(await inspeccionarEnum(conn, definicion));
    for (const inspeccion of inspecciones) await ampliarEnum(conn, inspeccion);
    await agregarTarifasEjemplo(conn);
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  run()
    .then(() => console.log('Migración de tarifas y bicicletas completada'))
    .catch((error) => {
      console.error('No se pudo completar la migración de tarifas y bicicletas:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { run };
