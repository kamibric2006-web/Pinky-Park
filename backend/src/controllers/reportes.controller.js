const { pool } = require('../config/db');

// Cada reporte recibe (desde, hasta) como parámetros opcionales
const q = (sql) => async (req, res) => {
  const [rows] = await pool.query(sql, [req.query.desde || '1970-01-01', (req.query.hasta || '2999-12-31') + ' 23:59:59']);
  res.json({ ok: true, total: rows.length, data: rows });
};

exports.clientas = async (req, res) => {
  const [rows] = await pool.query(
    `SELECT u.id, u.tipo_documento, u.documento, u.nombre, u.telefono, u.correo, u.estado, u.verificada, r.nombre AS rol
     FROM usuarios u JOIN roles r ON r.id = u.rol_id ORDER BY u.nombre`);
  res.json({ ok: true, total: rows.length, data: rows });
};
exports.roles = async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT r.id, r.nombre AS rol, COUNT(DISTINCT rp.permiso_id) AS total_permisos,
            COALESCE(GROUP_CONCAT(DISTINCT p.nombre ORDER BY p.nombre SEPARATOR ', '), 'Sin permisos') AS permisos
     FROM roles r
     LEFT JOIN roles_permisos rp ON rp.rol_id = r.id
     LEFT JOIN permisos p ON p.id = rp.permiso_id
     GROUP BY r.id, r.nombre ORDER BY r.nombre`);
  res.json({ ok: true, total: rows.length, data: rows });
};
exports.permisosUsuarios = async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT u.id AS usuario_id, u.nombre AS usuario, r.nombre AS rol,
            p.nombre AS permiso, p.descripcion,
            CASE WHEN COALESCE(upc.personalizado, 0) = 1 THEN 'personalizado' ELSE 'rol' END AS origen
     FROM usuarios u
     JOIN roles r ON r.id = u.rol_id
     LEFT JOIN usuario_permisos_config upc ON upc.id_usuario = u.id
     LEFT JOIN usuario_permisos up
       ON up.id_usuario = u.id AND COALESCE(upc.personalizado, 0) = 1
     LEFT JOIN roles_permisos rp
       ON rp.rol_id = r.id AND COALESCE(upc.personalizado, 0) = 0
     JOIN permisos p ON p.id = COALESCE(up.id_permiso, rp.permiso_id)
     ORDER BY r.nombre, u.nombre, p.nombre`);
  res.json({ ok: true, total: rows.length, data: rows });
};
exports.vehiculos = async (req, res) => {
  const [rows] = await pool.query(
    `SELECT v.id, v.placa, v.tipo, v.color, v.marca, v.modelo, u.nombre AS propietaria
     FROM vehiculos v JOIN usuarios u ON u.id = v.usuario_id ORDER BY v.placa`);
  res.json({ ok: true, total: rows.length, data: rows });
};
exports.entradas = q(`SELECT i.id, v.placa, i.puerta_entrada AS puerta, i.hora_entrada AS fecha_hora
  FROM ingresos_salidas i JOIN vehiculos v ON v.id = i.vehiculo_id WHERE i.hora_entrada BETWEEN ? AND ? ORDER BY i.hora_entrada DESC`);
exports.salidas = q(`SELECT i.id, v.placa, i.puerta_salida AS puerta, i.hora_salida AS fecha_hora
  FROM ingresos_salidas i JOIN vehiculos v ON v.id = i.vehiculo_id WHERE i.hora_salida BETWEEN ? AND ? ORDER BY i.hora_salida DESC`);
exports.incidencias = q(`SELECT i.id AS codigo, i.tipo, i.severidad, i.estado, i.descripcion, i.fecha, v.placa
  FROM incidentes i LEFT JOIN vehiculos v ON v.id = i.vehiculo_id WHERE i.fecha BETWEEN ? AND ? ORDER BY i.fecha DESC`);
exports.celdasOcupadasPorDia = q(`SELECT DATE(hora_entrada) AS dia, COUNT(DISTINCT espacio_id) AS celdas_ocupadas
  FROM ingresos_salidas WHERE hora_entrada BETWEEN ? AND ? GROUP BY DATE(hora_entrada) ORDER BY dia DESC`);
exports.celdasMasUsadas = q(`SELECT e.codigo, e.zona, COUNT(*) AS usos FROM ingresos_salidas i JOIN espacios e ON e.id = i.espacio_id
  WHERE i.hora_entrada BETWEEN ? AND ? GROUP BY e.id ORDER BY usos DESC LIMIT 10`);
exports.vehiculosFrecuentes = q(`SELECT v.placa, v.tipo, COUNT(*) AS visitas FROM ingresos_salidas i JOIN vehiculos v ON v.id = i.vehiculo_id
  WHERE i.hora_entrada BETWEEN ? AND ? GROUP BY v.id ORDER BY visitas DESC LIMIT 10`);
exports.horasPico = q(`SELECT DAYNAME(hora_entrada) AS dia, HOUR(hora_entrada) AS hora, COUNT(*) AS ingresos
  FROM ingresos_salidas WHERE hora_entrada BETWEEN ? AND ? GROUP BY DAYNAME(hora_entrada), HOUR(hora_entrada) ORDER BY ingresos DESC LIMIT 10`);
exports.alertas = q(`SELECT tipo, SUM(atendida = 1) AS atendidas, SUM(atendida = 0) AS pendientes, COUNT(*) AS total
  FROM alertas_seguridad WHERE fecha BETWEEN ? AND ? GROUP BY tipo`);

exports.disponibilidad = async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM v_disponibilidad');
  res.json({ ok: true, data: rows });
};

// Vehículos que no podrán ingresar hoy por pico y placa
exports.restringidosHoy = async (req, res) => {
  const [[r]] = await pool.query('SELECT digitos FROM restricciones WHERE dia_semana = ?', [new Date().getDay()]);
  if (!r) return res.json({ ok: true, total: 0, data: [] });
  const lista = r.digitos.split(',');
  const [rows] = await pool.query('SELECT id, placa, tipo FROM vehiculos');
  const data = rows.filter((v) => { const m = v.placa.match(/\d(?=\D*$)/); return m && lista.includes(m[0]); });
  res.json({ ok: true, total: data.length, digitos_restringidos: lista, data });
};
