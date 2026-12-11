require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { pool } = require('../config/db');

async function run() {
  const [[columna]] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'roles' AND COLUMN_NAME = 'estado'`);
  if (!columna) {
    await pool.query("ALTER TABLE roles ADD COLUMN estado ENUM('activo','inactivo') NOT NULL DEFAULT 'activo'");
  }
  await pool.query("UPDATE roles SET estado = 'activo' WHERE estado IS NULL");
  await pool.query(
    "UPDATE roles SET estado = 'activo' WHERE nombre IN ('administradora', 'operadora', 'clienta')");
}

if (require.main === module) {
  run()
    .then(() => console.log('Migración de estado de roles completada'))
    .catch((error) => {
      console.error('No se pudo completar la migración de estado de roles:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { run };
