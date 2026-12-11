function noEncontrado(req, res, next) {
  if (req.originalUrl.startsWith('/api')) return res.status(404).json({ ok: false, mensaje: 'Ruta no encontrada' });
  res.status(404).render('error', { titulo: 'Página no encontrada', codigo: 404, mensaje: 'La página que buscas no existe.' });
}

// eslint-disable-next-line no-unused-vars
function manejarErrores(err, req, res, next) {
  let status = err.status || 500;
  let mensaje = err.message || 'Error interno del servidor';

  if (err.code === 'ER_DUP_ENTRY') { status = 409; mensaje = 'Ya existe un registro con esos datos (documento, correo o placa duplicados)'; }
  if (err.code === 'ER_NO_REFERENCED_ROW_2') { status = 400; mensaje = 'Referencia inválida: el registro relacionado no existe'; }
  if (err.code === 'ER_TRUNCATED_WRONG_VALUE' || err.code === 'WARN_DATA_TRUNCATED') { status = 400; mensaje = 'Algún valor enviado no es válido'; }
  if (status === 500) console.error(err);

  if (req.originalUrl.startsWith('/api')) return res.status(status).json({ ok: false, mensaje });
  res.status(status).render('error', { titulo: 'Error', codigo: status, mensaje });
}

module.exports = { noEncontrado, manejarErrores };
