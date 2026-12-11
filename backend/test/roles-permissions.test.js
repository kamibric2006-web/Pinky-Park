const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../src/config/db');
const configuracion = require('../src/controllers/configuracion.controller');

test('rejects permission updates that remove either required administrator permission with HTTP 400', async (t) => {
  const getConnectionOriginal = pool.getConnection;
  const permisosDisponibles = [
    { id: 1, nombre: 'gestionar_clientas' },
    { id: 2, nombre: 'ver_reportes' }
  ];

  for (const obligatorio of ['gestionar_clientas', 'ver_reportes']) {
    await t.test(`cannot remove ${obligatorio}`, async () => {
      let rollbackRealizado = false;
      pool.getConnection = async () => ({
        beginTransaction: async () => {},
        query: async (sql) => {
          if (sql.includes('FROM roles WHERE id')) return [[{ id: 1, nombre: 'administradora' }], []];
          if (sql === 'SELECT id, nombre FROM permisos') return [permisosDisponibles, []];
          throw new Error(`Consulta inesperada: ${sql}`);
        },
        rollback: async () => { rollbackRealizado = true; },
        release: () => {}
      });

      const ids = permisosDisponibles
        .filter((permiso) => permiso.nombre !== obligatorio)
        .map((permiso) => permiso.id);
      await assert.rejects(
        configuracion.asignarPermisos({ body: { permisos: ids }, params: { id: '1' } }, { json: () => {} }),
        (error) => error.status === 400);
      assert.equal(rollbackRealizado, true);
    });
  }

  pool.getConnection = getConnectionOriginal;
});

test('notifies administrators of role permission changes with date, time, and details', async (t) => {
  const getConnectionOriginal = pool.getConnection;
  let notificacion = '';
  t.after(() => { pool.getConnection = getConnectionOriginal; });
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql, valores = []) => {
      if (sql.includes('FROM roles WHERE id')) return [[{ id: 2, nombre: 'operadora' }], []];
      if (sql === 'SELECT id, nombre FROM permisos') return [[
        { id: 1, nombre: 'registrar_ingreso_salida' },
        { id: 2, nombre: 'atender_alertas' },
        { id: 3, nombre: 'gestionar_clientas' }
      ], []];
      if (sql.includes('FROM roles_permisos rp JOIN permisos')) return [[{ nombre: 'atender_alertas' }], []];
      if (sql.includes('DATE_FORMAT(NOW()')) return [[{ fecha: '09/12/2026', hora: '12:00:00' }], []];
      if (sql.includes('INSERT INTO notificaciones')) {
        notificacion = valores[0];
        return [{ affectedRows: 1 }, []];
      }
      return [{ affectedRows: 1 }, []];
    }
  });
  const respuesta = { json(body) { this.body = body; return this; } };

  await configuracion.asignarPermisos({
    body: { permisos: [1, 3] },
    params: { id: '2' }
  }, respuesta);

  assert.match(notificacion, /registrar_ingreso_salida/);
  assert.match(notificacion, /retirados: atender_alertas/);
  assert.match(notificacion, /Fecha: 09\/12\/2026; hora: 12:00:00/);
});

test('notifies administrators when a role is deactivated, with date, time and what changed', async (t) => {
  const queryOriginal = pool.query;
  let notificacion = '';
  t.after(() => { pool.query = queryOriginal; });
  pool.query = async (sql, valores = []) => {
    if (sql.startsWith('SELECT nombre, estado FROM roles')) return [[{ nombre: 'Auditora', estado: 'activo' }], []];
    if (sql.includes('DATE_FORMAT(NOW()')) return [[{ fecha: '09/12/2026', hora: '14:30:00' }], []];
    if (sql.includes('INSERT INTO notificaciones')) { notificacion = valores[0]; return [{ affectedRows: 1 }, []]; }
    return [{ affectedRows: 1 }, []];
  };
  const respuesta = { json(body) { this.body = body; return this; } };

  await configuracion.cambiarEstadoRol({ body: { estado: 'inactivo' }, params: { id: '9' } }, respuesta);

  assert.match(notificacion, /Auditora/);
  assert.match(notificacion, /de activo a inactivo/);
  assert.match(notificacion, /Fecha: 09\/12\/2026; hora: 14:30:00/);
});
