require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const { validarContrasena } = require('../utils/helpers');
const { run: migrarRoles } = require('./migrate-roles');
const { run: migrarEstadoRoles } = require('./migrate-role-status');
const { run: migrarCargosCuentas } = require('./migrate-account-cargos');
const { run: migrarCeldas } = require('./migrate-spaces');
const { run: migrarDescripcionesPermisos } = require('./migrate-permission-descriptions');
const { run: retirarPermisoCobrar } = require('./migrate-remove-billing-permission');

const OPERARIAS_PRUEBA = [
  {
    nombre: 'Carolina Cajera',
    documento: '1000000004',
    telefono: '3000000004',
    correo: 'carolina.cajera@example.invalid',
    cargos: ['Aseo', 'Vigilante'],
    permisos: ['ver_celdas_reservas', 'atender_alertas', 'gestionar_incidentes']
  },
  {
    nombre: 'Valentina Torres',
    documento: '1000000005',
    telefono: '3000000005',
    correo: 'valentina@pinkypark.com',
    cargos: ['Cajera / Recepcionista', 'Operario de Logística'],
    permisos: [
      'ver_celdas_reservas', 'gestionar_vehiculos', 'registrar_ingreso_salida',
      'verificar_identidad', 'gestionar_clientas'
    ]
  }
];
const HASH_OPERADORA_PENDIENTE = '$2a$10$kZqLg.ld3sdVdjhS.0Cqt.EZbdJsQn.jGVp1EWfdzLHEhgr9WaYUS';

async function asegurarOperariasPrueba() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[rol]] = await conn.query("SELECT id FROM roles WHERE nombre = 'operadora'");
    if (!rol) throw new Error('No existe el rol operadora');

    const cuentas = await Promise.all(OPERARIAS_PRUEBA.map(async (operaria) => {
      const [[cuenta]] = await conn.query(
        'SELECT id, contrasena FROM usuarios WHERE documento = ?', [operaria.documento]);
      return { operaria, cuenta };
    }));
    let hashInicial;
    if (cuentas.some(({ cuenta }) => !cuenta || cuenta.contrasena === HASH_OPERADORA_PENDIENTE)) {
      const contrasena = process.env.OPERADORA_TEST_INITIAL_PASSWORD;
      if (!contrasena) throw new Error('Define OPERADORA_TEST_INITIAL_PASSWORD antes de crear las operarias de prueba');
      validarContrasena(contrasena);
      hashInicial = await bcrypt.hash(contrasena, 10);
    }

    for (const { operaria, cuenta } of cuentas) {
      const hashCuenta = !cuenta || cuenta.contrasena === HASH_OPERADORA_PENDIENTE ? hashInicial : null;
      let usuarioId;
      if (cuenta) {
        if (hashCuenta) {
          await conn.query(
            `UPDATE usuarios SET tipo_documento = 'CC', nombre = ?, telefono = ?, correo = ?, contrasena = ?,
               debe_cambiar_contrasena = 1, verificada = 1, fecha_verificacion = NOW(),
               rol_id = ?, estado = 'activo' WHERE id = ?`,
            [operaria.nombre, operaria.telefono, operaria.correo, hashCuenta, rol.id, cuenta.id]);
        } else {
          await conn.query(
            `UPDATE usuarios SET tipo_documento = 'CC', nombre = ?, telefono = ?, correo = ?, verificada = 1,
               fecha_verificacion = NOW(), rol_id = ?, estado = 'activo' WHERE id = ?`,
            [operaria.nombre, operaria.telefono, operaria.correo, rol.id, cuenta.id]);
        }
        usuarioId = cuenta.id;
      } else {
        const [creada] = await conn.query(
          `INSERT INTO usuarios
             (tipo_documento,nombre,documento,telefono,correo,contrasena,verificada,fecha_verificacion,
              rol_id,debe_cambiar_contrasena,estado)
           VALUES ('CC',?,?,?,?,?,1,NOW(),?,1,'activo')`,
          [operaria.nombre, operaria.documento, operaria.telefono, operaria.correo, hashCuenta, rol.id]);
        usuarioId = creada.insertId;
      }

      const [cargos] = await conn.query(
        `SELECT id_cargo, nombre FROM cargos WHERE activo = 1 AND nombre IN (${operaria.cargos.map(() => '?').join(',')})`,
        operaria.cargos);
      if (cargos.length !== operaria.cargos.length) {
        throw new Error(`Falta configurar algún cargo de ${operaria.nombre}`);
      }
      await conn.query('DELETE FROM usuario_cargos WHERE id_usuario = ?', [usuarioId]);
      for (const cargo of cargos) {
        await conn.query('INSERT INTO usuario_cargos (id_usuario, id_cargo) VALUES (?,?)', [usuarioId, cargo.id_cargo]);
      }

      const [permisos] = await conn.query(
        `SELECT id, nombre FROM permisos WHERE nombre IN (${operaria.permisos.map(() => '?').join(',')})`,
        operaria.permisos);
      if (permisos.length !== operaria.permisos.length) {
        throw new Error(`Falta configurar algún permiso de ${operaria.nombre}`);
      }
      await conn.query(
        `INSERT INTO usuario_permisos_config (id_usuario, personalizado) VALUES (?,1)
         ON DUPLICATE KEY UPDATE personalizado = 1`, [usuarioId]);
      await conn.query('DELETE FROM usuario_permisos WHERE id_usuario = ?', [usuarioId]);
      for (const permiso of permisos) {
        await conn.query('INSERT INTO usuario_permisos (id_usuario, id_permiso) VALUES (?,?)', [usuarioId, permiso.id]);
      }
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

migrarCargosCuentas()
  .then(migrarRoles)
  .then(migrarEstadoRoles)
  .then(migrarDescripcionesPermisos)
  .then(retirarPermisoCobrar)
  .then(asegurarOperariasPrueba)
  .then(migrarCeldas)
  .then(() => console.log('Seed de roles, operarias de prueba, cuenta principal, celdas y reservas completado'))
  .catch((e) => {
    console.error('No se pudo completar la migración:', e.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
