const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../src/config/db');
const usuarios = require('../src/controllers/usuarios.controller');

const permisos = ['registrar_ingreso_salida', 'atender_alertas'];
const cuerpoCuenta = {
  tipo_documento: 'CC',
  documento: '1234567890',
  nombre: 'Camila Operaria',
  telefono: '3001234567',
  correo: 'camila@example.invalid',
  contrasena: 'MiClaveSegura123!',
  contrasena_confirmacion: 'MiClaveSegura123!',
  rol: 'operadora',
  cargos: [1, 2],
  permisos
};

function crearConexionFake(cargosDisponibles = [1, 2]) {
  const consultas = [];
  let confirmada = false;
  let rollback = false;
  const conn = {
    beginTransaction: async () => {},
    commit: async () => { confirmada = true; },
    rollback: async () => { rollback = true; },
    release: () => {},
    query: async (sql, valores = []) => {
      consultas.push({ sql, valores });
      if (sql.includes('SELECT id_cargo FROM cargos')) {
        return [cargosDisponibles.map((id_cargo) => ({ id_cargo })), []];
      }
      if (sql.includes('SELECT nombre FROM permisos')) {
        return [valores.map((nombre) => ({ nombre })), []];
      }
      if (sql.includes('SELECT id, nombre FROM permisos')) {
        return [valores.map((nombre, index) => ({ id: index + 1, nombre })), []];
      }
      if (sql.includes('FROM usuarios u JOIN roles r') && sql.includes('FOR UPDATE')) {
        return [[{ id: 8, rol_id: 2, rol: 'operadora' }], []];
      }
      if (sql.includes('FROM roles WHERE')) {
        return [[{ id: 2, nombre: 'operadora', estado: 'activo' }], []];
      }
      if (sql.startsWith('INSERT INTO usuarios')) return [{ insertId: 8 }, []];
      return [{ affectedRows: 1 }, []];
    }
  };
  return {
    conn,
    consultas,
    confirmada: () => confirmada,
    rollback: () => rollback
  };
}

function respuestaFake() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('requires a valid cargo for an operator account', async (t) => {
  const queryOriginal = pool.query;
  const getConnectionOriginal = pool.getConnection;
  t.after(() => {
    pool.query = queryOriginal;
    pool.getConnection = getConnectionOriginal;
  });
  pool.query = async () => [[{ id: 2, nombre: 'operadora', estado: 'activo' }], []];
  pool.getConnection = async () => { throw new Error('No debe abrir una transacción'); };

  await assert.rejects(
    usuarios.crear({
      usuario: { rol: 'administradora' },
      body: { ...cuerpoCuenta, cargos: [] }
    }, respuestaFake()),
    (error) => error.status === 400 && /al menos un cargo/.test(error.message));
});

test('creates an operator with multiple cargos and individual permissions atomically', async (t) => {
  const queryOriginal = pool.query;
  const getConnectionOriginal = pool.getConnection;
  const fake = crearConexionFake();
  t.after(() => {
    pool.query = queryOriginal;
    pool.getConnection = getConnectionOriginal;
  });
  pool.query = async () => [[{ id: 2, nombre: 'operadora', estado: 'activo' }], []];
  pool.getConnection = async () => fake.conn;
  const response = respuestaFake();

  await usuarios.crear({
    usuario: { rol: 'administradora' },
    body: cuerpoCuenta
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(fake.confirmada(), true);
  assert.equal(fake.rollback(), false);
  assert.equal(fake.consultas.filter(({ sql }) => sql.startsWith('INSERT INTO usuario_cargos')).length, 2);
  assert.equal(fake.consultas.filter(({ sql }) => sql.startsWith('INSERT INTO usuario_permisos (')).length, 2);
});

test('operator with clienta-management permission can create a clienta account', async (t) => {
  const queryOriginal = pool.query;
  const getConnectionOriginal = pool.getConnection;
  const fake = crearConexionFake();
  t.after(() => {
    pool.query = queryOriginal;
    pool.getConnection = getConnectionOriginal;
  });
  pool.query = async () => [[{ id: 3, nombre: 'clienta', estado: 'activo' }], []];
  pool.getConnection = async () => fake.conn;
  const response = respuestaFake();
  const datosClienta = { ...cuerpoCuenta, rol: 'clienta' };
  delete datosClienta.cargos;
  delete datosClienta.permisos;

  await usuarios.crear({
    usuario: { rol: 'operadora', permisos: ['gestionar_clientas'] },
    body: datosClienta
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(fake.confirmada(), true);
  assert.equal(fake.consultas.some(({ sql }) => sql.startsWith('INSERT INTO usuarios')), true);
});

test('updates an operator cargos and permissions in one transaction', async (t) => {
  const getConnectionOriginal = pool.getConnection;
  const fake = crearConexionFake();
  t.after(() => { pool.getConnection = getConnectionOriginal; });
  pool.getConnection = async () => fake.conn;
  const response = respuestaFake();

  await usuarios.actualizar({
    usuario: { rol: 'administradora' },
    params: { id: '8' },
    body: { rol: 'operadora', cargos: [1, 2], permisos }
  }, response);

  assert.equal(fake.confirmada(), true);
  assert.equal(fake.rollback(), false);
  assert.equal(fake.consultas.filter(({ sql }) => sql.startsWith('INSERT INTO usuario_cargos')).length, 2);
  assert.equal(fake.consultas.filter(({ sql }) => sql.startsWith('INSERT INTO usuario_permisos (')).length, 2);
  assert.equal(response.body.ok, true);
});

test('operator with clienta-management permission cannot change account roles or permissions', async (t) => {
  const getConnectionOriginal = pool.getConnection;
  t.after(() => { pool.getConnection = getConnectionOriginal; });
  pool.getConnection = async () => { throw new Error('No debe abrir una transacción'); };

  await assert.rejects(
    usuarios.actualizar({
      usuario: { rol: 'operadora', permisos: ['gestionar_clientas'] },
      params: { id: '8' },
      body: { rol: 'operadora', permisos: [] }
    }, respuestaFake()),
    (error) => error.status === 403 && /Solo la administradora/.test(error.message));
});

test('operator with clienta-management permission cannot read staff account details', async (t) => {
  const queryOriginal = pool.query;
  t.after(() => { pool.query = queryOriginal; });
  pool.query = async () => [[{ id: 8, rol_id: 2, rol: 'operadora', nombre: 'Camila' }], []];

  await assert.rejects(
    usuarios.obtener({
      usuario: { rol: 'operadora', permisos: ['gestionar_clientas'] },
      params: { id: '8' }
    }, respuestaFake()),
    (error) => error.status === 404 && /no encontrada/.test(error.message));
});

test('returns cargos and effective individual permissions in account reads', async (t) => {
  const queryOriginal = pool.query;
  t.after(() => { pool.query = queryOriginal; });
  pool.query = async (sql) => {
    if (sql.includes('FROM usuarios u JOIN roles r')) {
      return [[{ id: 8, rol_id: 2, rol: 'operadora', nombre: 'Camila' }], []];
    }
    if (sql.includes('FROM usuario_cargos uc')) {
      return [[{ id_usuario: 8, id_cargo: 1, nombre: 'Vigilante' }], []];
    }
    if (sql.includes('FROM usuario_permisos_config')) return [[{ id_usuario: 8 }], []];
    if (sql.includes('FROM usuario_permisos up')) {
      return [[{ id_usuario: 8, nombre: 'atender_alertas' }], []];
    }
    if (sql.includes('FROM roles_permisos rp')) {
      return [[{ rol_id: 2, nombre: 'registrar_ingreso_salida' }], []];
    }
    throw new Error(`Consulta inesperada: ${sql}`);
  };
  const response = respuestaFake();

  await usuarios.obtener({ usuario: { rol: 'administradora' }, params: { id: '8' } }, response);

  assert.equal(response.body.data.rol, 'operadora');
  assert.deepEqual(response.body.data.cargos, [{ id_cargo: 1, nombre: 'Vigilante' }]);
  assert.deepEqual(response.body.data.permisos, ['atender_alertas']);
  assert.equal(response.body.data.permisos_personalizados, true);
});

test('rejects a profile photo that was not uploaded as a file', async (t) => {
  const queryOriginal = pool.query;
  t.after(() => { pool.query = queryOriginal; });
  pool.query = async () => { throw new Error('No debe consultar la base de datos'); };

  await assert.rejects(
    usuarios.actualizarMisDatos({
      usuario: { id: 4, nombre: 'Camila', documento: '123' },
      body: { foto: 'https://example.invalid/foto.png' }
    }, respuestaFake()),
    (error) => error.status === 400 && /subirse como archivo/.test(error.message));
});

test('accepts an uploaded profile photo path', async (t) => {
  const queryOriginal = pool.query;
  const consultas = [];
  t.after(() => { pool.query = queryOriginal; });
  pool.query = async (sql, valores = []) => { consultas.push({ sql, valores }); return [{ affectedRows: 1 }, []]; };
  const response = respuestaFake();
  const ruta = `/uploads/avatars/${'a'.repeat(32)}.png`;

  await usuarios.actualizarMisDatos({
    usuario: { id: 4, nombre: 'Camila', documento: '123' },
    body: { foto: ruta }
  }, response);

  assert.equal(response.body.ok, true);
  assert.equal(consultas[0].valores[0], ruta);
});
