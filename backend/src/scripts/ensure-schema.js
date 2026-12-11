// Actualiza la base de datos existente con las columnas/tablas que exige el código actual.
// Es idempotente: se puede ejecutar en cada arranque sin dañar datos.
const { pool } = require('../config/db');
const { run: migrarEstadoRoles } = require('./migrate-role-status');
const { run: migrarCargosCuentas } = require('./migrate-account-cargos');
const { run: migrarRecuperacion } = require('./migrate-password-recovery');
const { run: migrarDescripcionesPermisos } = require('./migrate-permission-descriptions');

async function asegurarColumnaCambioClave() {
  const [[columna]] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'debe_cambiar_contrasena'`);
  if (!columna) {
    await pool.query('ALTER TABLE usuarios ADD COLUMN debe_cambiar_contrasena TINYINT(1) NOT NULL DEFAULT 0');
  }
}

async function ensureSchema() {
  await asegurarColumnaCambioClave();
  await migrarDescripcionesPermisos();
  await migrarEstadoRoles();
  await migrarCargosCuentas();
  await migrarRecuperacion();
}

module.exports = { ensureSchema };
