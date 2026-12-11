const { pool } = require('../config/db');
const { obtenerParqueadero } = require('../config/parqueadero');

// GET /api/publico/info  -> datos abiertos para la página de inicio
exports.info = async (req, res) => {
  const parqueadero = await obtenerParqueadero();
  const [disp] = await pool.query('SELECT tipo, disponibles, ocupados, reservados, total FROM v_disponibilidad');
  const [tarifas] = await pool.query('SELECT tipo_vehiculo, tiempo, precio FROM tarifas ORDER BY tipo_vehiculo, precio');
  const disponibilidad = disp.map((d) => ({ tipo: d.tipo, disponibles: Number(d.disponibles), ocupados: Number(d.ocupados), reservados: Number(d.reservados), total: Number(d.total) }));
  res.json({ ok: true, parqueadero, disponibilidad, tarifas });
};

// POST /api/publico/contacto  (el mensaje se registra en consola; aquí se puede integrar un correo)
exports.contacto = async (req, res) => {
  const { nombre, correo, mensaje } = req.body;
  if (!nombre || !correo || !mensaje) return res.status(400).json({ ok: false, mensaje: 'Nombre, correo y mensaje son obligatorios' });
  console.log(`📩 Contacto de ${nombre} <${correo}>: ${mensaje}`);
  res.status(201).json({ ok: true, mensaje: 'Gracias por escribirnos. Te responderemos muy pronto.' });
};
