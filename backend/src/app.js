const path = require('path');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const { cargarSesion } = require('./middlewares/auth');
const { cargarParqueadero } = require('./config/parqueadero');
const { noEncontrado, manejarErrores } = require('./middlewares/errores');
const apiRoutes = require('./routes/api');
const webRoutes = require('./routes/web');

const app = express();

// El frontend (vistas Pug y archivos estáticos) vive fuera de /backend
const FRONTEND = path.join(__dirname, '..', '..', 'frontend');

app.set('view engine', 'pug');
app.set('views', path.join(FRONTEND, 'views'));
if (process.env.NODE_ENV !== 'production') app.set('view cache', false);

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(express.static(path.join(FRONTEND, 'public')));

app.use(cargarSesion);
app.use(cargarParqueadero);
app.use('/api', apiRoutes);
app.use('/', webRoutes);

app.use(noEncontrado);
app.use(manejarErrores);

module.exports = app;
