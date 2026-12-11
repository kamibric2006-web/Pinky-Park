# Softpark · Pinky Park — garaje exclusivo para mujeres

Node.js + Express, plantillas **Pug**, MySQL/MariaDB y API REST. El servidor se ejecuta desde `backend`.

## Estructura
```
softpark/
├── backend/                  ← servidor y TODOS los módulos de Node (node_modules vive aquí)
│   ├── server.js · package.json · nodemon.json · .env
│   └── src/
│       ├── app.js            ← Express, Pug, estáticos, rutas
│       ├── config/           ← db.js (conexión) y parqueadero.js (datos para las vistas)
│       ├── controllers/      ← lógica de cada módulo
│       ├── routes/           ← api.js (REST) y web.js (páginas Pug)
│       ├── middlewares/      ← sesión JWT, roles, permisos, errores
│       ├── utils/helpers.js  ← validaciones y cálculo de tarifas
│       └── scripts/          ← inicialización y migraciones seguras de roles, cargos, permisos, esquema y celdas
├── frontend/
│   ├── views/                ← Pug (layout, navbar, footer, inicio, quiénes somos, servicios, contacto, login, registro, panel)
│   └── public/               ← css, js e img (logo.png, hero-auto.png, favicon.png)
├── database/softpark.sql     ← tu parqueaderodb_mujeres.sql + ajustes de la matriz
└── postman/Softpark.postman_collection.json
```

## Puesta en marcha
1. Inicia MySQL (XAMPP). Importa `database/softpark.sql` solo para una instalación nueva; no lo reimportes sobre tablas existentes.
2. En la terminal:
```bash
cd backend
npm install
npm run seed      # migra roles, cargos, cuenta principal, celdas y reservas
npm run dev       # nodemon → http://localhost:3000
```

Para una base ya existente, no importes el SQL de instalación: configura `ADMIN_INITIAL_PASSWORD` en `backend/.env` con la contraseña inicial indicada por administración y ejecuta `npm run seed`. En una instalación nueva, configura también `OPERADORA_TEST_INITIAL_PASSWORD`, que debe cumplir las mismas reglas de seguridad. El seed crea o asegura una sola operadora de prueba (`1000000004`, Carolina) con hash bcrypt y cambio de contraseña obligatorio; las ejecuciones posteriores conservan su contraseña. Las migraciones conservan registros, combinan los roles antiguos, crean el catálogo y las asociaciones de cargos/permisos por cuenta, retiran el permiso de cobro, completan las columnas requeridas por el sistema y agregan las celdas faltantes hasta una distribución de al menos 40 autos y 20 motos. No se eliminan las facturas históricas existentes, pero la aplicación deja de consultarlas o generar nuevas. En una instalación nueva, el SQL incluye datos demo enlazados para mostrar 30 celdas disponibles, 20 ocupadas y 10 reservadas. La cuenta administrativa se crea con contraseña bcrypt durante el seed y exige cambiarla en el primer acceso.

Si solo necesitas retirar el permiso obsoleto `cobrar` de una base existente sin ejecutar el resto del seed, ejecuta desde `backend` `npm run migrate:remove-billing-permission`. Esta migración transaccional elimina únicamente las asignaciones de ese permiso y el permiso mismo; conserva roles, tarifas y facturas históricas.

Para habilitar bicicletas, tarifas por minuto y tarifa plana en una base existente, ejecuta desde `backend` `node src/scripts/migrate-tariffs-bicycles.js`. La migración amplía los ENUM de forma idempotente y agrega tarifas de ejemplo solo cuando faltan.

Para una base ya existente, ejecuta desde `backend` `npm run migrate:password-recovery`; agrega únicamente la tabla nueva de tokens. Configura `APP_URL` y las variables `SMTP_*` en `backend/.env` para enviar enlaces de recuperación. Si no hay SMTP configurado, el token solo se devuelve y se muestra en pantalla cuando `NODE_ENV=development`. Las rutas de recuperación limitan a cinco solicitudes por IP cada 15 minutos.

Las reservas ocupan una celda al confirmarse y bloquean duplicados de la misma celda y hora en MySQL. Si no se registra la entrada, vencen al terminar la hora reservada; el servidor las marca como vencidas y libera la celda cuando ya no tiene otra reserva ni una entrada abierta. El panel actualiza las celdas automáticamente.

## Roles y permisos
El sistema mantiene únicamente tres identificadores de rol: `administradora`, `operadora` y `clienta` (etiquetas visibles: Administradora, Operario y Cliente). Los cargos operativos se administran por separado en `cargos` y `usuario_cargos`; cada operaria debe tener al menos uno entre Cajera / Recepcionista, Operario de Logística, Vigilante y Aseo. La cuenta de operaria de prueba del seed recibe todos los cargos. La administradora tiene acceso completo y registra cuentas; la operaria realiza operaciones diarias, entradas y salidas, consulta reservas y atiende seguridad; las clientas gestionan sus datos y reservas. La administradora registra cuentas de cualquier rol y administra celdas; la operadora (permiso `gestionar_clientas`, incluido por defecto) solo puede registrar y actualizar clientas, nunca cuentas de personal. Desde «Roles y permisos» puede asignar permisos a cada rol y editar sus descripciones; desde la edición de cuentas puede personalizar los permisos de una cuenta sin cambiar los valores de `roles_permisos`. Los tres roles base no se pueden renombrar ni desactivar, pero la administradora puede registrar roles adicionales, renombrarlos y activarlos o desactivarlos desde «Roles y permisos» (un rol inactivo impide iniciar sesión y asignarlo). La administradora debe conservar `gestionar_clientas` y `ver_reportes`. Cada cambio de configuración (roles, permisos, tarifas) notifica a las administradoras con qué se modificó, fecha y hora. Los permisos personalizados se guardan en `usuario_permisos` y se aplican al iniciar sesión.
Las cuentas nuevas solo pueden registrarse desde el panel (administradora u operadora con permiso), y únicamente la administradora puede asignar roles o permisos. La foto es opcional y se sube como archivo JPG, PNG o WebP de hasta 2 MB; el servidor rechaza cualquier valor que no sea una ruta de foto subida. Las contraseñas nuevas deben tener al menos 12 caracteres e incluir mayúscula, minúscula, número y símbolo; también requieren confirmación coincidente y se almacenan con bcrypt.

## Endpoints (prefijo `/api`)
| Módulo | Endpoints |
|---|---|
| Público | `GET /health` · `GET /publico/info` · `POST /publico/contacto` |
| Auth | `POST /auth/login` · `POST /auth/logout` · `POST /auth/cambiar-contrasena` · `POST /auth/solicitar-recuperacion` · `POST /auth/restablecer-contrasena` · `GET /auth/perfil` |
| Clientas y personal | `GET /cargos` · `GET/POST /usuarios` · `GET/PUT /usuarios/:id` · `PATCH /usuarios/:id/estado` · `PATCH /usuarios/:id/verificar` · `PUT /usuarios/perfil/mis-datos` |
| Contactos de emergencia | `GET/POST /contactos-emergencia` · `DELETE /contactos-emergencia/:id` |
| Vehículos | `GET/POST /vehiculos` · `GET/PUT /vehiculos/:id` · `PATCH /vehiculos/:id/asignar` |
| Pico y placa | `GET/POST /restricciones` · `PUT/DELETE /restricciones/:id` |
| Celdas | `GET/POST /espacios` · `PUT /espacios/:id` · `PATCH /espacios/:id/estado` |
| Accesos | `GET /accesos` · `GET /accesos/verificar/:placa` · `POST /accesos/entrada` · `POST /accesos/salida` |
| Reservas | `GET/POST /reservas` · `PATCH /reservas/:id/estado` |
| Seguridad | `POST/GET /alertas` · `PATCH /alertas/:id/atender` · `POST/GET /acompanamientos` · `PATCH /acompanamientos/:id` |
| Incidencias | `GET/POST /incidentes` · `PATCH /incidentes/:id/estado` |
| Tarifas y membresías | `GET/PUT /tarifas` · `GET/POST /membresias` |
| Roles/permisos | `GET/POST /roles` · `PUT /roles/:id` · `PATCH /roles/:id/estado` · `PUT /roles/:id/permisos` · `GET/POST /permisos` · `PUT /permisos/:id` |
| Notificaciones | `GET /notificaciones` · `PATCH /notificaciones/:id/leida` |
| Reportes | `/reportes/` clientas, roles, permisos-usuarios, vehiculos, entradas, salidas, incidencias, alertas, disponibilidad, restringidos-hoy, celdas-ocupadas-por-dia, celdas-mas-usadas, vehiculos-frecuentes, horas-pico |

## Probar con Postman / Thunder Client
Importa `postman/Softpark.postman_collection.json`. Ejecuta primero un **Login**: el token se guarda en `{{token}}` y se envía como `Authorization: Bearer`.

## Reglas de negocio
- Entrada: se niega con pico y placa, si la propietaria está inactiva o suspendida, si el vehículo ya está dentro o si no hay celda del tipo. Usa la celda que la clienta reservó hoy, o la primera disponible.
- Salida: calcula el importe según la tarifa configurada (por minuto, fracción, hora, día, noche o plana), registra la hora de salida y libera la celda. No procesa pagos ni genera facturas.
- Bicicletas están habilitadas como tipo de vehículo y de celda. La migración y el SQL inicial incluyen tarifas de ejemplo; los valores de ejemplo se pueden ajustar mediante la configuración de tarifas.
- Reservar exige identidad verificada (la verifica el personal). Si la administradora registra a la clienta presencialmente, queda verificada.
- El botón de ayuda (visible para la clienta en todas las páginas y en su panel) pide confirmación, exige compartir la ubicación y notifica a administradoras y operadoras con un enlace al mapa. Las solicitudes de acompañamiento también las notifican.
- La clienta ve un aviso en su panel y un color distinto en «Tiempo de reserva» cuando le quedan 15 minutos o menos (ámbar) y cuando el tiempo se cumplió (rojo).
- Dirección oficial del parqueadero: Cra. 18, Calle 17 #11-17, Envigado (SQL inicial, valores por defecto del servidor y de las vistas).
- Al actualizar sus datos, la clienta genera una notificación para las administradoras.
# Pinky-Park
