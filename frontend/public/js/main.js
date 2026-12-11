// ---------- Utilidades globales ----------
async function api(url, metodo = 'GET', cuerpo) {
  const opts = { method: metodo, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' };
  if (cuerpo) opts.body = JSON.stringify(cuerpo);
  const r = await fetch(url, opts);
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json.mensaje || 'Error en la solicitud');
  return json;
}
window.api = api;

const moneda = (n) => Number(n).toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });

function errorContrasena(clave) {
  if (!clave) return 'La contraseña no puede estar vacía.';
  if (Array.from(clave).length < 12) return 'La contraseña debe tener al menos 12 caracteres.';
  if (new TextEncoder().encode(clave).length > 72) return 'La contraseña no puede superar los 72 bytes.';
  if (!/\p{Lu}/u.test(clave)) return 'Incluye al menos una letra mayúscula.';
  if (!/\p{Ll}/u.test(clave)) return 'Incluye al menos una letra minúscula.';
  if (!/\p{Nd}/u.test(clave)) return 'Incluye al menos un número.';
  if (!/[^\p{L}\p{N}\s]/u.test(clave)) return 'Incluye al menos un carácter especial.';
  return '';
}

// ---------- Menú móvil ----------
const btnMenu = document.getElementById('menuBtn');
if (btnMenu) btnMenu.addEventListener('click', () => {
  const abierto = document.getElementById('menu').classList.toggle('abierto');
  btnMenu.setAttribute('aria-expanded', abierto);
});

// ---------- Cerrar sesión ----------
const btnSalir = document.getElementById('btnSalir');
if (btnSalir) btnSalir.addEventListener('click', async () => {
  await api('/api/auth/logout', 'POST').catch(() => {});
  location.href = '/';
});

// ---------- Botón de pánico visible en las páginas del sitio (clientas con sesión) ----------
// En el panel lo gestiona panel.js; aquí solo responde el botón flotante [data-panico-sitio].
document.addEventListener('click', async (e) => {
  const boton = e.target.closest('[data-panico-sitio]');
  if (!boton) return;
  if (!confirm('¿Enviar una alerta de ayuda con tu ubicación al personal de seguridad?')) return;
  const mensaje = boton.parentElement.querySelector('.msg');
  const mostrar = (texto, clase = '') => { mensaje.textContent = texto; mensaje.className = `msg ${clase}`.trim(); };
  boton.disabled = true;
  mostrar('Obteniendo tu ubicación…');
  try {
    if (!navigator.geolocation) throw new Error('Este dispositivo no permite compartir la ubicación.');
    const ubicacion = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitud: coords.latitude, longitud: coords.longitude }),
      (error) => reject(new Error(error.code === error.PERMISSION_DENIED
        ? 'Debes permitir el acceso a la ubicación para enviar la alerta.'
        : 'No fue posible obtener tu ubicación. Inténtalo de nuevo.')),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }));
    const r = await api('/api/alertas', 'POST', { tipo: 'panico', ...ubicacion });
    mostrar(r.mensaje, 'msg--ok');
  } catch (error) {
    mostrar(error.message, 'msg--error');
  } finally {
    boton.disabled = false;
  }
});

// ---------- Formularios genéricos: <form data-api="/api/..." data-method="POST"> ----------
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-api]');
  if (!f) return;
  e.preventDefault();
  const msg = f.querySelector('.msg');
  const contrasena = f.querySelector('[data-password-policy]');
  const confirmacion = f.querySelector('[data-password-confirmation]');
  const passwordOpcional = contrasena && contrasena.hasAttribute('data-password-optional');
  const cambiaContrasena = contrasena && (!passwordOpcional || contrasena.value !== '' || (confirmacion && confirmacion.value !== ''));
  if (cambiaContrasena) {
    if (!contrasena.value) {
      if (msg) { msg.textContent = 'Ingresa una contraseña nueva para poder confirmarla.'; msg.className = 'msg msg--error'; }
      contrasena.focus();
      return;
    }
    const error = errorContrasena(contrasena.value);
    if (error) {
      if (msg) { msg.textContent = error; msg.className = 'msg msg--error'; }
      contrasena.focus();
      return;
    }
    if (confirmacion && contrasena.value !== confirmacion.value) {
      if (msg) { msg.textContent = 'La confirmación no coincide con la contraseña.'; msg.className = 'msg msg--error'; }
      confirmacion.focus();
      return;
    }
  }
  const datos = {};
  const camposClave = new Set(['contrasena', 'contrasena_actual', 'contrasena_nueva', 'contrasena_confirmacion']);
  new FormData(f).forEach((v, k) => {
    const valor = String(v);
    if (passwordOpcional && valor === '' && (k === 'contrasena' || k === 'contrasena_confirmacion')) return;
    if (camposClave.has(k)) datos[k] = valor;
    else if (valor.trim() !== '') datos[k] = valor.trim();
  });
  if (datos.placa) datos.placa = datos.placa.toUpperCase();
  const btn = f.querySelector('button[type=submit]');
  if (btn) btn.disabled = true;
  try {
    const archivoFoto = f.querySelector('[data-foto-upload]')?.files?.[0];
    if (archivoFoto) {
      if (archivoFoto.size > 2 * 1024 * 1024) throw new Error('La foto no puede superar los 2 MB.');
      const respuestaFoto = await fetch('/api/usuarios/foto', {
        method: 'POST',
        headers: { 'Content-Type': archivoFoto.type },
        credentials: 'same-origin',
        body: archivoFoto
      });
      const fotoSubida = await respuestaFoto.json().catch(() => ({}));
      if (!respuestaFoto.ok) throw new Error(fotoSubida.mensaje || 'No fue posible subir la foto.');
      datos.foto = fotoSubida.foto;
    }
    const r = await api(f.dataset.api, f.dataset.method || 'POST', datos);
    let texto = r.mensaje || 'Listo';
    if (r.importe_calculado !== undefined) {
      texto += ` · Permanencia ${r.minutos} min · Importe calculado ${moneda(r.importe_calculado)}`;
    }
    if (r.celda) texto += ` · Celda ${r.celda}`;
    if (msg) { msg.textContent = texto; msg.className = 'msg msg--ok'; }
    const destino = r.usuario && r.usuario.debe_cambiar_contrasena
      ? '/cambiar-contrasena'
      : r.usuario && r.usuario.rol === 'clienta' ? '/' : f.dataset.redirect;
    if (destino) return setTimeout(() => (location.href = destino), 700);
    if (f.dataset.method !== 'PUT') f.reset();
    if (f.dataset.reload) document.dispatchEvent(new CustomEvent('recargar', { detail: f.dataset.reload }));
    document.dispatchEvent(new CustomEvent('recargar', { detail: 'celdas' }));
  } catch (err) {
    if (msg) { msg.textContent = err.message; msg.className = 'msg msg--error'; }
  } finally { if (btn) btn.disabled = false; }
});

// ---------- Recuperación de contraseña ----------
const formularioSolicitudRecuperacion = document.getElementById('formSolicitarRecuperacion');
if (formularioSolicitudRecuperacion) {
  const pasoCorreo = document.getElementById('pasoCorreo');
  const pasoNuevaClave = document.getElementById('pasoNuevaClave');
  const indicadorPasoCorreo = document.getElementById('indicadorPasoCorreo');
  const indicadorPasoClave = document.getElementById('indicadorPasoClave');
  const formularioNuevaClave = document.getElementById('formRestablecerContrasena');
  const campoToken = document.getElementById('tokenRecuperacion');
  const tokenDesarrollo = document.getElementById('tokenDesarrollo');
  const tokenDesarrolloValor = document.getElementById('tokenDesarrolloValor');
  const mensajeSolicitud = document.getElementById('mensajeSolicitud');
  const mensajeRestablecer = document.getElementById('mensajeRestablecer');
  const continuarDesarrollo = document.getElementById('continuarDesarrollo');
  const volverPasoCorreo = document.getElementById('volverPasoCorreo');

  function mostrarPasoRecuperacion(numero) {
    const esPasoCorreo = numero === 1;
    pasoCorreo.hidden = !esPasoCorreo;
    pasoNuevaClave.hidden = esPasoCorreo;
    if (esPasoCorreo) indicadorPasoCorreo.setAttribute('aria-current', 'step');
    else indicadorPasoCorreo.removeAttribute('aria-current');
    if (esPasoCorreo) indicadorPasoClave.removeAttribute('aria-current');
    else indicadorPasoClave.setAttribute('aria-current', 'step');
    if (!esPasoCorreo) document.getElementById('contrasenaNueva').focus();
  }

  formularioSolicitudRecuperacion.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const boton = formularioSolicitudRecuperacion.querySelector('button[type="submit"]');
    const correo = formularioSolicitudRecuperacion.elements.correo.value.trim();
    mensajeSolicitud.textContent = '';
    mensajeSolicitud.className = 'msg';
    tokenDesarrollo.hidden = true;
    tokenDesarrolloValor.textContent = '';
    campoToken.value = '';
    boton.disabled = true;
    try {
      const respuesta = await api('/api/auth/solicitar-recuperacion', 'POST', { correo });
      mensajeSolicitud.textContent = respuesta.mensaje || 'Si existe una cuenta asociada, recibirás instrucciones para recuperar el acceso.';
      mensajeSolicitud.className = 'msg msg--ok';
      if (typeof respuesta.token_desarrollo === 'string') {
        campoToken.value = respuesta.token_desarrollo;
        tokenDesarrolloValor.textContent = respuesta.token_desarrollo;
        tokenDesarrollo.hidden = false;
      }
    } catch (error) {
      mensajeSolicitud.textContent = error.message;
      mensajeSolicitud.className = 'msg msg--error';
    } finally {
      boton.disabled = false;
    }
  });

  continuarDesarrollo.addEventListener('click', () => mostrarPasoRecuperacion(2));
  volverPasoCorreo.addEventListener('click', () => {
    formularioNuevaClave.reset();
    formularioNuevaClave.hidden = false;
    campoToken.value = '';
    mensajeRestablecer.textContent = '';
    mensajeRestablecer.className = 'msg';
    mostrarPasoRecuperacion(1);
  });

  formularioNuevaClave.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const nueva = formularioNuevaClave.elements.contrasena_nueva;
    const confirmacion = formularioNuevaClave.elements.contrasena_confirmacion;
    const errorPolitica = errorContrasena(nueva.value);
    mensajeRestablecer.textContent = '';
    mensajeRestablecer.className = 'msg';
    if (errorPolitica) {
      mensajeRestablecer.textContent = errorPolitica;
      mensajeRestablecer.className = 'msg msg--error';
      nueva.focus();
      return;
    }
    if (nueva.value !== confirmacion.value) {
      mensajeRestablecer.textContent = 'La confirmación no coincide con la nueva contraseña.';
      mensajeRestablecer.className = 'msg msg--error';
      confirmacion.focus();
      return;
    }

    const boton = formularioNuevaClave.querySelector('button[type="submit"]');
    boton.disabled = true;
    try {
      const respuesta = await api('/api/auth/restablecer-contrasena', 'POST', {
        token: campoToken.value,
        contrasena_nueva: nueva.value,
        contrasena_confirmacion: confirmacion.value
      });
      mensajeRestablecer.textContent = respuesta.mensaje || 'Contraseña actualizada. Ya puedes iniciar sesión.';
      mensajeRestablecer.className = 'msg msg--ok';
      formularioNuevaClave.hidden = true;
    } catch (error) {
      mensajeRestablecer.textContent = error.message;
      mensajeRestablecer.className = 'msg msg--error';
    } finally {
      boton.disabled = false;
    }
  });

  const tokenInicial = new URLSearchParams(location.hash.slice(1)).get('token') ||
    new URLSearchParams(location.search).get('token');
  if (tokenInicial) {
    campoToken.value = tokenInicial;
    history.replaceState(null, document.title, location.pathname);
    mostrarPasoRecuperacion(2);
  }
}

// ---------- Inicio: disponibilidad y tarifas ----------
if (document.getElementById('statAuto')) {
  api('/api/publico/info').then((r) => {
    const libres = (t) => (r.disponibilidad.find((d) => d.tipo === t) || { disponibles: 0 }).disponibles;
    document.getElementById('statAuto').textContent = libres('auto');
    document.getElementById('statMoto').textContent = libres('moto');
  }).catch(() => {
    const mensaje = document.getElementById('disponibilidadMensaje');
    mensaje.textContent = 'No fue posible cargar la disponibilidad en este momento.';
    mensaje.hidden = false;
  });
}

// ---------- Tarifas públicas por tipo de vehículo ----------
const tarifasPublicas = document.querySelector('[data-tarifas-publicas]');
if (tarifasPublicas) {
  const pestanasTarifa = [...tarifasPublicas.querySelectorAll('[data-tipo-tarifa]')];
  const panelTarifa = document.getElementById('tarifaPanel');
  const estadoTarifas = document.getElementById('estadoTarifas');
  const tablaTarifas = document.getElementById('tablaTarifas');
  const listasTarifasResumen = {
    auto: document.getElementById('tarifaListaAuto'),
    moto: document.getElementById('tarifaListaMoto')
  };
  const nombreTipoTarifa = { auto: 'Auto', moto: 'Moto', bicicleta: 'Bicicleta' };
  const nombreTiempoTarifa = {
    minuto: 'Por minuto',
    fraccion_30min: 'Fracción de 30 minutos',
    hora: 'Por hora',
    noche: 'Tarifa nocturna',
    dia: 'Día completo',
    plana: 'Tarifa plana'
  };
  const nombreTiempoTarifaResumen = {
    minuto: 'Por minuto',
    fraccion_30min: 'Hasta 30 min',
    hora: 'Por hora',
    noche: 'Noche',
    dia: 'Día completo',
    plana: 'Tarifa plana'
  };
  const ordenTiempoTarifa = ['minuto', 'fraccion_30min', 'hora', 'noche', 'dia', 'plana'];
  const formatoMonedaTarifa = new Intl.NumberFormat('es-CO', {
    style: 'currency', currency: 'COP', maximumFractionDigits: 0
  });
  const escaparTarifa = (valor) => String(valor ?? '').replace(/[&<>"']/g, (caracter) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[caracter]));
  let tarifasRecibidas = [];
  let tarifasCargadas = false;

  function dibujarListaTarifasResumen(tipo) {
    const lista = listasTarifasResumen[tipo];
    if (!lista) return;
    const tarifasTipo = tarifasRecibidas
      .filter((tarifa) => tarifa.tipo_vehiculo === tipo)
      .sort((a, b) => ordenTiempoTarifa.indexOf(a.tiempo) - ordenTiempoTarifa.indexOf(b.tiempo));
    if (!tarifasTipo.length) {
      lista.innerHTML = `<li class="trf-fila"><span>No hay tarifas publicadas.</span></li>`;
    } else {
      lista.innerHTML = tarifasTipo.map((tarifa) => {
        const modalidad = nombreTiempoTarifaResumen[tarifa.tiempo] || String(tarifa.tiempo).replace(/_/g, ' ');
        return `<li class="trf-fila"><span>${escaparTarifa(modalidad)}</span>
          <strong>${formatoMonedaTarifa.format(Number(tarifa.precio))}</strong></li>`;
      }).join('');
    }
    lista.setAttribute('aria-busy', 'false');
  }

  function dibujarTablaTarifas(tipo) {
    if (!tarifasCargadas) return;
    const tarifasTipo = tarifasRecibidas
      .filter((tarifa) => tarifa.tipo_vehiculo === tipo)
      .sort((a, b) => ordenTiempoTarifa.indexOf(a.tiempo) - ordenTiempoTarifa.indexOf(b.tiempo));
    if (!tarifasTipo.length) {
      tablaTarifas.innerHTML = `<p class="pub-tarifas__vacio">No hay tarifas publicadas para ${escaparTarifa(nombreTipoTarifa[tipo])}.</p>`;
      return;
    }
    const filas = tarifasTipo.map((tarifa) => {
      const modalidad = nombreTiempoTarifa[tarifa.tiempo] || String(tarifa.tiempo).replace(/_/g, ' ');
      return `<tr><th scope="row">${escaparTarifa(modalidad)}</th>
        <td>${formatoMonedaTarifa.format(Number(tarifa.precio))}</td></tr>`;
    }).join('');
    tablaTarifas.innerHTML = `<table class="pub-tarifas__tabla">
      <caption class="sr-only">Tarifas vigentes para ${escaparTarifa(nombreTipoTarifa[tipo])}</caption>
      <thead><tr><th scope="col">Modalidad</th><th scope="col">Tarifa</th></tr></thead>
      <tbody>${filas}</tbody>
    </table>`;
  }

  function seleccionarPestanaTarifa(pestana, moverFoco = false) {
    pestanasTarifa.forEach((opcion) => {
      const seleccionada = opcion === pestana;
      opcion.setAttribute('aria-selected', String(seleccionada));
      opcion.tabIndex = seleccionada ? 0 : -1;
    });
    panelTarifa.setAttribute('aria-labelledby', pestana.id);
    dibujarTablaTarifas(pestana.dataset.tipoTarifa);
    if (moverFoco) pestana.focus();
  }

  pestanasTarifa.forEach((pestana, indice) => {
    pestana.addEventListener('click', () => seleccionarPestanaTarifa(pestana));
    pestana.addEventListener('keydown', (evento) => {
      let siguiente = indice;
      if (evento.key === 'ArrowRight') siguiente = (indice + 1) % pestanasTarifa.length;
      else if (evento.key === 'ArrowLeft') siguiente = (indice - 1 + pestanasTarifa.length) % pestanasTarifa.length;
      else if (evento.key === 'Home') siguiente = 0;
      else if (evento.key === 'End') siguiente = pestanasTarifa.length - 1;
      else return;
      evento.preventDefault();
      seleccionarPestanaTarifa(pestanasTarifa[siguiente], true);
    });
  });

  api('/api/tarifas').then((respuesta) => {
    if (!Array.isArray(respuesta.data)) throw new Error('La respuesta de tarifas no tiene el formato esperado.');
    const tiposValidos = Object.keys(nombreTipoTarifa);
    const tiemposValidos = Object.keys(nombreTiempoTarifa);
    if (respuesta.data.some((tarifa) => !tarifa ||
        !tiposValidos.includes(tarifa.tipo_vehiculo) ||
        !tiemposValidos.includes(tarifa.tiempo) ||
        !Number.isFinite(Number(tarifa.precio)) || Number(tarifa.precio) < 0)) {
      throw new Error('El servicio devolvió tarifas no válidas.');
    }
    tarifasRecibidas = respuesta.data;
    tarifasCargadas = true;
    estadoTarifas.textContent = '';
    Object.keys(listasTarifasResumen).forEach(dibujarListaTarifasResumen);
    const activa = pestanasTarifa.find((pestana) => pestana.getAttribute('aria-selected') === 'true') || pestanasTarifa[0];
    dibujarTablaTarifas(activa.dataset.tipoTarifa);
  }).catch((error) => {
    estadoTarifas.textContent = `No fue posible cargar las tarifas: ${error.message}`;
    estadoTarifas.className = 'pub-tarifas__estado msg msg--error';
    Object.values(listasTarifasResumen).forEach((lista) => {
      if (!lista) return;
      lista.innerHTML = '<li class="trf-fila"><span>No fue posible cargar las tarifas.</span></li>';
      lista.setAttribute('aria-busy', 'false');
    });
  });
}

document.querySelectorAll('.pub-faq__item').forEach((pregunta) => {
  const resumen = pregunta.querySelector('summary');
  pregunta.addEventListener('toggle', () => {
    resumen.setAttribute('aria-expanded', String(pregunta.open));
  });
});

// ---------- Entrada escalonada de tarifas al entrar en pantalla ----------
const animacionesTarifas = [...document.querySelectorAll('.trf-anim')];
if (animacionesTarifas.length) {
  const reducirMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducirMovimiento || !('IntersectionObserver' in window)) {
    animacionesTarifas.forEach((elemento) => elemento.classList.add('trf-visible'));
  } else {
    const observadorTarifas = new IntersectionObserver((entradas, observador) => {
      entradas.forEach((entrada) => {
        if (entrada.isIntersecting) {
          entrada.target.classList.add('trf-visible');
          observador.unobserve(entrada.target);
        }
      });
    }, { threshold: 0.15 });
    animacionesTarifas.forEach((elemento, indice) => {
      elemento.style.setProperty('--trf-delay', `${indice * 120}ms`);
      observadorTarifas.observe(elemento);
    });
  }
}

// ---------- Navbar: sombra / fondo al hacer scroll (el navbar es permanente) ----------
const navbar = document.querySelector('.navbar');
if (navbar) {
  const alScroll = () => navbar.classList.toggle('navbar--solid', window.scrollY > 10);
  alScroll();
  window.addEventListener('scroll', alScroll, { passive: true });
}

// ---------- Menú desplegable del usuario ----------
document.querySelectorAll('.usuario-menu').forEach((menu) => {
  const boton = menu.querySelector('.usuario-menu__btn');
  const cerrar = () => { menu.classList.remove('abierto'); boton.setAttribute('aria-expanded', 'false'); };
  boton.addEventListener('click', (e) => {
    e.stopPropagation();
    boton.setAttribute('aria-expanded', menu.classList.toggle('abierto'));
  });
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) cerrar(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrar(); });
});

// ---------- Mostrar / ocultar contraseña ----------
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ver-clave]');
  if (!b) return;
  const campo = b.parentElement.querySelector('input');
  campo.type = campo.type === 'password' ? 'text' : 'password';
});

// ---------- Carrusel de inicio (solo presentación) ----------
document.querySelectorAll('[data-carrusel]').forEach((car) => {
  const slides = [...car.querySelectorAll('.carrusel__slide')];
  const inds = [...car.querySelectorAll('.carrusel__ind')];
  let actual = 0; let timer = null;
  const ir = (i) => {
    actual = (i + slides.length) % slides.length;
    slides.forEach((s, n) => s.classList.toggle('activa', n === actual));
    inds.forEach((b, n) => { b.classList.toggle('activo', n === actual); b.setAttribute('aria-current', n === actual ? 'true' : 'false'); });
  };
  const parar = () => { clearInterval(timer); timer = null; };
  const iniciar = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    parar(); timer = setInterval(() => ir(actual + 1), 6000);
  };
  inds.forEach((b) => b.addEventListener('click', () => { ir(Number(b.dataset.ir)); iniciar(); }));
  car.addEventListener('mouseenter', parar);
  car.addEventListener('mouseleave', iniciar);
  car.addEventListener('focusin', parar);
  car.addEventListener('focusout', iniciar);
  ir(0); iniciar();
});
