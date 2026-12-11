// Envuelve controladores async para delegar errores al middleware central
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Verifica que existan los campos obligatorios en el body
function requerir(body, campos) {
  const faltan = campos.filter((c) => body[c] === undefined || body[c] === null || String(body[c]).trim() === '');
  if (faltan.length) throw new HttpError(400, `Campos obligatorios faltantes: ${faltan.join(', ')}`);
}

function validarContrasena(contrasena) {
  if (typeof contrasena !== 'string') {
    throw new HttpError(400, 'La contraseña debe ser texto');
  }
  const clave = contrasena;
  if (!clave) throw new HttpError(400, 'La contraseña no puede estar vacía');
  if (Array.from(clave).length < 12) throw new HttpError(400, 'La contraseña debe tener al menos 12 caracteres');
  if (Buffer.byteLength(clave, 'utf8') > 72) throw new HttpError(400, 'La contraseña no puede superar los 72 bytes');
  if (!/\p{Lu}/u.test(clave)) throw new HttpError(400, 'La contraseña debe incluir al menos una letra mayúscula');
  if (!/\p{Ll}/u.test(clave)) throw new HttpError(400, 'La contraseña debe incluir al menos una letra minúscula');
  if (!/\p{Nd}/u.test(clave)) throw new HttpError(400, 'La contraseña debe incluir al menos un número');
  if (!/[^\p{L}\p{N}\s]/u.test(clave)) throw new HttpError(400, 'La contraseña debe incluir al menos un carácter especial');
}

// Arma "campo = ?" solo con los valores enviados (para PUT parciales)
function armarSet(campos) {
  const sets = []; const valores = [];
  Object.entries(campos).forEach(([k, v]) => { if (v !== undefined) { sets.push(`${k} = ?`); valores.push(v); } });
  if (!sets.length) throw new HttpError(400, 'No hay datos para actualizar');
  return { sets: sets.join(', '), valores };
}

const normalizarPlaca = (p) => String(p || '').toUpperCase().replace(/[\s-]/g, '');

// Último dígito numérico de la placa (sirve para autos ABC123 y motos ABC12D)
function ultimoDigito(placa) {
  const m = normalizarPlaca(placa).match(/\d(?=\D*$)/);
  return m ? m[0] : null;
}

const ahora = () => new Date();
function aSql(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// ¿La sesión tiene el permiso? (los permisos viajan en el token)
const tienePermiso = (req, permiso) => !!req.usuario && (req.usuario.permisos || []).includes(permiso);

function estadiaCompletaNocturna(fechaEntrada, fechaSalida) {
  if (!fechaEntrada || !fechaSalida) return false;
  const convertirFecha = (fecha) => fecha instanceof Date
    ? fecha
    : new Date(typeof fecha === 'string' ? fecha.replace(' ', 'T') : fecha);
  const entrada = convertirFecha(fechaEntrada);
  const salida = convertirFecha(fechaSalida);
  if (Number.isNaN(entrada.getTime()) || Number.isNaN(salida.getTime()) || salida <= entrada) return false;

  const minutoEntrada = entrada.getHours() * 60 + entrada.getMinutes();
  const minutoSalida = salida.getHours() * 60 + salida.getMinutes();
  const dentroDelInicioNocturno = minutoEntrada >= 19 * 60 || minutoEntrada < 6 * 60;
  const limiteMinutos = minutoEntrada >= 19 * 60
    ? 24 * 60 + 6 * 60 - minutoEntrada
    : 6 * 60 - minutoEntrada;
  const duracionMinutos = (salida - entrada) / 60000;
  return dentroDelInicioNocturno && minutoSalida <= 6 * 60 && duracionMinutos <= limiteMinutos;
}

// Si existe tarifa por minuto tiene prioridad; de lo contrario se conserva el cálculo por hora/fracción/día.
function calcularTarifa(minutos, t, fechaEntrada, fechaSalida) {
  const hora = Number(t.hora);
  const porTiempo = (m) => {
    if (m <= 0) return 0;
    if (t.minuto !== undefined && t.minuto !== null) return m * Number(t.minuto);
    if (m <= 30 && t.fraccion_30min) return Number(t.fraccion_30min);
    return Math.ceil(m / 60) * hora;
  };
  let subtotal;
  if (t.minuto !== undefined && t.minuto !== null) {
    subtotal = porTiempo(minutos);
  } else if (!t.dia) {
    subtotal = porTiempo(minutos);
  } else {
    const dias = Math.floor(minutos / 1440);
    const resto = minutos % 1440;
    subtotal = dias * Number(t.dia) + Math.min(porTiempo(resto), Number(t.dia));
  }
  if (t.noche !== undefined && t.noche !== null &&
      estadiaCompletaNocturna(fechaEntrada, fechaSalida)) {
    subtotal = Math.min(subtotal, Number(t.noche));
  }
  return subtotal;
}

module.exports = { asyncHandler, HttpError, requerir, validarContrasena, armarSet, normalizarPlaca, ultimoDigito, ahora, aSql, tienePermiso, calcularTarifa };
