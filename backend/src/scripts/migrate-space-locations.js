require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { pool } = require('../config/db');

async function columnaExiste(conn, columna) {
  const [[result]] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'espacios' AND COLUMN_NAME = ?`, [columna]);
  return !!result;
}

async function run() {
  const conn = await pool.getConnection();
  try {
    if (!await columnaExiste(conn, 'piso')) {
      await conn.query('ALTER TABLE espacios ADD COLUMN piso TINYINT NOT NULL DEFAULT 1 AFTER zona');
    }
    if (!await columnaExiste(conn, 'nivel')) {
      await conn.query("ALTER TABLE espacios ADD COLUMN nivel VARCHAR(20) NOT NULL DEFAULT 'Nivel 1' AFTER piso");
    }
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  run()
    .then(() => console.log('Migración de ubicación de celdas completada'))
    .catch((error) => {
      console.error('No se pudo completar la migración de ubicación de celdas:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { run };
