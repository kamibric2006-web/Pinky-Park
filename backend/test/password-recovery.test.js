const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const rutasApi = require('../src/routes/api');
const auth = require('../src/controllers/auth.controller');
const { pool } = require('../src/config/db');

test('limits password recovery requests to five per IP in fifteen minutes', async (t) => {
  const app = express();
  app.use(express.json());
  app.use('/api', rutasApi);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ ok: false, mensaje: error.message }));
  const servidor = app.listen(0);
  await new Promise((resolve) => servidor.once('listening', resolve));
  t.after(() => new Promise((resolve, reject) => {
    servidor.close((error) => error ? reject(error) : resolve());
  }));

  const url = `http://127.0.0.1:${servidor.address().port}/api/auth/solicitar-recuperacion`;
  for (let intento = 0; intento < 5; intento++) {
    const respuesta = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(respuesta.status, 400);
  }

  const bloqueada = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(bloqueada.status, 429);
  assert.ok(Number(bloqueada.headers.get('retry-after')) > 0);
});

test('never returns a development token outside development', async () => {
  const entornoAnterior = process.env.NODE_ENV;
  const smtpHostAnterior = process.env.SMTP_HOST;
  const smtpFromAnterior = process.env.SMTP_FROM;
  const consultaAnterior = pool.query;
  const errorAnterior = console.error;
  process.env.NODE_ENV = 'production';
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_FROM;
  pool.query = async () => [[{ id: 1, correo: 'clienta@example.invalid' }], []];
  console.error = () => {};
  try {
    let respuesta;
    await auth.solicitarRecuperacion(
      { body: { correo: 'clienta@example.invalid' } },
      { json: (body) => { respuesta = body; } }
    );
    assert.equal(respuesta.mensaje, 'Si existe una cuenta asociada a ese correo, recibirás instrucciones para recuperar el acceso.');
    assert.equal(Object.hasOwn(respuesta, 'token_desarrollo'), false);
  } finally {
    pool.query = consultaAnterior;
    console.error = errorAnterior;
    if (entornoAnterior === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = entornoAnterior;
    if (smtpHostAnterior === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = smtpHostAnterior;
    if (smtpFromAnterior === undefined) delete process.env.SMTP_FROM;
    else process.env.SMTP_FROM = smtpFromAnterior;
  }
});
