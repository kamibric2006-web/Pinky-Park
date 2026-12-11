require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { pool } = require('../config/db');

const MIGRATION_ID = 'account-cargos-and-user-permissions-v1';
const CARGOS = [
  ['Cajera / Recepcionista', 'Atención a clientas y recaudo.'],
  ['Operario de Logística', 'Apoyo en la operación y organización del parqueadero.'],
  ['Vigilante', 'Vigilancia y atención de alertas de seguridad.'],
  ['Aseo', 'Servicios generales y mantenimiento de espacios.']
];
const PERMISOS_MODULO = [
  ['ver_celdas_reservas', 'Ver las celdas y las reservas.'],
  ['gestionar_vehiculos', 'Consultar y gestionar vehículos.'],
  ['gestionar_roles_permisos', 'Consultar roles y administrar sus permisos.']
];

async function run() {
  const conn = await pool.getConnection();
  try {
    const [[descripcion]] = await conn.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'permisos' AND COLUMN_NAME = 'descripcion'`);
    if (!descripcion) {
      await conn.query(
        "ALTER TABLE permisos ADD COLUMN descripcion VARCHAR(255) NOT NULL DEFAULT '' AFTER nombre");
    }
    await conn.query(
      `CREATE TABLE IF NOT EXISTS cargos (
         id_cargo INT NOT NULL AUTO_INCREMENT,
         nombre VARCHAR(100) NOT NULL,
         descripcion VARCHAR(255) NOT NULL DEFAULT '',
         activo TINYINT(1) NOT NULL DEFAULT 1,
         PRIMARY KEY (id_cargo),
         UNIQUE KEY uk_cargos_nombre (nombre)
       ) ENGINE=InnoDB`);
    await conn.query(
      `CREATE TABLE IF NOT EXISTS usuario_cargos (
         id_usuario INT NOT NULL,
         id_cargo INT NOT NULL,
         PRIMARY KEY (id_usuario, id_cargo),
         KEY idx_usuario_cargos_cargo (id_cargo),
         CONSTRAINT fk_usuario_cargos_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id) ON DELETE CASCADE,
         CONSTRAINT fk_usuario_cargos_cargo FOREIGN KEY (id_cargo) REFERENCES cargos (id_cargo) ON DELETE CASCADE
       ) ENGINE=InnoDB`);
    await conn.query(
      `CREATE TABLE IF NOT EXISTS usuario_permisos_config (
         id_usuario INT NOT NULL,
         personalizado TINYINT(1) NOT NULL DEFAULT 1,
         PRIMARY KEY (id_usuario),
         CONSTRAINT fk_usuario_permisos_config_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id) ON DELETE CASCADE
       ) ENGINE=InnoDB`);
    await conn.query(
      `CREATE TABLE IF NOT EXISTS usuario_permisos (
         id_usuario INT NOT NULL,
         id_permiso INT NOT NULL,
         PRIMARY KEY (id_usuario, id_permiso),
         KEY idx_usuario_permisos_permiso (id_permiso),
         CONSTRAINT fk_usuario_permisos_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id) ON DELETE CASCADE,
         CONSTRAINT fk_usuario_permisos_permiso FOREIGN KEY (id_permiso) REFERENCES permisos (id) ON DELETE CASCADE
       ) ENGINE=InnoDB`);
    await conn.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         id VARCHAR(120) NOT NULL PRIMARY KEY,
         applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
       ) ENGINE=InnoDB`);

    await conn.beginTransaction();
    for (const [nombre, descripcion] of CARGOS) {
      await conn.query(
        `INSERT INTO cargos (nombre, descripcion, activo) VALUES (?,?,1)
         ON DUPLICATE KEY UPDATE descripcion = VALUES(descripcion)`,
        [nombre, descripcion]);
    }
    for (const [nombre, descripcion] of PERMISOS_MODULO) {
      await conn.query(
        `INSERT INTO permisos (nombre, descripcion) VALUES (?,?)
         ON DUPLICATE KEY UPDATE descripcion = VALUES(descripcion)`,
        [nombre, descripcion]);
    }
    await conn.query('INSERT IGNORE INTO schema_migrations (id) VALUES (?)', [MIGRATION_ID]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  run()
    .then(() => console.log('Migración de cargos y permisos individuales completada'))
    .catch((error) => {
      console.error('No se pudo completar la migración:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { run };
