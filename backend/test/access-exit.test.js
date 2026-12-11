const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../src/config/db');
const accesos = require('../src/controllers/accesos.controller');

function connectionFor(handleQuery) {
  const connection = {
    queries: [],
    commits: 0,
    async query(sql, params) {
      this.queries.push(sql);
      return handleQuery(sql, params);
    },
    async beginTransaction() {},
    async commit() { this.commits += 1; },
    async rollback() {},
    release() {}
  };
  return connection;
}

test('closes an access with its configured tariff without creating a payment record', async () => {
  const entrada = new Date(Date.now() - 10 * 60000);
  const horaEntrada = [
    entrada.getFullYear(),
    String(entrada.getMonth() + 1).padStart(2, '0'),
    String(entrada.getDate()).padStart(2, '0')
  ].join('-') + ` ${String(entrada.getHours()).padStart(2, '0')}:${String(entrada.getMinutes()).padStart(2, '0')}:${String(entrada.getSeconds()).padStart(2, '0')}`;

  const vencimiento = connectionFor(() => [[], []]);
  const salida = connectionFor((sql) => {
    if (sql.includes('SELECT i.id, i.espacio_id')) return [[{ id: 8, espacio_id: 3 }], []];
    if (sql.includes('SELECT i.*, v.tipo')) return [[{ id: 8, espacio_id: 3, tipo: 'auto', hora_entrada: horaEntrada }], []];
    if (sql.includes('SELECT tiempo, precio FROM tarifas')) return [[{ tiempo: 'minuto', precio: 100 }], []];
    if (sql.includes('SELECT id, estado FROM espacios')) return [[{ id: 3, estado: 'ocupado' }], []];
    if (sql.includes('SELECT vehiculo_id FROM ingresos_salidas')) return [[], []];
    if (sql.includes('SELECT id FROM reservas')) return [[], []];
    return [{ affectedRows: 1 }, []];
  });
  const conexiones = [vencimiento, salida];
  const getConnectionOriginal = pool.getConnection;
  pool.getConnection = async () => conexiones.shift();
  const respuesta = {};

  try {
    await accesos.salida(
      { body: { placa: 'ABC123', puerta: 'Principal' } },
      { json: (body) => { respuesta.body = body; } }
    );
  } finally {
    pool.getConnection = getConnectionOriginal;
  }

  assert.equal(salida.commits, 1);
  assert.ok(respuesta.body.minutos > 0);
  assert.equal(respuesta.body.importe_calculado, respuesta.body.minutos * 100);
  assert.equal(respuesta.body.mensaje, 'Salida registrada');
  assert.equal(salida.queries.some((sql) => /facturas|metodo_pago|descuento/i.test(sql)), false);
});
