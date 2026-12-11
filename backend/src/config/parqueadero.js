const { pool } = require('./db');

// Datos del parqueadero para las vistas (se guardan 60 s en memoria)
let cache = null; let vence = 0;
const FALLBACK = { nombre: 'Pinky Park', direccion: 'Cra. 18, Calle 17 #11-17, Envigado', telefono: '', apertura: '', cierre: '' };

const hora12 = (t) => {
  if (!t) return '';
  let [h, m] = t.split(':').map(Number);
  const s = h >= 12 ? 'p. m.' : 'a. m.';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${s}`;
};

async function obtenerParqueadero() {
  if (cache && Date.now() < vence) return cache;
  try {
    const [[p]] = await pool.query('SELECT * FROM parqueaderos ORDER BY id LIMIT 1');
    cache = p ? { id: p.id, nombre: p.nombre, direccion: p.direccion, telefono: p.telefono || '',
      apertura: hora12(p.hora_apertura), cierre: hora12(p.hora_cierre),
      mapa: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(p.direccion) } : FALLBACK;
    vence = Date.now() + 60000;
  } catch (_) { cache = cache || FALLBACK; }
  return cache;
}

// Middleware: expone res.locals.parq a todas las vistas
async function cargarParqueadero(req, res, next) {
  res.locals.parq = await obtenerParqueadero();
  next();
}

module.exports = { obtenerParqueadero, cargarParqueadero };
