const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../src/config/db');
const seguridad = require('../src/controllers/seguridad.controller');

function respuestaFake() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('requires a valid location for a panic alert', async (t) => {
  const queryOriginal = pool.query;
  t.after(() => { pool.query = queryOriginal; });

  await assert.rejects(
    seguridad.crearAlerta({
      usuario: { id: 4, nombre: 'Camila' },
      body: { tipo: 'panico', latitud: 91, longitud: -75 }
    }, respuestaFake()),
    (error) => error.status === 400 && /ubicación válida/.test(error.message));
});

test('includes the client location in the security notification', async (t) => {
  const queryOriginal = pool.query;
  let mensajeNotificacion = '';
  t.after(() => { pool.query = queryOriginal; });
  pool.query = async (sql, valores) => {
    if (sql.startsWith('INSERT INTO alertas_seguridad')) return [{ insertId: 7 }, []];
    if (sql.includes('INSERT INTO notificaciones')) {
      mensajeNotificacion = valores[0];
      return [{ affectedRows: 1 }, []];
    }
    throw new Error(`Consulta inesperada: ${sql}`);
  };
  const response = respuestaFake();

  await seguridad.crearAlerta({
    usuario: { id: 4, nombre: 'Camila' },
    body: { tipo: 'panico', latitud: 6.2518, longitud: -75.5636 }
  }, response);

  assert.equal(response.statusCode, 201);
  assert.match(mensajeNotificacion, /https:\/\/maps\.google\.com\/\?q=6\.251800,-75\.563600/);
});
