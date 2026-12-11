const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../src/config/db');
const reportes = require('../src/controllers/reportes.controller');

function respuestaFake() {
  return {
    body: null,
    json(body) { this.body = body; return this; }
  };
}

test('role report returns permissions aggregated by role', async (t) => {
  const queryOriginal = pool.query;
  let consulta = '';
  t.after(() => { pool.query = queryOriginal; });
  pool.query = async (sql) => {
    consulta = sql;
    return [[{ rol: 'operadora', total_permisos: 2, permisos: 'atender_alertas, gestionar_clientas' }], []];
  };
  const response = respuestaFake();

  await reportes.roles({}, response);

  assert.match(consulta, /GROUP_CONCAT/);
  assert.equal(response.body.data[0].rol, 'operadora');
  assert.equal(response.body.total, 1);
});

test('user permission report includes effective role and custom permissions', async (t) => {
  const queryOriginal = pool.query;
  let consulta = '';
  t.after(() => { pool.query = queryOriginal; });
  pool.query = async (sql) => {
    consulta = sql;
    return [[{ usuario: 'Camila', rol: 'operadora', permiso: 'atender_alertas', origen: 'personalizado' }], []];
  };
  const response = respuestaFake();

  await reportes.permisosUsuarios({}, response);

  assert.match(consulta, /usuario_permisos_config/);
  assert.match(consulta, /roles_permisos/);
  assert.equal(response.body.data[0].origen, 'personalizado');
});
