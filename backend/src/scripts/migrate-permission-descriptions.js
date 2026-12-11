require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { pool } = require('../config/db');

async function run() {
  const conn = await pool.getConnection();
  try {
    const [[columna]] = await conn.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'permisos' AND COLUMN_NAME = 'descripcion'`);
    if (!columna) {
      await conn.query(
        "ALTER TABLE permisos ADD COLUMN descripcion VARCHAR(255) NOT NULL DEFAULT '' AFTER nombre");
    }
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  run()
    .then(() => console.log('Migración de descripciones de permisos completada'))
    .catch((error) => {
      console.error('No se pudo completar la migración de permisos:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { run };
