require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const { validarContrasena } = require('../utils/helpers');

const MIGRATION_ID = 'roles-operadora-clientas-admin-inicial-v1';
const ADMIN_CREDENTIALS_MIGRATION_ID = 'admin-password-env-official-v2';
const ADMIN_DOCUMENTO = '1000000001';
const ROLES = ['administradora', 'operadora', 'clienta'];
const ALIASES = {
  administradora: [],
  operadora: ['vigilante', 'cajera'],
  clienta: ['usuaria', 'clientas']
};
const PERMISOS_OPERADORA = [
  'ver_celdas_reservas', 'gestionar_vehiculos', 'registrar_ingreso_salida',
  'verificar_identidad', 'atender_alertas', 'gestionar_incidentes', 'gestionar_clientas'
];
const PERMISOS_CLIENTAS = [
  'ver_celdas_reservas', 'crear_reserva', 'solicitar_acompanamiento', 'activar_alerta_panico'
];

async function asegurarColumnaCambioClave(conn) {
  const [[columna]] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'debe_cambiar_contrasena'`);
  if (!columna) {
    await conn.query('ALTER TABLE usuarios ADD COLUMN debe_cambiar_contrasena TINYINT(1) NOT NULL DEFAULT 0');
  }
}

async function obtenerIdRol(conn, nombre) {
  const [[rol]] = await conn.query('SELECT id FROM roles WHERE nombre = ?', [nombre]);
  if (rol) return rol.id;
  const [resultado] = await conn.query('INSERT INTO roles (nombre) VALUES (?)', [nombre]);
  return resultado.insertId;
}

async function migrarAliasRol(conn, alias, idDestino) {
  const [[anterior]] = await conn.query('SELECT id FROM roles WHERE nombre = ?', [alias]);
  if (!anterior || anterior.id === idDestino) return;
  await conn.query(
    `INSERT IGNORE INTO roles_permisos (rol_id, permiso_id)
     SELECT ?, permiso_id FROM roles_permisos WHERE rol_id = ?`, [idDestino, anterior.id]);
  await conn.query('UPDATE usuarios SET rol_id = ? WHERE rol_id = ?', [idDestino, anterior.id]);
  await conn.query('DELETE FROM roles_permisos WHERE rol_id = ?', [anterior.id]);
  await conn.query('DELETE FROM roles WHERE id = ?', [anterior.id]);
}

async function normalizarPermisoClientas(conn) {
  const [[anterior]] = await conn.query('SELECT id FROM permisos WHERE nombre = ?', ['gestionar_usuarias']);
  const [[actual]] = await conn.query('SELECT id FROM permisos WHERE nombre = ?', ['gestionar_clientas']);
  if (anterior && actual) {
    await conn.query(
      `INSERT IGNORE INTO roles_permisos (rol_id, permiso_id)
       SELECT rp.rol_id, ? FROM roles_permisos rp WHERE rp.permiso_id = ?`, [actual.id, anterior.id]);
    await conn.query('DELETE FROM roles_permisos WHERE permiso_id = ?', [anterior.id]);
    await conn.query('DELETE FROM permisos WHERE id = ?', [anterior.id]);
  } else if (anterior) {
    await conn.query('UPDATE permisos SET nombre = ? WHERE id = ?', ['gestionar_clientas', anterior.id]);
  } else if (!actual) {
    await conn.query('INSERT INTO permisos (nombre) VALUES (?)', ['gestionar_clientas']);
  }
}

async function asignarPermisos(conn, rolId, permisos) {
  await conn.query('DELETE FROM roles_permisos WHERE rol_id = ?', [rolId]);
  if (permisos === null) {
    await conn.query(
      'INSERT INTO roles_permisos (rol_id, permiso_id) SELECT ?, id FROM permisos', [rolId]);
    return;
  }
  for (const nombre of permisos) {
    const [[permiso]] = await conn.query('SELECT id FROM permisos WHERE nombre = ?', [nombre]);
    if (!permiso) throw new Error(`Falta configurar el permiso requerido: ${nombre}`);
    await conn.query('INSERT INTO roles_permisos (rol_id, permiso_id) VALUES (?,?)', [rolId, permiso.id]);
  }
}

async function hashContrasenaAdmin() {
  const contrasena = process.env.ADMIN_INITIAL_PASSWORD;
  if (!contrasena) throw new Error('Define ADMIN_INITIAL_PASSWORD en el entorno antes de crear o migrar la cuenta principal');
  validarContrasena(contrasena);
  return bcrypt.hash(contrasena, 10);
}

function hashBcryptValido(hash) {
  return typeof hash === 'string' && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash);
}

async function asegurarCuentaPrincipal(conn, idAdministradora, credencialesMigradas) {
  const [[admin]] = await conn.query('SELECT id, contrasena FROM usuarios WHERE documento = ?', [ADMIN_DOCUMENTO]);
  if (admin) {
    if (!credencialesMigradas || !hashBcryptValido(admin.contrasena)) {
      const hash = await hashContrasenaAdmin();
      await conn.query(
        `UPDATE usuarios SET contrasena = ?, debe_cambiar_contrasena = 0, verificada = 1,
           fecha_verificacion = NOW(), rol_id = ?, estado = 'activo' WHERE id = ?`,
        [hash, idAdministradora, admin.id]);
    } else {
      await conn.query(
        `UPDATE usuarios SET debe_cambiar_contrasena = 0, rol_id = ?, estado = 'activo' WHERE id = ?`,
        [idAdministradora, admin.id]);
    }
    return;
  }

  const hash = await hashContrasenaAdmin();
  await conn.query(
    `INSERT INTO usuarios
       (nombre, documento, telefono, correo, contrasena, verificada, fecha_verificacion, rol_id, debe_cambiar_contrasena, estado)
     VALUES (?,?,?,?,?,1,NOW(),?,0,'activo')`,
    ['Administradora Principal', ADMIN_DOCUMENTO, '3001111111', 'admin@parqueaderorosa.com', hash, idAdministradora]);
}

async function run() {
  const conn = await pool.getConnection();
  try {
    await asegurarColumnaCambioClave(conn);
    await conn.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         id VARCHAR(120) NOT NULL PRIMARY KEY,
         applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
       ) ENGINE=InnoDB`);

    await conn.beginTransaction();

    const ids = {};
    for (const nombre of ROLES) ids[nombre] = await obtenerIdRol(conn, nombre);
    for (const nombre of ROLES) {
      for (const alias of ALIASES[nombre]) await migrarAliasRol(conn, alias, ids[nombre]);
    }

    await normalizarPermisoClientas(conn);
    const [[migracion]] = await conn.query('SELECT id FROM schema_migrations WHERE id = ?', [ADMIN_CREDENTIALS_MIGRATION_ID]);
    await asegurarCuentaPrincipal(conn, ids.administradora, !!migracion);

    await asignarPermisos(conn, ids.administradora, null);
    await asignarPermisos(conn, ids.operadora, PERMISOS_OPERADORA);
    await asignarPermisos(conn, ids.clienta, PERMISOS_CLIENTAS);
    await conn.query('INSERT IGNORE INTO schema_migrations (id) VALUES (?)', [MIGRATION_ID]);
    await conn.query('INSERT IGNORE INTO schema_migrations (id) VALUES (?)', [ADMIN_CREDENTIALS_MIGRATION_ID]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  run()
    .then(() => console.log('Migración de roles y cuenta principal completada'))
    .catch((e) => {
      console.error('No se pudo completar la migración:', e.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { run };
