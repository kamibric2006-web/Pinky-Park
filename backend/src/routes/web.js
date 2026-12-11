const router = require('express').Router();
const { protegerVista } = require('../middlewares/auth');

const pagina = (vista, titulo) => (req, res) => res.render(vista, { titulo, pagina: vista });
const destinoSesion = (usuario) => usuario.debe_cambiar_contrasena
  ? '/cambiar-contrasena'
  : usuario.rol === 'clienta' ? '/' : '/panel';

router.get('/', pagina('inicio', 'Inicio'));
router.get('/quienes-somos', pagina('quienes-somos', 'Quiénes somos'));
router.get('/servicios', pagina('servicios', 'Servicios'));
router.get('/contacto', pagina('contacto', 'Contacto'));
router.get('/login', (req, res) => (req.usuario
  ? res.redirect(destinoSesion(req.usuario))
  : res.render('login', { titulo: 'Iniciar sesión', pagina: 'login' })));
router.get('/recuperar-contrasena', pagina('recuperar-contrasena', 'Recuperar contraseña'));
router.get('/registro', (req, res) => (req.usuario
  ? res.redirect(destinoSesion(req.usuario))
  : res.render('registro', { titulo: 'Registro de cuentas', pagina: 'registro' })));
router.get('/panel', protegerVista, pagina('panel', 'Mi panel'));
router.get('/cambiar-contrasena', protegerVista, (req, res) =>
  res.render('cambiar-contrasena', { titulo: 'Actualizar contraseña', pagina: 'cambiar-contrasena' }));

module.exports = router;
