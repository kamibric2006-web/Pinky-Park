const ROL = document.body.dataset.rol;
const PERSONAL = ROL !== 'clienta';
const PANEL = document.querySelector('.panel-shell');
const USUARIO_ID = PANEL?.dataset.userId;
const PUEDE_GESTIONAR_CLIENTAS = ROL === 'administradora' || PANEL?.dataset.manageUsers === 'true';
const PUEDE_VERIFICAR_IDENTIDAD = ROL === 'administradora' || PANEL?.dataset.canVerify === 'true';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const limpio = (s) => esc(String(s ?? '').replace(/_/g, ' '));
const rolVisible = (rol) => ({ administradora: 'Administradora', operadora: 'Operario', clienta: 'Cliente' }[rol] || rol);
const cargoVisible = (nombre) => ({ Vigilante: 'Vigilancia', 'Operario de Logística': 'Logística' }[nombre] || nombre);
const zonasVisibles = {
  general: 'General',
  cerca_entrada: 'Cerca de la entrada',
  techado: 'Techado',
  embarazadas_movilidad: 'Embarazadas / movilidad reducida'
};
const estadosCeldaVisibles = [
  { valor: '', etiqueta: 'Todas' },
  { valor: 'disponible', etiqueta: 'Disponible' },
  { valor: 'ocupado', etiqueta: 'Ocupada' },
  { valor: 'reservado', etiqueta: 'Reservada' },
  { valor: 'mantenimiento', etiqueta: 'Mantenimiento' }
];
const zonasCeldaVisibles = [
  { valor: '', etiqueta: 'Todas' },
  ...Object.entries(zonasVisibles).map(([valor, etiqueta]) => ({ valor, etiqueta }))
];
const gruposPermisos = [
  { nombre: 'Accesos', permisos: ['registrar_ingreso_salida'] },
  { nombre: 'Pagos', permisos: ['gestionar_tarifas'] },
  { nombre: 'Seguridad', permisos: ['verificar_identidad', 'atender_alertas', 'gestionar_incidentes', 'solicitar_acompanamiento', 'activar_alerta_panico'] },
  { nombre: 'Clientas', permisos: ['gestionar_clientas', 'crear_reserva'] },
  { nombre: 'Reportes', permisos: ['ver_reportes'] }
];
const permisosCuenta = [
  { id: 'ver_celdas_reservas', etiqueta: 'Ver celdas y reservas', permisos: ['ver_celdas_reservas'] },
  { id: 'registrar_ingreso_salida', etiqueta: 'Registrar entradas y salidas', permisos: ['registrar_ingreso_salida'] },
  { id: 'gestionar_vehiculos', etiqueta: 'Gestionar vehículos', permisos: ['gestionar_vehiculos'] },
  { id: 'gestionar_clientas', etiqueta: 'Ver y registrar clientas', permisos: ['gestionar_clientas'] },
  { id: 'incidencias_alertas', etiqueta: 'Registrar incidencias y alertas', permisos: ['gestionar_incidentes', 'atender_alertas'] },
  { id: 'reportes_tarifas', etiqueta: 'Ver reportes y tarifas', permisos: ['ver_reportes', 'gestionar_tarifas'] },
  { id: 'gestionar_roles_permisos', etiqueta: 'Gestionar roles y permisos', permisos: ['gestionar_roles_permisos'] }
];
const permisosCuentaReconocidos = new Set(permisosCuenta.flatMap((grupo) => grupo.permisos));
const sugerenciasCargo = {
  'Cajera / Recepcionista': {
    grupos: ['ver_celdas_reservas', 'registrar_ingreso_salida', 'gestionar_clientas'],
    extras: ['verificar_identidad']
  },
  'Operario de Logística': {
    grupos: ['ver_celdas_reservas', 'registrar_ingreso_salida', 'gestionar_vehiculos'],
    extras: []
  },
  Vigilante: { grupos: ['ver_celdas_reservas', 'incidencias_alertas'], extras: [] },
  Aseo: { grupos: ['ver_celdas_reservas'], extras: [] }
};
let celdasActuales = [];
let filtroEstadoCelda = '';
let filtroZonaCelda = '';
const filtrosCuentas = { rol: '', estado: '', verificacion: '' };
let cuentasActuales = [];
let catalogosCuentas = null;

function tabla(filas, columnas, opciones = {}) {
  if (!filas.length) return '<p class="nota">Sin registros.</p>';
  const th = columnas.map((c) => `<th>${c.t}</th>`).join('');
  const tr = filas.map((f) => `<tr>${columnas.map((c) => `<td data-label="${esc(String(c.t).replace(/<[^>]*>/g, ''))}">${c.f ? c.f(f) : esc(f[c.k])}</td>`).join('')}</tr>`).join('');
  return `<div class="scroll${opciones.apilada ? ' scroll--apilada' : ''}"><table class="${opciones.apilada ? 'tabla--apilada' : ''}"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
}
const insignia = (e) => `<span class="badge badge--${esc(e)}">${limpio(e)}</span>`;
const btn = (txt, accion, id, extra = '', clase = '') => `<button class="btn btn--sm ${clase}" data-accion="${accion}" data-id="${id}" ${extra}>${txt}</button>`;

// ---------- Pestañas ----------
function activarPestana(nombre, recargar = true) {
  const boton = document.querySelector(`.tab[data-tab="${nombre}"]`);
  const panel = $('tab-' + nombre);
  if (!boton || !panel) return;
  document.querySelectorAll('.tab, .tabpanel').forEach((x) => x.classList.remove('activo'));
  boton.classList.add('activo');
  panel.classList.add('activo');
  document.querySelectorAll('.tab[data-tab]').forEach((tab) => {
    const seleccionada = tab === boton;
    tab.setAttribute('aria-selected', String(seleccionada));
    tab.tabIndex = seleccionada ? 0 : -1;
  });
  if (recargar) (porPestana[nombre] || []).forEach(ejecutar);
}
document.querySelectorAll('.tab[data-tab]').forEach((tab) => {
  const nombre = tab.dataset.tab;
  const panel = $('tab-' + nombre);
  tab.setAttribute('role', 'tab');
  tab.setAttribute('aria-controls', 'tab-' + nombre);
  tab.id = tab.id || `tabbtn-${nombre}`;
  if (panel) {
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
  }
  const seleccionada = tab.classList.contains('activo');
  tab.setAttribute('aria-selected', String(seleccionada));
  tab.tabIndex = seleccionada ? 0 : -1;
});
document.querySelectorAll('.tab[data-tab]').forEach((b) => b.addEventListener('click', () => {
  if (b.hasAttribute('data-accesos-toggle')) {
    const menu = $('submenu-accesos');
    const abierto = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(abierto));
    menu.setAttribute('aria-hidden', String(!abierto));
    menu.inert = !abierto;
    b.closest('.accesos-menu').classList.toggle('abierto', abierto);
  }
  activarPestana(b.dataset.tab);
}));
document.querySelectorAll('[data-acceso-abrir]').forEach((b) => b.addEventListener('click', () => {
  activarPestana('accesos');
  const toggle = document.querySelector('[data-accesos-toggle]');
  const menu = $('submenu-accesos');
  if (toggle && menu) {
    toggle.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-hidden', 'true');
    menu.inert = true;
    toggle.closest('.accesos-menu').classList.remove('abierto');
  }
}));

// Activa = disponible, ocupada o reservada · Inactiva = en mantenimiento (se reutiliza el estado existente)
const estadoActiva = (estado) => {
  const inactiva = estado === 'mantenimiento';
  return `<span class="celda__estado celda__estado--${inactiva ? 'inactiva' : 'activa'}">${inactiva ? 'Inactiva' : 'Activa'}</span>`;
};

// ---------- Modal (solo presentación) ----------
let modalAbierto = null;
let focoAlCerrar = null;
let accesosAbiertos = [];
let placaUltimaVerificada = '';
let accesoConsultado = null;
let tarifasAccesos = [];
let tarifasAccesosCargadas = false;
let accesoSubmitPendiente = null;
function abrirModal(id) {
  const m = $(id); if (!m) return;
  const formAcceso = m.querySelector('form[data-api^="/api/accesos/"]');
  if (formAcceso) {
    formAcceso.reset();
    const mensaje = formAcceso.querySelector('.msg');
    mensaje.textContent = '';
    mensaje.className = 'msg';
    if (placaUltimaVerificada) formAcceso.elements.placa.value = placaUltimaVerificada;
  }
  if (id === 'modalSalida' && $('estimacionSalida')) $('estimacionSalida').hidden = true;
  focoAlCerrar = document.activeElement.closest('.accesos-menu__opcion')
    ? document.querySelector('[data-accesos-toggle]')
    : document.activeElement;
  m.hidden = false; modalAbierto = m; document.body.classList.add('modal-abierto');
  const primero = m.querySelector('input, select, textarea') || m.querySelector('.modal__cerrar');
  if (primero) setTimeout(() => primero.focus(), 50);
  if (id === 'modalSalida') {
    if (accesoConsultado && normalizarPlacaUI(accesoConsultado.placa) === normalizarPlacaUI(placaUltimaVerificada)) {
      establecerPasoAcceso('tarifa');
    }
    cargarTarifasAccesos().then(() => actualizarEstimacionSalida()).catch((error) => {
      const mensaje = formAcceso && formAcceso.querySelector('.msg');
      if (mensaje) {
        mensaje.textContent = `No fue posible calcular la tarifa: ${error.message}`;
        mensaje.className = 'msg msg--error';
      }
    });
  }
}
function cerrarModal() {
  if (!modalAbierto) return;
  const formAcceso = modalAbierto.querySelector('form[data-api^="/api/accesos/"]');
  if (formAcceso) {
    formAcceso.reset();
    const mensaje = formAcceso.querySelector('.msg');
    mensaje.textContent = '';
    mensaje.className = 'msg';
  }
  if (modalAbierto.id === 'modalSalida' && $('estimacionSalida')) $('estimacionSalida').hidden = true;
  if (modalAbierto.id === 'modalCelda') {
    const form = $('formCelda');
    form.reset();
    form.dataset.api = '/api/espacios';
    delete form.dataset.method;
    form.querySelector('button[type=submit]').textContent = 'Crear celda';
    $('modalCelda-titulo').textContent = 'Registrar celda';
    const msg = form.querySelector('.msg');
    msg.textContent = '';
    msg.className = 'msg';
  }
  modalAbierto.hidden = true; modalAbierto = null; document.body.classList.remove('modal-abierto');
  const foco = focoAlCerrar;
  focoAlCerrar = null;
  if (foco && document.contains(foco)) foco.focus();
}
document.addEventListener('click', (e) => {
  const abrir = e.target.closest('[data-modal-abrir]');
  if (abrir) return abrirModal(abrir.dataset.modalAbrir);
  if (e.target.closest('[data-modal-cerrar]')) cerrarModal();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarModal(); });
// Cierra los formularios emergentes después de registrar correctamente.
document.addEventListener('recargar', (e) => {
  if (['vehiculos', 'clientas', 'celdas', 'accesos'].includes(e.detail) && modalAbierto) {
    const modalRegistrado = modalAbierto;
    setTimeout(() => {
      if (modalAbierto === modalRegistrado) cerrarModal();
    }, 900);
  }
});

async function cargarTarifasAccesos() {
  if (tarifasAccesosCargadas) return;
  const { data } = await api('/api/tarifas');
  tarifasAccesos = data;
  tarifasAccesosCargadas = true;
}

function normalizarPlacaUI(placa) {
  return String(placa || '').toUpperCase().replace(/[\s-]/g, '');
}

function fechaAcceso(valor) {
  const fecha = new Date(String(valor || '').replace(' ', 'T'));
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

function formatearDuracion(minutos) {
  const dias = Math.floor(minutos / 1440);
  const horas = Math.floor((minutos % 1440) / 60);
  const resto = minutos % 60;
  return [dias && `${dias} d`, horas && `${horas} h`, `${resto} min`].filter(Boolean).join(' ');
}

function actualizarCronometros() {
  document.querySelectorAll('[data-cronometro][data-hora-entrada]').forEach((elemento) => {
    const inicio = fechaAcceso(elemento.dataset.horaEntrada);
    if (!inicio) {
      elemento.textContent = 'Hora no disponible';
      return;
    }
    const minutos = Math.max(0, Math.floor((Date.now() - inicio.getTime()) / 60000));
    elemento.textContent = formatearDuracion(minutos);
  });
}

function actualizarTiemposReservas() {
  document.querySelectorAll('[data-reserva-tiempo][data-reserva-slot]').forEach((elemento) => {
    const inicio = fechaAcceso(elemento.dataset.reservaSlot);
    if (!inicio) {
      elemento.textContent = 'Tiempo no disponible';
      elemento.className = 'reserva-tiempo reserva-tiempo--vencido';
      return;
    }
    const minutos = Math.ceil((inicio.getTime() + 60 * 60 * 1000 - Date.now()) / 60000);
    if (minutos <= 0) {
      elemento.textContent = 'Tiempo cumplido';
      elemento.className = 'reserva-tiempo reserva-tiempo--vencido';
      elemento.setAttribute('aria-label', 'El tiempo de la reserva se cumplió');
      return;
    }
    elemento.textContent = `Vence en ${formatearDuracion(minutos)}`;
    elemento.className = `reserva-tiempo${minutos <= 15 ? ' reserva-tiempo--por-vencer' : ''}`;
    elemento.setAttribute('aria-label', `Tiempo restante de la reserva: ${formatearDuracion(minutos)}`);
  });
  actualizarAvisoTiempoReserva();
}

// HU-CONF-005: aviso visible en todas las pestañas cuando el tiempo de una reserva está por vencer o se cumplió.
function actualizarAvisoTiempoReserva() {
  const aviso = $('avisoTiempoReserva');
  if (!aviso) return;
  const cumplidas = document.querySelectorAll('#t-reservas .reserva-tiempo--vencido').length;
  const porVencer = document.querySelectorAll('#t-reservas .reserva-tiempo--por-vencer').length;
  if (!cumplidas && !porVencer) { aviso.hidden = true; return; }
  aviso.classList.toggle('aviso--vencido', cumplidas > 0);
  aviso.textContent = cumplidas
    ? `El tiempo de ${cumplidas === 1 ? 'una de tus reservas se cumplió' : `${cumplidas} de tus reservas se cumplió`}. Revisa la pestaña Agendar.`
    : `El tiempo de ${porVencer === 1 ? 'una de tus reservas está' : `${porVencer} de tus reservas están`} por vencer (15 minutos o menos).`;
  aviso.hidden = false;
}

function obtenerUbicacionActual() {
  if (!navigator.geolocation) return Promise.reject(new Error('Este dispositivo no permite compartir la ubicación.'));
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitud: coords.latitude, longitud: coords.longitude }),
      (error) => reject(new Error(error.code === error.PERMISSION_DENIED
        ? 'Debes permitir el acceso a la ubicación para enviar la alerta.'
        : 'No fue posible obtener tu ubicación. Inténtalo de nuevo.')),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

function establecerPasoAcceso(pasoActual) {
  const pasos = [...document.querySelectorAll('#accesoTimeline [data-paso]')];
  const indiceActual = pasos.findIndex((paso) => paso.dataset.paso === pasoActual);
  pasos.forEach((paso, indice) => {
    paso.classList.toggle('completado', indice < indiceActual);
    paso.classList.toggle('activo', indice === indiceActual);
    if (indice === indiceActual) paso.setAttribute('aria-current', 'step');
    else paso.removeAttribute('aria-current');
  });
}

function aplicarAccionesAcceso() {
  const hayAcceso = !!accesoConsultado;
  const btnEntrada = $('btnEntradaConsultada');
  const btnSalida = $('btnSalidaConsultada');
  if (btnEntrada) btnEntrada.hidden = hayAcceso || placaRestringidaActual;
  if (btnSalida) btnSalida.hidden = !hayAcceso;
}

function esEstadiaNocturna(entrada, salida) {
  if (!entrada || !salida || Number.isNaN(entrada.getTime()) || Number.isNaN(salida.getTime()) || salida <= entrada) return false;
  const minutoEntrada = entrada.getHours() * 60 + entrada.getMinutes();
  const minutoSalida = salida.getHours() * 60 + salida.getMinutes();
  const iniciaDeNoche = minutoEntrada >= 19 * 60 || minutoEntrada < 6 * 60;
  const limite = minutoEntrada >= 19 * 60 ? 24 * 60 + 6 * 60 - minutoEntrada : 6 * 60 - minutoEntrada;
  return iniciaDeNoche && minutoSalida <= 6 * 60 && (salida - entrada) / 60000 <= limite;
}

function actualizarEstimacionSalida() {
  const estimacion = $('estimacionSalida');
  const form = $('formSalida');
  if (!estimacion || !form) return;
  const placa = normalizarPlacaUI(form.elements.placa.value);
  if (!accesoConsultado || placa !== normalizarPlacaUI(accesoConsultado.placa)) {
    estimacion.hidden = true;
    return;
  }
  const tarifas = Object.fromEntries(tarifasAccesos
    .filter((tarifa) => tarifa.tipo_vehiculo === accesoConsultado.tipo)
    .map((tarifa) => [tarifa.tiempo, Number(tarifa.precio)]));
  const entrada = fechaAcceso(accesoConsultado.hora_entrada);
  if (!entrada) {
    estimacion.hidden = true;
    throw new Error('No se pudo interpretar la hora de entrada de esta placa');
  }
  const salida = new Date();
  const minutos = Math.max(1, Math.ceil((salida - entrada) / 60000));
  const plana = form.elements.tarifa_plana.checked;
  if (plana && tarifas.plana === undefined) {
    estimacion.hidden = true;
    throw new Error('No hay tarifa plana configurada para este vehículo');
  }
  if (!plana && tarifas.minuto === undefined && !tarifas.hora) {
    estimacion.hidden = true;
    throw new Error('No hay tarifa por hora ni por minuto configurada para este vehículo');
  }
  const porTiempo = (duracion) => {
    if (duracion <= 0) return 0;
    if (tarifas.minuto !== undefined) return duracion * tarifas.minuto;
    if (duracion <= 30 && tarifas.fraccion_30min) return tarifas.fraccion_30min;
    return Math.ceil(duracion / 60) * (tarifas.hora || 0);
  };
  let subtotal;
  let tarifaAplicada;
  if (plana) {
    subtotal = tarifas.plana;
    tarifaAplicada = `Tarifa plana · ${moneda(tarifas.plana)}`;
  } else if (tarifas.minuto !== undefined || tarifas.dia === undefined) {
    subtotal = porTiempo(minutos);
    tarifaAplicada = tarifas.minuto !== undefined
      ? `${moneda(tarifas.minuto)} por minuto`
      : `${moneda(tarifas.hora || 0)} por hora`;
  } else {
    const dias = Math.floor(minutos / 1440);
    const resto = minutos % 1440;
    const costeResto = porTiempo(resto);
    const capDiario = costeResto > tarifas.dia;
    subtotal = dias * tarifas.dia + Math.min(costeResto, tarifas.dia);
    tarifaAplicada = dias
      ? `${moneda(tarifas.dia)} por día${resto ? ' + fracción' : ''}`
      : capDiario ? `${moneda(tarifas.dia)} · tope diario` :
        resto <= 30 && tarifas.fraccion_30min
          ? `${moneda(tarifas.fraccion_30min)} por fracción de 30 min`
          : `${moneda(tarifas.hora || 0)} por hora`;
  }
  const nocheAplicada = !plana && tarifas.noche !== undefined && esEstadiaNocturna(entrada, salida);
  if (nocheAplicada) {
    subtotal = Math.min(subtotal, tarifas.noche);
    tarifaAplicada = `Tarifa nocturna · ${moneda(tarifas.noche)}`;
  }
  $('estimacionTiempo').textContent = formatearDuracion(minutos);
  $('tarifaAplicada').textContent = `${moneda(subtotal)} · ${tarifaAplicada}`;
  $('importeEstimado').textContent = moneda(subtotal);
  $('notaEstimacionSalida').textContent = 'Importe estimado según la tarifa configurada.';
  estimacion.hidden = false;
}

let placaRestringidaActual = false;
async function consultarAcceso(placaIngresada) {
  const estado = $('estadoVerificacion');
  const placa = normalizarPlacaUI(placaIngresada);
  if (!placa) throw new Error('Ingresa una placa para consultar');
  estado.textContent = 'Consultando placa y permanencia…';
  estado.className = 'msg';
  const [verificacion, abiertos] = await Promise.all([
    api(`/api/accesos/verificar/${encodeURIComponent(placa)}`),
    api('/api/accesos?abiertos=1')
  ]);
  placaUltimaVerificada = placa;
  placaRestringidaActual = !!verificacion.restringida;
  accesoConsultado = abiertos.data.find((acceso) => normalizarPlacaUI(acceso.placa) === placa) || null;
  if (accesoConsultado) {
    establecerPasoAcceso('permanencia');
    estado.textContent = `${placa}: dentro del parqueadero desde ${accesoConsultado.hora_entrada}.`;
    estado.className = 'msg msg--ok';
  } else {
    establecerPasoAcceso('entrada');
    estado.textContent = verificacion.restringida
      ? `${verificacion.mensaje}. No se puede registrar una nueva entrada.`
      : `${verificacion.mensaje}. No hay una entrada abierta para esta placa.`;
    estado.className = verificacion.restringida ? 'msg msg--error' : 'msg';
  }
  const seguimiento = $('placaSeguimiento');
  if (seguimiento) seguimiento.value = placa;
  const placaSalida = $('placaSalida');
  if (placaSalida && document.activeElement !== placaSalida) placaSalida.value = placa;
  aplicarAccionesAcceso();
  if (accesoConsultado) {
    await cargarTarifasAccesos();
    actualizarEstimacionSalida();
  }
  return { verificacion, acceso: accesoConsultado };
}

function fechaLocalHoy() {
  const hoy = new Date();
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
}

function graficoHorasPico(datos) {
  if (!datos.length) return '<p class="nota">Aún no hay ingresos registrados.</p>';
  const mayor = Math.max(1, ...datos.map((fila) => Number(fila.ingresos) || 0));
  const barras = datos.map((fila, indice) => {
    const cantidad = Math.max(0, Number(fila.ingresos) || 0);
    const alto = Math.max(2, cantidad / mayor * 135);
    const x = 30 + indice * 60;
    const y = 176 - alto;
    const hora = `${String(Number(fila.hora) || 0).padStart(2, '0')}:00`;
    const descripcion = `${fila.dia || ''}, ${hora}: ${cantidad} ingresos`;
    return `<g><title>${esc(descripcion)}</title>
      <rect x="${x}" y="${y.toFixed(1)}" width="36" height="${alto.toFixed(1)}" rx="5" class="resumen-grafico__barra"></rect>
      <text x="${x + 18}" y="198" text-anchor="middle" class="resumen-grafico__etiqueta">${hora.slice(0, 2)}h</text>
      <text x="${x + 18}" y="${Math.max(14, y - 6).toFixed(1)}" text-anchor="middle" class="resumen-grafico__valor">${cantidad}</text>
    </g>`;
  }).join('');
  return `<svg viewBox="0 0 640 215" role="img" aria-labelledby="horasPicoTitulo horasPicoDescripcion" preserveAspectRatio="xMidYMid meet">
    <title id="horasPicoTitulo">Horas pico de ingresos</title>
    <desc id="horasPicoDescripcion">Barras comparativas de los diez horarios con más ingresos.</desc>
    <line x1="20" y1="176" x2="620" y2="176" class="resumen-grafico__eje"></line>
    ${barras}
  </svg>`;
}

function listaProporcional(datos, etiqueta, valor, detalle) {
  if (!datos.length) return '<p class="nota">Sin registros para este periodo.</p>';
  const maximo = Math.max(1, ...datos.map((fila) => Number(fila[valor]) || 0));
  return datos.map((fila) => {
    const cantidad = Math.max(0, Number(fila[valor]) || 0);
    const proporcion = Math.min(100, cantidad / maximo * 100);
    const descripcion = detalle ? detalle(fila) : cantidad;
    return `<div class="resumen-ranking__fila">
      <span class="resumen-ranking__fondo" style="--proporcion:${proporcion.toFixed(1)}%" aria-hidden="true"></span>
      <span class="resumen-ranking__nombre">${esc(etiqueta(fila))}</span>
      <strong class="resumen-ranking__valor">${esc(descripcion)}</strong>
    </div>`;
  }).join('');
}

const REPORTES_POR_CATEGORIA = {
  accesos: ['entradas', 'salidas'],
  espacios: ['disponibilidad', 'celdas-ocupadas-por-dia', 'celdas-mas-usadas', 'vehiculos-frecuentes', 'horas-pico'],
  seguridad: ['incidencias', 'alertas', 'restringidos-hoy'],
  clientas: ['clientas', 'vehiculos'],
  roles: ['roles', 'permisos-usuarios']
};
let ultimoReporte = null;

function dibujarChipsCeldas(id, opciones, seleccionado, propiedad) {
  const destino = $(id);
  destino.innerHTML = opciones.map((opcion) => {
    const cantidad = opcion.valor
      ? celdasActuales.filter((celda) => celda[propiedad] === opcion.valor).length
      : celdasActuales.length;
    return `<button type="button" class="celda-chip${opcion.valor === seleccionado ? ' activo' : ''}"
      data-filtro-celda="${propiedad}" data-valor="${esc(opcion.valor)}"
      aria-pressed="${String(opcion.valor === seleccionado)}">
      <span>${esc(opcion.etiqueta)}</span><strong>${cantidad}</strong>
    </button>`;
  }).join('');
}

function actualizarResumenCeldas() {
  const conteos = { disponible: 0, ocupado: 0, reservado: 0, mantenimiento: 0 };
  celdasActuales.forEach((celda) => {
    if (Object.prototype.hasOwnProperty.call(conteos, celda.estado)) conteos[celda.estado] += 1;
  });
  const total = celdasActuales.length;
  const segmentos = ['disponible', 'ocupado', 'reservado', 'mantenimiento'];
  $('celdasOcupadasTotal').textContent = `${conteos.ocupado} de ${total} celdas ocupadas`;
  $('conteoDisponible').textContent = conteos.disponible;
  $('conteoOcupado').textContent = conteos.ocupado;
  $('conteoReservado').textContent = conteos.reservado;
  $('conteoMantenimiento').textContent = conteos.mantenimiento;
  $('barraOcupacionCeldas').innerHTML = segmentos.map((estado) => {
    const ancho = total ? conteos[estado] / total * 100 : 0;
    return `<span class="celdas-resumen__segmento celdas-resumen__segmento--${estado}"
      style="width:${ancho.toFixed(2)}%" aria-hidden="true"></span>`;
  }).join('');
  $('barraOcupacionCeldas').setAttribute('aria-label',
    `Distribución de ${total} celdas: ${conteos.disponible} disponibles, ${conteos.ocupado} ocupadas, ${conteos.reservado} reservadas y ${conteos.mantenimiento} en mantenimiento`);
  dibujarChipsCeldas('filtrosEstado', estadosCeldaVisibles, filtroEstadoCelda, 'estado');
  dibujarChipsCeldas('filtrosZona', zonasCeldaVisibles, filtroZonaCelda, 'zona');
}

function pintarMapaCeldas() {
  const pisoSeleccionado = $('fPiso').value;
  const data = celdasActuales.filter((celda) =>
    (!filtroEstadoCelda || celda.estado === filtroEstadoCelda) &&
    (!filtroZonaCelda || (celda.zona || 'general') === filtroZonaCelda) &&
    (!pisoSeleccionado || String(celda.piso ?? 1) === pisoSeleccionado));
  const pisos = new Map();
  data.forEach((celda) => {
    const piso = String(celda.piso ?? 1);
    const zona = celda.zona || 'general';
    if (!pisos.has(piso)) pisos.set(piso, new Map());
    const zonas = pisos.get(piso);
    if (!zonas.has(zona)) zonas.set(zona, []);
    zonas.get(zona).push(celda);
  });
  const html = [...pisos.entries()]
    .sort(([pisoA], [pisoB]) => Number(pisoA) - Number(pisoB))
    .map(([piso, zonas]) => `<section class="plano__piso">
      <h3 class="plano__piso-titulo">Piso ${esc(piso)}</h3>
      <div class="plano__zonas">${[...zonas.entries()]
        .sort(([zonaA], [zonaB]) => Object.keys(zonasVisibles).indexOf(zonaA) - Object.keys(zonasVisibles).indexOf(zonaB))
        .map(([zona, celdas]) => `<section class="plano__zona">
          <h4 class="plano__zona-titulo">${zonasVisibles[zona] || limpio(zona)}</h4>
          <div class="plano__fila">${celdas.map((celda) => `<article class="plano__celda">
            <button type="button" class="celda celda--${esc(celda.estado)}"
              data-accion="detalle-celda" data-id="${esc(celda.id)}" data-codigo="${esc(celda.codigo)}"
              data-tipo="${esc(celda.tipo)}" data-zona="${esc(zona)}" data-piso="${esc(piso)}"
              data-nivel="${esc(celda.nivel ?? 'Nivel 1')}" data-estado="${esc(celda.estado)}"
              aria-label="Ver detalle de la celda ${esc(celda.codigo)}, estado ${limpio(celda.estado)}">
              <strong>${esc(celda.codigo)}</strong><span>${limpio(celda.estado)}</span>
              <small>Piso ${esc(piso)} · ${limpio(celda.nivel ?? 'Nivel 1')}</small>
              ${PERSONAL && celda.placa ? `<small>${esc(celda.placa)} · ${esc([celda.marca, celda.modelo, celda.color].filter(Boolean).join(' · '))}</small>` : ''}
              ${PERSONAL && celda.reserva_id ? `<small>Reserva #${esc(celda.reserva_id)} · ${esc(celda.reserva_clienta)} · ${esc(celda.fecha_reserva)}</small>` : ''}
              ${PERSONAL ? estadoActiva(celda.estado) : ''}
            </button>
            ${ROL === 'administradora' ? `<div class="plano__acciones">${btn('Editar', 'editar-celda', celda.id,
              `data-codigo="${esc(celda.codigo)}" data-tipo="${esc(celda.tipo)}" data-zona="${esc(zona)}" data-piso="${esc(piso)}" data-nivel="${esc(celda.nivel ?? 'Nivel 1')}"`,
              'btn--outline')}</div>` : ''}
          </article>`).join('')}</div>
        </section>`).join('')}</div>
    </section>`).join('');
  $('celdas').innerHTML = html || '<p class="nota">No hay celdas con esos filtros.</p>';
}

function renderCuentas() {
  const contenedor = $('t-clientas');
  if (!contenedor) return;
  const consulta = ($('buscarCuenta')?.value || '').trim().toLocaleLowerCase();
  const visibles = cuentasActuales.filter((cuenta) => {
    const texto = [cuenta.nombre, cuenta.documento, cuenta.correo].join(' ').toLocaleLowerCase();
    return (!filtrosCuentas.rol || cuenta.rol === filtrosCuentas.rol) &&
      (!filtrosCuentas.estado || cuenta.estado === filtrosCuentas.estado) &&
      (!filtrosCuentas.verificacion ||
        (filtrosCuentas.verificacion === 'verificada' ? !!cuenta.verificada : !cuenta.verificada)) &&
      (!consulta || texto.includes(consulta));
  });
  const estado = $('estadoCuentas');
  if (estado) estado.textContent = `${visibles.length} de ${cuentasActuales.length} cuentas`;
  if (!visibles.length) {
    contenedor.innerHTML = '<p class="nota">No hay cuentas que coincidan con estos filtros.</p>';
    return;
  }
  contenedor.innerHTML = visibles.map((cuenta) => {
    const iniciales = String(cuenta.nombre || '?').trim().split(/\s+/).slice(0, 2)
      .map((parte) => parte.charAt(0)).join('').toLocaleUpperCase();
    const estadoVisible = { activo: 'Activa', inactivo: 'Inactiva', suspendido: 'Suspendida' }[cuenta.estado] || 'Sin estado';
    const verificacion = cuenta.verificada
      ? '<span class="cuenta-etiqueta cuenta-etiqueta--verificada">Identidad verificada</span>'
      : '<span class="cuenta-etiqueta cuenta-etiqueta--pendiente">Verificación pendiente</span>';
    const acciones = PUEDE_GESTIONAR_CLIENTAS ? `<div class="cuenta-fila__acciones">
      ${btn('Editar', 'editar-cuenta', cuenta.id, `aria-label="Editar cuenta de ${esc(cuenta.nombre)}"`, 'btn--outline')}
      ${PUEDE_VERIFICAR_IDENTIDAD && !cuenta.verificada ? btn('Verificar', 'verificar', cuenta.id, `aria-label="Verificar identidad de ${esc(cuenta.nombre)}"`) : ''}
      ${String(cuenta.id) !== String(USUARIO_ID) ? `<label class="cuenta-estado-control">
        <span class="sr-only">Cambiar estado de ${esc(cuenta.nombre)}</span>
        <select data-cambiar-estado data-id="${esc(cuenta.id)}" data-estado-actual="${esc(cuenta.estado)}" aria-label="Cambiar estado de ${esc(cuenta.nombre)}">
          <option value="activo" ${cuenta.estado === 'activo' ? 'selected' : ''}>Activa</option>
          <option value="inactivo" ${cuenta.estado === 'inactivo' ? 'selected' : ''}>Inactiva</option>
          <option value="suspendido" ${cuenta.estado === 'suspendido' ? 'selected' : ''}>Suspendida</option>
        </select></label>` : ''}
    </div>` : '';
    return `<article class="cuenta-fila">
      <div class="cuenta-fila__perfil">
        <span class="cuenta-avatar" aria-hidden="true">${esc(iniciales)}</span>
        <div class="cuenta-fila__datos">
          <strong>${esc(cuenta.nombre)}</strong>
          <span>${esc(cuenta.tipo_documento || '')} ${esc(cuenta.documento || '')}</span>
          <span>${esc(cuenta.correo || '')}</span>
        </div>
      </div>
      <div class="cuenta-fila__etiquetas">
        <span class="cuenta-etiqueta cuenta-etiqueta--rol">${esc(cuenta.rol === 'operadora' ? 'Operadora' : rolVisible(cuenta.rol))}</span>
        <span class="cuenta-etiqueta cuenta-etiqueta--${esc(cuenta.estado)}">${estadoVisible}</span>
        ${verificacion}
      </div>
      <div class="cuenta-fila__cargos">
        <small>Cargos</small>
        <div class="cuenta-fila__cargos-lista">${cuenta.rol === 'operadora'
          ? (cuenta.cargos || []).map((cargo) => `<span class="cuenta-etiqueta">${esc(cargoVisible(cargo.nombre))}</span>`).join('') || '<span class="cuenta-etiqueta">Sin cargo</span>'
          : '<span class="cuenta-etiqueta">—</span>'}</div>
      </div>
      ${acciones}
    </article>`;
  }).join('');
}

async function cargarCatalogosCuentas() {
  if (catalogosCuentas) return catalogosCuentas;
  if (ROL === 'administradora') {
    const [cargosResp, permisosResp, rolesResp] = await Promise.all([
      api('/api/cargos'), api('/api/permisos'), api('/api/roles')
    ]);
    catalogosCuentas = { cargos: cargosResp.data, permisos: permisosResp.data, roles: rolesResp.data };
  } else {
    catalogosCuentas = { cargos: [], permisos: [], roles: [] };
  }
  document.querySelectorAll('#modalClienta form[data-api="/api/usuarios"], #formEditarCuenta').forEach((form) => {
    pintarConfiguracionCuenta(form);
    aplicarRolCuenta(form, true);
  });
  return catalogosCuentas;
}

function pintarConfiguracionCuenta(form) {
  if (!catalogosCuentas) return;
  const cargosOpciones = form.querySelector('[data-cargos-opciones]');
  const permisosOpciones = form.querySelector('[data-permisos-opciones]');
  if (!cargosOpciones || !permisosOpciones) return;
  cargosOpciones.innerHTML = catalogosCuentas.cargos.map((cargo) => `<label class="cuenta-configuracion__opcion">
    <input type="checkbox" data-cargo-id="${Number(cargo.id_cargo)}">
    <span>${esc(cargoVisible(cargo.nombre))}${cargo.descripcion ? `<small>${esc(cargo.descripcion)}</small>` : ''}</span>
  </label>`).join('') || '<p class="nota">No hay cargos activos disponibles.</p>';
  permisosOpciones.innerHTML = permisosCuenta.map((grupo) => `<label class="cuenta-configuracion__opcion">
    <input type="checkbox" data-permiso-grupo="${esc(grupo.id)}">
    <span>${esc(grupo.etiqueta)}</span>
  </label>`).join('');
}

function establecerPermisosCuenta(form, nombres) {
  const seleccionados = new Set(nombres);
  form.dataset.permisosExtra = JSON.stringify(nombres.filter((nombre) => !permisosCuentaReconocidos.has(nombre)));
  form.querySelectorAll('[data-permiso-grupo]').forEach((checkbox) => {
    const grupo = permisosCuenta.find((elemento) => elemento.id === checkbox.dataset.permisoGrupo);
    checkbox.checked = !!grupo && grupo.permisos.every((nombre) => seleccionados.has(nombre));
  });
}

function actualizarListasCuenta(form) {
  const cargos = form.elements.rol && form.elements.rol.value === 'operadora'
    ? [...form.querySelectorAll('[data-cargo-id]:checked')].map((checkbox) => Number(checkbox.dataset.cargoId))
    : [];
  const extras = JSON.parse(form.dataset.permisosExtra || '[]');
  const permisosModulo = [...form.querySelectorAll('[data-permiso-grupo]:checked')]
    .flatMap((checkbox) => permisosCuenta.find((grupo) => grupo.id === checkbox.dataset.permisoGrupo).permisos);
  const campoCargos = form.querySelector('input[name="cargos"]');
  const campoPermisos = form.querySelector('input[name="permisos"]');
  if (campoCargos) campoCargos.value = form.elements.rol && form.elements.rol.value === 'operadora'
    ? JSON.stringify(cargos) : '';
  if (campoPermisos) {
    const seccionPermisos = form.querySelector('[data-cuenta-permisos]');
    campoPermisos.value = seccionPermisos && !seccionPermisos.hidden
      ? JSON.stringify([...new Set([...extras, ...permisosModulo])])
      : '';
  }
}

function actualizarBotonCargos(form) {
  const boton = form.querySelector('[data-seleccionar-cargos]');
  const opciones = [...form.querySelectorAll('[data-cargo-id]')];
  if (boton) boton.textContent = opciones.length && opciones.every((checkbox) => checkbox.checked)
    ? 'Quitar selección' : 'Seleccionar todos';
}

function aplicarRolCuenta(form, sugerirPermisos) {
  const rol = form.elements.rol && form.elements.rol.value;
  const cargos = form.querySelector('[data-cuenta-cargos]');
  const seccionPermisos = form.querySelector('[data-cuenta-permisos]');
  if (cargos) {
    cargos.hidden = rol !== 'operadora';
    if (rol !== 'operadora') cargos.querySelectorAll('[data-cargo-id]').forEach((checkbox) => { checkbox.checked = false; });
  }
  if (seccionPermisos) {
    seccionPermisos.hidden = !['operadora', 'administradora'].includes(rol);
    seccionPermisos.open = !seccionPermisos.hidden;
  }
  if (sugerirPermisos && catalogosCuentas) {
    const rolConfigurado = catalogosCuentas.roles.find((elemento) => elemento.nombre === rol);
    establecerPermisosCuenta(form, rolConfigurado ? rolConfigurado.permisos : []);
  }
  if (!['operadora', 'administradora'].includes(rol)) {
    form.querySelectorAll('[data-permiso-grupo]').forEach((checkbox) => { checkbox.checked = false; });
    form.dataset.permisosExtra = '[]';
  }
  actualizarListasCuenta(form);
  actualizarBotonCargos(form);
}

function sugerirPermisosPorCargos(form) {
  const activos = new Set([...form.querySelectorAll('[data-permiso-grupo]:checked')]
    .map((checkbox) => checkbox.dataset.permisoGrupo));
  const extras = new Set(JSON.parse(form.dataset.permisosExtra || '[]'));
  form.querySelectorAll('[data-cargo-id]:checked').forEach((checkbox) => {
    const cargo = catalogosCuentas.cargos.find((elemento) => Number(elemento.id_cargo) === Number(checkbox.dataset.cargoId));
    const sugerencia = cargo && sugerenciasCargo[cargo.nombre];
    if (!sugerencia) return;
    sugerencia.grupos.forEach((grupo) => activos.add(grupo));
    sugerencia.extras.forEach((permiso) => extras.add(permiso));
  });
  form.dataset.permisosExtra = JSON.stringify([...extras]);
  form.querySelectorAll('[data-permiso-grupo]').forEach((checkbox) => {
    checkbox.checked = activos.has(checkbox.dataset.permisoGrupo);
  });
  actualizarListasCuenta(form);
}

// ---------- Cargadores (cada uno pinta en #t-<nombre> si existe) ----------
const cargadores = {
  async celdas() {
    const estado = $('estadoCeldas');
    estado.textContent = 'Actualizando celdas…';
    estado.className = 'msg';
    try {
      const { data } = await api('/api/espacios');
      celdasActuales = data;
      actualizarResumenCeldas();
      pintarMapaCeldas();
      const sel = $('selCelda');
      if (sel) {
        const seleccionada = sel.value;
        sel.innerHTML = data.filter((c) => c.estado === 'disponible')
          .map((c) => `<option value="${c.id}">${esc(c.codigo)} · ${c.tipo} · ${limpio(c.zona)}</option>`).join('');
        if (seleccionada && [...sel.options].some((opcion) => opcion.value === seleccionada)) sel.value = seleccionada;
      }
      estado.textContent = '';
    } catch (error) {
      estado.textContent = `No fue posible actualizar las celdas: ${error.message}`;
      estado.className = 'msg msg--error';
      throw error;
    }
  },
  async reservas() {
    const { data } = await api('/api/reservas');
    $('t-reservas').innerHTML = tabla(data, [
      { t: 'Celda', k: 'celda' }, ...(PERSONAL ? [{ t: 'Clienta', k: 'clienta' }] : []),
      { t: 'Fecha', k: 'fecha_reserva' }, { t: 'Estado', f: (r) => insignia(r.estado) },
      ...(!PERSONAL ? [{ t: 'Tiempo de reserva', f: (r) => r.estado === 'vencida'
        ? '<span class="reserva-tiempo reserva-tiempo--vencido">Tiempo cumplido</span>'
        : ['pendiente', 'confirmada'].includes(r.estado) && r.reserva_slot
          ? `<span class="reserva-tiempo" data-reserva-tiempo data-reserva-slot="${esc(r.reserva_slot)}">Calculando…</span>`
          : '—' }] : []),
      { t: '', f: (r) => ['cancelada', 'cumplida', 'vencida'].includes(r.estado) ? '' :
        `<div class="acciones">${PERSONAL && r.estado === 'pendiente' ? btn('Confirmar', 'reserva', r.id, 'data-estado="confirmada"') : ''}${btn('Cancelar', 'reserva', r.id, 'data-estado="cancelada"', 'btn--outline')}</div>` }]);
    actualizarTiemposReservas();
  },
  async vehiculos() {
    const { data } = await api('/api/vehiculos');
    $('t-vehiculos').innerHTML = data.length ? data.map((vehiculo) => {
      const placa = String(vehiculo.placa || '').toLocaleUpperCase();
      const tipo = ({ auto: 'Auto', moto: 'Moto', bicicleta: 'Bicicleta' })[vehiculo.tipo] || limpio(vehiculo.tipo);
      const marcaModelo = [vehiculo.marca, vehiculo.modelo].filter(Boolean).join(' ') || 'Sin marca o modelo';
      const propietaria = PERSONAL && vehiculo.propietaria
        ? `<span class="pv-vehiculo__dato"><small>Propietaria</small>${esc(vehiculo.propietaria)}</span>` : '';
      return `<article class="pv-vehiculo">
        <div class="pv-vehiculo__principal">
          <strong class="pv-vehiculo__placa" aria-label="Placa colombiana ${esc(placa)}">${esc(placa)}</strong>
          <div class="pv-vehiculo__detalles">
            <span class="pv-vehiculo__dato"><small>Marca y modelo</small>${esc(marcaModelo)}</span>
            <span class="pv-vehiculo__dato"><small>Color</small>${esc(vehiculo.color || 'Sin especificar')}</span>
            ${propietaria}
          </div>
        </div>
        <div class="pv-vehiculo__etiquetas">
          <span class="pv-vehiculo__tipo pv-vehiculo__tipo--${esc(vehiculo.tipo)}">${esc(tipo)}</span>
          <span class="pv-vehiculo__estado">Registrado</span>
        </div>
      </article>`;
    }).join('') : '<p class="nota">No hay vehículos registrados.</p>';
  },
  async accesos() {
    const { data } = await api('/api/accesos?abiertos=1');
    accesosAbiertos = data;
    $('t-accesos').innerHTML = data.length ? data.map((acceso) => {
      const tipo = ({ auto: 'Auto', moto: 'Moto', bicicleta: 'Bicicleta' })[acceso.tipo] || limpio(acceso.tipo);
      return `<article class="acceso-fila" data-hora-entrada="${esc(acceso.hora_entrada)}">
        <div class="acceso-fila__vehiculo">
          <strong>${esc(acceso.placa)}</strong>
          <span class="vehiculo-chip vehiculo-chip--${esc(acceso.tipo)}">${tipo}</span>
        </div>
        <span class="acceso-fila__dato"><small>Celda</small>${esc(acceso.celda)}</span>
        <span class="acceso-fila__dato"><small>Entrada</small>${esc(acceso.hora_entrada)}</span>
        <span class="acceso-fila__permanencia" data-cronometro data-hora-entrada="${esc(acceso.hora_entrada)}"
          role="timer" aria-label="Tiempo de permanencia">Calculando…</span>
      </article>`;
    }).join('') : '<p class="nota">No hay vehículos dentro del parqueadero.</p>';
    actualizarCronometros();
    if (accesoConsultado) {
      accesoConsultado = data.find((acceso) => normalizarPlacaUI(acceso.placa) === normalizarPlacaUI(accesoConsultado.placa)) || null;
      if (!accesoConsultado) aplicarAccionesAcceso();
    }
  },
  async clientas() {
    try {
      const [{ data }] = await Promise.all([api('/api/usuarios'), cargarCatalogosCuentas()]);
      cuentasActuales = data;
      renderCuentas();
    } catch (error) {
      const estado = $('estadoCuentas');
      if (estado) {
        estado.textContent = `No fue posible cargar las cuentas: ${error.message}`;
        estado.className = 'msg msg--error';
      }
      throw error;
    }
  },
  async roles() {
    const [rolesResp, permisosResp] = await Promise.all([api('/api/roles'), api('/api/permisos')]);
    const permisos = permisosResp.data;
    const grupos = gruposPermisos.map((grupo) => ({
      nombre: grupo.nombre,
      permisos: permisos.filter((permiso) => grupo.permisos.includes(permiso.nombre))
    }));
    const permisosAgrupados = new Set(gruposPermisos.flatMap((grupo) => grupo.permisos));
    const otros = permisos.filter((permiso) => !permisosAgrupados.has(permiso.nombre));
    if (otros.length) grupos.push({ nombre: 'Otros', permisos: otros });
    $('t-roles').innerHTML = grupos.map((grupo) => `<details class="permisos-grupo" open>
      <summary aria-expanded="true">${esc(grupo.nombre)}<span>${grupo.permisos.length} ${grupo.permisos.length === 1 ? 'permiso' : 'permisos'}</span></summary>
      ${grupo.permisos.length ? `<div class="permisos-matriz__scroll">
        <table class="permisos-matriz">
          <thead><tr><th scope="col">Permiso</th>${rolesResp.data.map((rol) =>
            `<th scope="col" data-rol-col data-rol-nombre="${esc(`${rol.nombre} ${rolVisible(rol.nombre)}`.toLocaleLowerCase())}">${esc(rolVisible(rol.nombre))}</th>`).join('')}</tr></thead>
          <tbody>${grupo.permisos.map((permiso) => `<tr data-permiso-row data-permiso-busqueda="${esc(`${permiso.nombre} ${permiso.descripcion || ''}`.toLocaleLowerCase())}">
            <th scope="row"><strong>${esc(permiso.descripcion || limpio(permiso.nombre))}</strong><small>${esc(permiso.nombre)}</small></th>
            ${rolesResp.data.map((rol) => {
              const asignado = rol.permisos.includes(permiso.nombre);
              const obligatorio = rol.nombre === 'administradora' &&
                ['gestionar_clientas', 'ver_reportes'].includes(permiso.nombre);
              return `<td data-rol="${esc(rolVisible(rol.nombre))}" data-rol-col data-rol-nombre="${esc(`${rol.nombre} ${rolVisible(rol.nombre)}`.toLocaleLowerCase())}">
                <label class="permiso-toggle">
                  <input type="checkbox" role="switch" data-permiso-toggle data-rol-id="${esc(rol.id)}"
                    data-rol-nombre="${esc(rol.nombre)}" data-permiso-id="${esc(permiso.id)}"
                    aria-label="${esc(`${rolVisible(rol.nombre)}: ${permiso.nombre}`)}"
                    ${asignado ? 'checked' : ''} ${obligatorio && asignado ? 'disabled' : ''}>
                  <span aria-hidden="true"></span>
                </label>
              </td>`;
            }).join('')}
          </tr>`).join('')}</tbody>
        </table>
      </div>` : '<p class="nota permisos-grupo__vacio">No hay permisos activos en esta categoría.</p>'}
    </details>`).join('') || '<p class="nota">No hay roles ni permisos configurados.</p>';

    const ROLES_BASE = ['administradora', 'operadora', 'clienta'];
    $('t-roles-admin').innerHTML = rolesResp.data.map((rol) => {
      const base = ROLES_BASE.includes(rol.nombre);
      const activo = rol.estado === 'activo';
      return `<article class="permiso-descripcion" data-rol-item data-rol-nombre="${esc(`${rol.nombre} ${rolVisible(rol.nombre)}`.toLocaleLowerCase())}">
        <h3>${esc(rolVisible(rol.nombre))} ${insignia(rol.estado)}</h3>
        ${base ? '<p class="nota">Rol base del sistema: no se puede renombrar ni desactivar.</p>'
          : `<form class="form" data-api="/api/roles/${esc(rol.id)}" data-method="PUT" data-reload="roles">
            <label>Nombre
              <input type="text" name="nombre" value="${esc(rol.nombre)}" minlength="2" maxlength="50" required>
            </label>
            <button class="btn btn--outline" type="submit">Guardar nombre</button>
            <p class="msg" role="status"></p>
          </form>
          <div class="acciones">${btn(activo ? 'Desactivar' : 'Activar', 'rol-estado', rol.id,
            `data-estado="${activo ? 'inactivo' : 'activo'}"`, 'btn--outline')}</div>`}
      </article>`;
    }).join('') || '<p class="nota">No hay roles registrados.</p>';

    $('t-permisos').innerHTML = permisos.map((permiso) => `<article class="permiso-descripcion">
      <h3>${esc(permiso.nombre)}</h3>
      <form class="form" data-api="/api/permisos/${esc(permiso.id)}" data-method="PUT" data-reload="roles">
        <label>Descripción
          <textarea name="descripcion" rows="3" maxlength="255" required>${esc(permiso.descripcion || '')}</textarea>
        </label>
        <button class="btn btn--outline" type="submit">Guardar descripción</button>
        <p class="msg" role="status"></p>
      </form>
    </article>`).join('') || '<p class="nota">No hay permisos configurados.</p>';
    document.querySelectorAll('.permisos-grupo').forEach((grupo) => {
      grupo.addEventListener('toggle', () => {
        grupo.querySelector('summary').setAttribute('aria-expanded', String(grupo.open));
      });
    });
    filtrarPermisos();
  },
  async alertas() {
    const { data } = await api('/api/alertas');
    $('t-alertas').innerHTML = tabla(data, [
      { t: 'Fecha', k: 'fecha' }, { t: 'Tipo', f: (a) => insignia(a.tipo === 'panico' ? 'alta' : 'media') + ' ' + esc(a.tipo) },
      { t: 'Clienta', k: 'clienta' }, { t: 'Teléfono', k: 'telefono' }, { t: 'Celda', k: 'celda' },
      { t: 'Estado', f: (a) => a.atendida ? insignia('atendida') + ' ' + esc(a.atendida_por || '') : insignia('pendiente') },
      { t: '', f: (a) => a.atendida ? '' : btn('Atender', 'atender', a.id) }]);
  },
  async acomp() {
    const { data } = await api('/api/acompanamientos');
    $('t-acomp').innerHTML = tabla(data, [
      { t: 'Fecha', k: 'fecha' }, ...(PERSONAL ? [{ t: 'Clienta', k: 'clienta' }] : []),
      { t: 'Destino', f: (s) => limpio(s.destino) }, { t: 'Estado', f: (s) => insignia(s.estado) }, { t: 'Asignada a', k: 'asignada_a' },
      { t: '', f: (s) => ['completada', 'cancelada'].includes(s.estado) ? '' :
        `<div class="acciones">${PERSONAL ? (s.estado === 'pendiente' ? btn('Voy en camino', 'acomp', s.id, 'data-estado="en_camino"') : btn('Completar', 'acomp', s.id, 'data-estado="completada"')) : ''}${btn('Cancelar', 'acomp', s.id, 'data-estado="cancelada"', 'btn--outline')}</div>` }]);
  },
  async contactos() {
    const { data } = await api('/api/contactos-emergencia');
    $('t-contactos').innerHTML = tabla(data, [{ t: 'Nombre', k: 'nombre' }, { t: 'Teléfono', k: 'telefono' }, { t: 'Parentesco', k: 'parentesco' },
      { t: '', f: (c) => btn('Eliminar', 'contacto', c.id, '', 'btn--outline') }]);
  },
  async incidencias() {
    const { data } = await api('/api/incidentes');
    $('t-incidencias').innerHTML = tabla(data, [
      { t: 'Código', k: 'codigo' }, ...(PERSONAL ? [{ t: 'Clienta', k: 'clienta' }, { t: 'Placa', k: 'placa' }] : []),
      { t: 'Tipo', f: (i) => limpio(i.tipo) }, { t: 'Gravedad', f: (i) => insignia(i.severidad) }, { t: 'Estado', f: (i) => insignia(i.estado) },
      { t: 'Descripción', k: 'descripcion' }, { t: 'Fecha', k: 'fecha' },
      ...(PERSONAL ? [{ t: '', f: (i) => i.estado === 'cerrado' ? '' :
        `<div class="acciones">${i.estado === 'abierto' ? btn('Revisar', 'incidente', i.codigo, 'data-estado="en_revision"') : ''}${btn('Cerrar', 'incidente', i.codigo, 'data-estado="cerrado"', 'btn--outline')}</div>` }] : [])]);
  },
  async pico() {
    const { data } = await api('/api/restricciones');
    $('t-pico').innerHTML = tabla(data, [{ t: 'Día', f: (r) => DIAS[r.dia_semana] }, { t: 'Últimos dígitos', k: 'digitos' },
      { t: '', f: (r) => btn('Eliminar', 'pico', r.id, '', 'btn--outline') }]);
  },
  async notificaciones() {
    const { data } = await api('/api/notificaciones');
    $('t-notificaciones').innerHTML = tabla(data, [{ t: 'Fecha', k: 'fecha' }, {
      t: 'Mensaje',
      f: (notificacion) => {
        const mensaje = String(notificacion.mensaje || '');
        const url = mensaje.match(/https:\/\/maps\.google\.com\/\?q=-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?/);
        const contenido = esc(mensaje);
        return url ? contenido.replace(esc(url[0]),
          `<a href="${esc(url[0])}" target="_blank" rel="noopener noreferrer">Ver ubicación</a>`) : contenido;
      }
    },
      { t: '', f: (n) => n.leido ? 'Leída' : btn('Marcar leída', 'leida', n.id) }]);
  },
  async resumen() {
    const estado = $('estadoResumen');
    const contenido = $('resumenContenido');
    estado.textContent = 'Cargando indicadores y actividad…';
    estado.className = 'msg';
    contenido.hidden = true;
    try {
      const hoy = fechaLocalHoy();
      const rango = `?desde=${hoy}&hasta=${hoy}`;
      const [espacios, entradas, salidas, horas, celdas, vehiculos] = await Promise.all([
        api('/api/espacios'),
        api(`/api/reportes/entradas${rango}`),
        api(`/api/reportes/salidas${rango}`),
        api('/api/reportes/horas-pico'),
        api('/api/reportes/celdas-mas-usadas'),
        api('/api/reportes/vehiculos-frecuentes')
      ]);
      const conteo = { disponible: 0, ocupado: 0, reservado: 0, mantenimiento: 0 };
      espacios.data.forEach((espacio) => {
        if (Object.prototype.hasOwnProperty.call(conteo, espacio.estado)) conteo[espacio.estado] += 1;
      });
      const total = espacios.data.length;
      const porcentaje = (cantidad) => total ? Math.min(100, cantidad / total * 100) : 0;
      $('indicadorOcupacion').textContent = `${conteo.ocupado}/${total}`;
      $('indicadorEntradas').textContent = entradas.data.length.toLocaleString('es-CO');
      $('indicadorSalidas').textContent = salidas.data.length.toLocaleString('es-CO');
      $('indicadorDisponibles').textContent = conteo.disponible.toLocaleString('es-CO');
      $('resumenTextoOcupacion').textContent = `${conteo.ocupado} de ${total} celdas ocupadas`;
      $('barraOcupacion').innerHTML = [
        ['disponible', conteo.disponible],
        ['ocupado', conteo.ocupado],
        ['reservado', conteo.reservado],
        ['mantenimiento', conteo.mantenimiento]
      ].map(([estadoCelda, cantidad]) => `<span class="resumen-ocupacion__segmento resumen-ocupacion__segmento--${estadoCelda}"
        style="width:${porcentaje(cantidad).toFixed(2)}%" aria-hidden="true"></span>`).join('');
      $('barraOcupacion').setAttribute('aria-label',
        `Celdas: ${conteo.disponible} disponibles, ${conteo.ocupado} ocupadas, ${conteo.reservado} reservadas y ${conteo.mantenimiento} en mantenimiento`);
      $('graficoHorasPico').innerHTML = graficoHorasPico(horas.data);
      $('listaCeldasUsadas').innerHTML = listaProporcional(
        celdas.data,
        (fila) => `${fila.codigo}${fila.zona ? ` · ${limpio(fila.zona)}` : ''}`,
        'usos',
        (fila) => `${Number(fila.usos) || 0} usos`
      );
      $('listaVehiculosFrecuentes').innerHTML = listaProporcional(
        vehiculos.data,
        (fila) => `${fila.placa}${fila.tipo ? ` · ${limpio(fila.tipo)}` : ''}`,
        'visitas',
        (fila) => `${Number(fila.visitas) || 0} visitas`
      );
      contenido.hidden = false;
      estado.textContent = '';
    } catch (error) {
      estado.textContent = `No fue posible cargar el resumen: ${error.message}`;
      estado.className = 'msg msg--error';
      throw error;
    }
  },
  async reporte() {
    const reporte = $('selReporte').value;
    const estado = $('estadoReporte');
    estado.textContent = 'Consultando reporte…';
    estado.className = 'msg';
    $('tituloReporte').hidden = true;
    $('btnImprimirReporte').disabled = true;
    $('btnDescargarCsv').disabled = true;
    const { data } = await api(`/api/reportes/${reporte}`);
    ultimoReporte = { nombre: reporte, datos: data };
    const opcion = [...$('selReporte').options].find((item) => item.value === reporte);
    $('tituloReporte').textContent = opcion ? opcion.textContent : 'Reporte';
    $('tituloReporte').hidden = false;
    $('btnImprimirReporte').disabled = false;
    $('btnDescargarCsv').disabled = data.length === 0;
    estado.textContent = `${data.length.toLocaleString('es-CO')} registros`;
    $('t-reporte').innerHTML = tabla(data, Object.keys(data[0] || {}).map((k) => ({ t: esc(k.replace(/_/g, ' ')), k })), { apilada: true });
  }
};

const porPestana = {
  celdas: ['celdas'], agendar: ['celdas', 'reservas'], vehiculos: ['vehiculos'], seguridad: ['acomp', 'contactos', 'incidencias'],
  reservas: ['reservas'], accesos: ['accesos'], clientas: ['clientas'], roles: ['roles'], alertas: ['alertas', 'acomp'], incidencias: ['incidencias'],
  pico: ['pico'], resumen: ['resumen'], notificaciones: ['notificaciones']
};
function ejecutar(nombre) {
  const panel = document.querySelector('.panel-shell');
  if (nombre === 'celdas' && panel && panel.dataset.canViewCells === 'false') return;
  const destino = nombre === 'celdas' ? $('celdas') : nombre === 'resumen' ? $('resumenContenido') : $('t-' + nombre);
  if (cargadores[nombre] && destino) cargadores[nombre]().catch((e) => console.error(nombre, e));
}
document.addEventListener('recargar', (e) => {
  if (e.detail !== 'accesos' || !accesoSubmitPendiente) return ejecutar(e.detail);
  const pendiente = accesoSubmitPendiente;
  accesoSubmitPendiente = null;
  cargadores.accesos().then(() => {
    placaUltimaVerificada = pendiente.placa;
    if (pendiente.tipo === 'entrada') {
      accesoConsultado = accesosAbiertos.find((acceso) => normalizarPlacaUI(acceso.placa) === pendiente.placa) || null;
      establecerPasoAcceso(accesoConsultado ? 'permanencia' : 'entrada');
      $('estadoVerificacion').textContent = accesoConsultado
        ? `${pendiente.placa}: entrada registrada. Inicia la permanencia.`
        : 'La entrada se registró, pero no se pudo actualizar su permanencia.';
    } else {
      accesoConsultado = null;
      establecerPasoAcceso('salida');
      $('estadoVerificacion').textContent = `${pendiente.placa}: salida registrada.`;
    }
    $('estadoVerificacion').className = 'msg msg--ok';
    aplicarAccionesAcceso();
  }).catch((error) => {
    $('estadoVerificacion').textContent = `La operación se registró, pero no se pudo actualizar la lista: ${error.message}`;
    $('estadoVerificacion').className = 'msg msg--error';
  });
});
document.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-filtro-celda]');
  if (!chip) return;
  const propiedad = chip.dataset.filtroCelda;
  if (propiedad === 'estado') filtroEstadoCelda = chip.dataset.valor;
  if (propiedad === 'zona') filtroZonaCelda = chip.dataset.valor;
  actualizarResumenCeldas();
  pintarMapaCeldas();
});
if ($('fPiso')) $('fPiso').addEventListener('change', pintarMapaCeldas);

const formConsultarAcceso = $('formConsultarAcceso');
if (formConsultarAcceso) formConsultarAcceso.addEventListener('submit', async (e) => {
  e.preventDefault();
  const boton = formConsultarAcceso.querySelector('button[type="submit"]');
  boton.disabled = true;
  try {
    await consultarAcceso($('placaSeguimiento').value);
  } catch (error) {
    $('estadoVerificacion').textContent = `No fue posible consultar la placa: ${error.message}`;
    $('estadoVerificacion').className = 'msg msg--error';
  } finally {
    boton.disabled = false;
  }
});

document.addEventListener('input', (e) => {
  if (['placaSeguimiento', 'placaEntrada', 'placaSalida'].includes(e.target.id)) {
    e.target.value = e.target.value.toUpperCase();
  }
});
const formSalida = $('formSalida');
if (formSalida) {
  formSalida.elements.tarifa_plana.addEventListener('change', () => {
    try { actualizarEstimacionSalida(); } catch (error) {
      const mensaje = formSalida.querySelector('.msg');
      mensaje.textContent = error.message;
      mensaje.className = 'msg msg--error';
    }
  });
  $('placaSalida').addEventListener('change', async () => {
    const placa = normalizarPlacaUI($('placaSalida').value);
    if (!placa || (accesoConsultado && placa === normalizarPlacaUI(accesoConsultado.placa))) return;
    try {
      await consultarAcceso(placa);
      actualizarEstimacionSalida();
    } catch (error) {
      const mensaje = formSalida.querySelector('.msg');
      mensaje.textContent = `No fue posible calcular la tarifa: ${error.message}`;
      mensaje.className = 'msg msg--error';
    }
  });
}

document.addEventListener('submit', (e) => {
  const form = e.target.closest('#formEntrada, #formSalida');
  if (!form) return;
  const placa = normalizarPlacaUI(form.elements.placa.value);
  if (form.id === 'formSalida' &&
      (!accesoConsultado || normalizarPlacaUI(accesoConsultado.placa) !== placa || $('estimacionSalida').hidden)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    const mensaje = form.querySelector('.msg');
    mensaje.textContent = 'Consulta una placa con entrada abierta y verifica la tarifa estimada antes de registrar la salida.';
    mensaje.className = 'msg msg--error';
    $('placaSalida').focus();
    return;
  }
  accesoSubmitPendiente = { tipo: form.id === 'formEntrada' ? 'entrada' : 'salida', placa };
}, true);

setInterval(() => {
  actualizarCronometros();
  actualizarTiemposReservas();
  if (formSalida && !formSalida.closest('.modal').hidden) {
    try { actualizarEstimacionSalida(); } catch (error) {
      const mensaje = formSalida.querySelector('.msg');
      mensaje.textContent = error.message;
      mensaje.className = 'msg msg--error';
    }
  }
}, 60000);

function filtrarPermisos() {
  const filtro = $('buscarRol');
  if (!filtro || !$('t-roles')) return;
  const consulta = filtro.value.trim().toLocaleLowerCase();
  document.querySelectorAll('#t-roles-admin [data-rol-item]').forEach((rol) => {
    rol.hidden = !!consulta && !rol.dataset.rolNombre.includes(consulta);
  });
  const columnasRol = [...document.querySelectorAll('#t-roles [data-rol-col]')];
  const rolesCoincidentes = columnasRol.filter((columna) => columna.matches('th') &&
    columna.dataset.rolNombre.includes(consulta));
  const filtraRol = !!consulta && rolesCoincidentes.length > 0;
  columnasRol.forEach((columna) => {
    columna.hidden = filtraRol && !columna.dataset.rolNombre.includes(consulta);
  });
  document.querySelectorAll('#t-roles .permisos-grupo').forEach((grupo) => {
    let coincidencias = 0;
    grupo.querySelectorAll('[data-permiso-row]').forEach((fila) => {
      const coincide = filtraRol || fila.dataset.permisoBusqueda.includes(consulta);
      fila.hidden = !coincide;
      if (coincide) coincidencias += 1;
    });
    grupo.hidden = !!consulta && !coincidencias;
  });
}
if ($('buscarRol')) $('buscarRol').addEventListener('input', filtrarPermisos);

async function guardarPermisosMatriz(cambio) {
  const rolId = cambio.dataset.rolId;
  const toggles = [...document.querySelectorAll('#t-roles [data-permiso-toggle]')]
    .filter((toggle) => toggle.dataset.rolId === rolId);
  const deshabilitados = toggles.map((toggle) => toggle.disabled);
  const mensaje = $('estadoPermisos');
  toggles.forEach((toggle) => { toggle.disabled = true; });
  mensaje.textContent = 'Guardando cambios…';
  mensaje.className = 'msg';
  try {
    const permisos = toggles.filter((toggle) => toggle.checked).map((toggle) => Number(toggle.dataset.permisoId));
    const respuesta = await api(`/api/roles/${rolId}/permisos`, 'PUT', { permisos });
    mensaje.textContent = respuesta.mensaje || `Permisos de ${rolVisible(cambio.dataset.rolNombre)} guardados.`;
    mensaje.className = 'msg msg--ok';
  } catch (error) {
    cambio.checked = !cambio.checked;
    mensaje.textContent = error.message;
    mensaje.className = 'msg msg--error';
  } finally {
    toggles.forEach((toggle, indice) => { toggle.disabled = deshabilitados[indice]; });
  }
}

document.addEventListener('change', async (e) => {
  const formCuenta = e.target.closest('#modalClienta form[data-api="/api/usuarios"], #formEditarCuenta');
  if (formCuenta && e.target.matches('[data-cuenta-rol]')) {
    aplicarRolCuenta(formCuenta, true);
    return;
  }
  if (formCuenta && e.target.matches('[data-cargo-id]')) {
    sugerirPermisosPorCargos(formCuenta);
    actualizarBotonCargos(formCuenta);
    return;
  }
  if (formCuenta && e.target.matches('[data-permiso-grupo]')) {
    actualizarListasCuenta(formCuenta);
    return;
  }
  const toggle = e.target.closest('[data-permiso-toggle]');
  if (toggle) {
    await guardarPermisosMatriz(toggle);
    return;
  }
  const select = e.target.closest('[data-cambiar-estado]');
  if (!select) return;
  const { id, estadoActual } = select.dataset;
  const estado = select.value;
  if (estado === estadoActual) return;
  if (!confirm(`¿Confirmas cambiar el estado de esta cuenta a "${estado}"?`)) {
    select.value = estadoActual;
    return;
  }
  select.disabled = true;
  try {
    await api(`/api/usuarios/${id}/estado`, 'PATCH', { estado });
    ejecutar('clientas');
  } catch (err) {
    select.value = estadoActual;
    alert(err.message);
  } finally {
    select.disabled = false;
  }
});

document.addEventListener('click', (e) => {
  const todos = e.target.closest('[data-seleccionar-cargos]');
  if (todos) {
    const form = todos.closest('form');
    const opciones = [...form.querySelectorAll('[data-cargo-id]')];
    const seleccionar = opciones.some((opcion) => !opcion.checked);
    opciones.forEach((opcion) => { opcion.checked = seleccionar; });
    sugerirPermisosPorCargos(form);
    actualizarListasCuenta(form);
    actualizarBotonCargos(form);
    return;
  }
  const abrirRegistro = e.target.closest('[data-modal-abrir="modalClienta"]');
  if (abrirRegistro) {
    const form = document.querySelector('#modalClienta form[data-api="/api/usuarios"]');
    if (form) {
      form.reset();
      const mensaje = form.querySelector('.msg');
      mensaje.textContent = '';
      mensaje.className = 'msg';
      const botonEnviar = form.querySelector('button[type="submit"]');
      if (catalogosCuentas) {
        aplicarRolCuenta(form, true);
        form.querySelector('[data-seleccionar-cargos]').textContent = 'Seleccionar todos';
      } else {
        form.elements.rol.disabled = true;
        if (botonEnviar) botonEnviar.disabled = true;
        cargarCatalogosCuentas().catch((error) => {
          mensaje.textContent = `No fue posible cargar cargos y permisos: ${error.message}`;
          mensaje.className = 'msg msg--error';
        }).finally(() => {
          form.elements.rol.disabled = false;
          if (botonEnviar) botonEnviar.disabled = false;
        });
      }
    }
  }
});

document.addEventListener('submit', (e) => {
  const form = e.target.closest('#modalClienta form[data-api="/api/usuarios"], #formEditarCuenta');
  if (form) actualizarListasCuenta(form);
}, true);

document.addEventListener('reset', (e) => {
  const form = e.target.closest('#modalClienta form[data-api="/api/usuarios"], #formEditarCuenta');
  if (!form) return;
  setTimeout(() => {
    aplicarRolCuenta(form, true);
    const todos = form.querySelector('[data-seleccionar-cargos]');
    if (todos) todos.textContent = 'Seleccionar todos';
  }, 0);
});

document.addEventListener('click', (e) => {
  const boton = e.target.closest('[data-filtro-cuenta]');
  if (!boton) return;
  const { filtroCuenta, valor } = boton.dataset;
  filtrosCuentas[filtroCuenta] = valor;
  document.querySelectorAll(`[data-filtro-cuenta="${filtroCuenta}"]`).forEach((opcion) => {
    const seleccionada = opcion === boton;
    opcion.classList.toggle('activo', seleccionada);
    opcion.setAttribute('aria-pressed', String(seleccionada));
  });
  renderCuentas();
});
if ($('buscarCuenta')) $('buscarCuenta').addEventListener('input', renderCuentas);

// ---------- Acciones de los botones ----------
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-accion]');
  if (!b) return;
  const { accion, id, estado, destino } = b.dataset;
  try {
    if (accion === 'crear-celda') {
      const form = $('formCelda');
      form.reset();
      form.dataset.api = '/api/espacios';
      delete form.dataset.method;
      form.querySelector('button[type=submit]').textContent = 'Crear celda';
      $('modalCelda-titulo').textContent = 'Registrar celda';
      const msg = form.querySelector('.msg');
      msg.textContent = '';
      msg.className = 'msg';
      abrirModal('modalCelda');
    }
    if (accion === 'editar-celda') {
      if (modalAbierto && modalAbierto.id === 'modalDetalleCelda') cerrarModal();
      const form = $('formCelda');
      form.dataset.api = `/api/espacios/${id}`;
      form.dataset.method = 'PUT';
      ['codigo', 'tipo', 'zona', 'piso', 'nivel'].forEach((campo) => {
        form.elements[campo].value = b.dataset[campo];
      });
      form.querySelector('button[type=submit]').textContent = 'Guardar cambios';
      $('modalCelda-titulo').textContent = 'Editar celda';
      const msg = form.querySelector('.msg');
      msg.textContent = '';
      msg.className = 'msg';
      abrirModal('modalCelda');
    }
    if (accion === 'detalle-celda') {
      $('detalleCeldaCodigo').textContent = b.dataset.codigo;
      $('detalleCeldaTipo').textContent = limpio(b.dataset.tipo);
      $('detalleCeldaZona').textContent = zonasVisibles[b.dataset.zona] || limpio(b.dataset.zona);
      $('detalleCeldaPiso').textContent = b.dataset.piso;
      $('detalleCeldaNivel').textContent = b.dataset.nivel;
      $('detalleCeldaEstado').textContent = limpio(b.dataset.estado);
      if (ROL === 'administradora') {
        const botonEditar = $('btnEditarCeldaDetalle');
        ['codigo', 'tipo', 'zona', 'piso', 'nivel'].forEach((campo) => {
          botonEditar.dataset[campo] = b.dataset[campo];
        });
        botonEditar.dataset.id = id;
        const botonEstado = $('btnEstadoCeldaDetalle');
        botonEstado.dataset.id = id;
        botonEstado.dataset.estado = b.dataset.estado === 'mantenimiento' ? 'disponible' : 'mantenimiento';
        botonEstado.hidden = !['disponible', 'mantenimiento'].includes(b.dataset.estado);
        botonEstado.textContent = b.dataset.estado === 'mantenimiento' ? 'Marcar disponible' : 'Poner en mantenimiento';
        $('estadoCeldaDetalle').textContent = '';
        $('estadoCeldaDetalle').className = 'msg';
      }
      const botonAgendar = $('btnAgendarCelda');
      if (botonAgendar) {
        botonAgendar.hidden = ROL !== 'clienta' || b.dataset.estado !== 'disponible';
        botonAgendar.dataset.id = id;
      }
      abrirModal('modalDetalleCelda');
    }
    if (accion === 'cambiar-estado-celda') {
      await api(`/api/espacios/${id}/estado`, 'PATCH', { estado });
      $('detalleCeldaEstado').textContent = limpio(estado);
      $('estadoCeldaDetalle').textContent = `Estado actualizado: ${limpio(estado)}`;
      $('estadoCeldaDetalle').className = 'msg msg--ok';
      const botonEstado = $('btnEstadoCeldaDetalle');
      botonEstado.dataset.estado = estado === 'mantenimiento' ? 'disponible' : 'mantenimiento';
      botonEstado.textContent = estado === 'mantenimiento' ? 'Marcar disponible' : 'Poner en mantenimiento';
      await cargadores.celdas();
    }
    if (accion === 'agendar-celda') {
      const sel = $('selCelda');
      if (!sel) return;
      cerrarModal();
      activarPestana('agendar', false);
      sel.value = id;
      sel.focus();
    }
    if (accion === 'editar-cuenta') {
      const { data } = await api(`/api/usuarios/${id}`);
      const form = $('formEditarCuenta');
      if (!catalogosCuentas) await cargarCatalogosCuentas();
      pintarConfiguracionCuenta(form);
      form.dataset.api = `/api/usuarios/${id}`;
      ['tipo_documento', 'documento', 'nombre', 'telefono', 'correo'].forEach((campo) => {
        form.elements[campo].value = data[campo] || '';
      });
      form.elements.rol.value = data.rol;
      form.elements.foto.value = data.foto || '';
      form.querySelectorAll('[data-cargo-id]').forEach((checkbox) => {
        checkbox.checked = (data.cargos || []).some((cargo) => Number(cargo.id_cargo) === Number(checkbox.dataset.cargoId));
      });
      establecerPermisosCuenta(form, data.permisos || []);
      aplicarRolCuenta(form, false);
      form.elements.contrasena.value = '';
      form.elements.contrasena_confirmacion.value = '';
      const msg = form.querySelector('.msg');
      msg.textContent = '';
      msg.className = 'msg';
      abrirModal('modalEditarCuenta');
    }
    if (accion === 'reserva') { await api(`/api/reservas/${id}/estado`, 'PATCH', { estado }); ejecutar('reservas'); ejecutar('celdas'); }
    if (accion === 'clienta') { await api(`/api/usuarios/${id}/estado`, 'PATCH', { estado }); ejecutar('clientas'); }
    if (accion === 'verificar') { await api(`/api/usuarios/${id}/verificar`, 'PATCH'); ejecutar('clientas'); }
    if (accion === 'pico') { await api(`/api/restricciones/${id}`, 'DELETE'); ejecutar('pico'); }
    if (accion === 'leida') { await api(`/api/notificaciones/${id}/leida`, 'PATCH'); ejecutar('notificaciones'); }
    if (accion === 'atender') { await api(`/api/alertas/${id}/atender`, 'PATCH'); ejecutar('alertas'); }
    if (accion === 'acomp') { await api(`/api/acompanamientos/${id}`, 'PATCH', { estado }); ejecutar('acomp'); }
    if (accion === 'incidente') { await api(`/api/incidentes/${id}/estado`, 'PATCH', { estado }); ejecutar('incidencias'); }
    if (accion === 'rol-estado') {
      if (estado === 'inactivo' && !confirm('¿Desactivar este rol? Las cuentas con este rol no podrán iniciar sesión.')) return;
      await api(`/api/roles/${id}/estado`, 'PATCH', { estado });
      ejecutar('roles');
    }
    if (accion === 'contacto') { await api(`/api/contactos-emergencia/${id}`, 'DELETE'); ejecutar('contactos'); }
    if (accion === 'panico') {
      if (!confirm('¿Enviar una alerta de ayuda con tu ubicación al personal de seguridad?')) return;
      const mensaje = b.parentElement.querySelector('.msg');
      b.disabled = true;
      mensaje.textContent = 'Obteniendo tu ubicación…';
      mensaje.className = 'msg';
      try {
        const ubicacion = await obtenerUbicacionActual();
        const r = await api('/api/alertas', 'POST', { tipo: 'panico', ...ubicacion });
        mensaje.textContent = r.mensaje;
        mensaje.className = 'msg msg--ok';
      } catch (error) {
        mensaje.textContent = error.message;
        mensaje.className = 'msg msg--error';
      } finally {
        b.disabled = false;
      }
    }
    if (accion === 'acomp-pedir') {
      const r = await api('/api/acompanamientos', 'POST', { destino });
      $('msgAcomp').textContent = r.mensaje; $('msgAcomp').className = 'msg msg--ok'; ejecutar('acomp');
    }
  } catch (err) { alert(err.message); }
});

// ---------- Reportes ----------
const btnRep = $('btnReporte');
const selReporte = $('selReporte');
const categoriaReporte = document.querySelector('.reportes-categorias');
function pintarOpcionesReporte(categoria, seleccionado) {
  const panel = $('opcionesReporte');
  if (!panel) return;
  const botonCategoria = document.querySelector(`[data-categoria-reporte="${categoria}"]`);
  document.querySelectorAll('[data-categoria-reporte]').forEach((boton) => {
    const activa = boton === botonCategoria;
    boton.classList.toggle('activo', activa);
    boton.setAttribute('aria-selected', String(activa));
    boton.tabIndex = activa ? 0 : -1;
  });
  panel.setAttribute('aria-labelledby', botonCategoria ? botonCategoria.id : '');
  const reportes = REPORTES_POR_CATEGORIA[categoria] || [];
  panel.innerHTML = reportes.map((nombre) => {
    const opcion = [...selReporte.options].find((item) => item.value === nombre);
    if (!opcion) return '';
    return `<button type="button" class="reporte-opcion${nombre === seleccionado ? ' activo' : ''}"
      data-reporte-opcion="${nombre}" aria-pressed="${String(nombre === seleccionado)}">${esc(opcion.textContent)}</button>`;
  }).join('');
}
function categoriaDeReporte(nombre) {
  return Object.keys(REPORTES_POR_CATEGORIA).find((categoria) => REPORTES_POR_CATEGORIA[categoria].includes(nombre)) || 'accesos';
}
if (selReporte && categoriaReporte) {
  selReporte.value = 'entradas';
  pintarOpcionesReporte('accesos', selReporte.value);
  categoriaReporte.addEventListener('click', (evento) => {
    const boton = evento.target.closest('[data-categoria-reporte]');
    if (!boton) return;
    const reportes = REPORTES_POR_CATEGORIA[boton.dataset.categoriaReporte] || [];
    if (reportes.length) selReporte.value = reportes[0];
    pintarOpcionesReporte(boton.dataset.categoriaReporte, selReporte.value);
  });
  categoriaReporte.addEventListener('keydown', (evento) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(evento.key)) return;
    const botones = [...categoriaReporte.querySelectorAll('[role="tab"]')];
    const indice = botones.indexOf(document.activeElement);
    const siguiente = evento.key === 'Home' ? 0 : evento.key === 'End' ? botones.length - 1 :
      (indice + (evento.key === 'ArrowRight' ? 1 : -1) + botones.length) % botones.length;
    evento.preventDefault();
    botones[siguiente].focus();
    botones[siguiente].click();
  });
  $('opcionesReporte').addEventListener('click', (evento) => {
    const opcion = evento.target.closest('[data-reporte-opcion]');
    if (!opcion) return;
    selReporte.value = opcion.dataset.reporteOpcion;
    pintarOpcionesReporte(categoriaDeReporte(selReporte.value), selReporte.value);
  });
  selReporte.addEventListener('change', () => {
    pintarOpcionesReporte(categoriaDeReporte(selReporte.value), selReporte.value);
  });
}
if (btnRep) btnRep.addEventListener('click', () => cargadores.reporte().catch((error) => {
  $('estadoReporte').textContent = `No fue posible consultar el reporte: ${error.message}`;
  $('estadoReporte').className = 'msg msg--error';
  $('t-reporte').textContent = '';
  $('btnImprimirReporte').disabled = true;
  $('btnDescargarCsv').disabled = true;
}));
const btnActualizarResumen = $('btnActualizarResumen');
if (btnActualizarResumen) btnActualizarResumen.addEventListener('click', () => ejecutar('resumen'));
const btnImprimirReporte = $('btnImprimirReporte');
if (btnImprimirReporte) btnImprimirReporte.addEventListener('click', () => window.print());
const btnDescargarCsv = $('btnDescargarCsv');
if (btnDescargarCsv) btnDescargarCsv.addEventListener('click', () => {
  if (!ultimoReporte || !ultimoReporte.datos.length) return;
  const columnas = Object.keys(ultimoReporte.datos[0]);
  const filas = [columnas, ...ultimoReporte.datos.map((fila) => columnas.map((columna) => fila[columna]))];
  const csv = filas.map((fila) => fila.map((valor) => {
    let texto = String(valor ?? '');
    if (/^\s*[=+\-@]/.test(texto)) texto = `'${texto}`;
    return `"${texto.replace(/"/g, '""')}"`;
  }).join(',')).join('\r\n');
  const enlace = document.createElement('a');
  const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }));
  enlace.href = url;
  enlace.download = `reporte-${ultimoReporte.nombre}-${fechaLocalHoy()}.csv`;
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// ---------- Aviso de identidad pendiente (clientas) ----------
if (!PERSONAL) api('/api/auth/perfil').then((r) => { if (!r.data.verificada) $('avisoVerif').hidden = false; }).catch(() => {});

ejecutar('celdas');
if (!PERSONAL) { ejecutar('reservas'); ejecutar('vehiculos'); }
setInterval(() => ejecutar('celdas'), 15000);
