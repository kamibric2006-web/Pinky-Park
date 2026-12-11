require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const fs = require('fs');
const path = require('path');
const { pool } = require('../config/db');

async function run() {
  const migration = path.join(__dirname, '..', '..', '..', 'database', 'migrations', '2026-12-08-password-recovery.sql');
  await pool.query(fs.readFileSync(migration, 'utf8'));
}

if (require.main === module) {
  run()
    .then(() => console.log('Migración de recuperación de contraseña completada'))
    .catch((error) => {
      console.error('No se pudo completar la migración de recuperación de contraseña:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { run };
