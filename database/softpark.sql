-- =====================================================================
-- Base de datos: parqueaderodb (Parqueadero exclusivo para mujeres)
-- Compatible con MariaDB 10.4+ / MySQL 8 (phpMyAdmin / XAMPP)
-- Instalación nueva solamente; nunca borra la base ni sus tablas existentes.
-- Para una base existente, ejecutar npm run seed desde backend.
-- =====================================================================

CREATE DATABASE IF NOT EXISTS `parqueaderodb` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
USE `parqueaderodb`;

SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------
-- 1. ROLES Y PERMISOS
-- ---------------------------------------------------------------------
CREATE TABLE `roles` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(50) NOT NULL,
  `estado` ENUM('activo','inactivo') NOT NULL DEFAULT 'activo',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_roles_nombre` (`nombre`)
) ENGINE=InnoDB;

CREATE TABLE `permisos` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(100) NOT NULL,
  `descripcion` VARCHAR(255) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_permisos_nombre` (`nombre`)
) ENGINE=InnoDB;

CREATE TABLE `roles_permisos` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `rol_id` INT NOT NULL,
  `permiso_id` INT NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_rol_permiso` (`rol_id`,`permiso_id`),
  CONSTRAINT `fk_rp_rol` FOREIGN KEY (`rol_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_rp_permiso` FOREIGN KEY (`permiso_id`) REFERENCES `permisos` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 2. CLIENTAS Y PERSONAL (solo mujeres: el CHECK lo garantiza a nivel de BD)
-- ---------------------------------------------------------------------
CREATE TABLE `usuarios` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(100) NOT NULL,
  `tipo_documento` ENUM('CC','CE','TI','PAS') NOT NULL DEFAULT 'CC',
  `documento` VARCHAR(20) NOT NULL,
  `telefono` VARCHAR(20) NOT NULL,
  `correo` VARCHAR(100) NOT NULL,
  `foto` VARCHAR(255) DEFAULT NULL,
  `contrasena` VARCHAR(255) NOT NULL COMMENT 'Guardar SIEMPRE hash (bcrypt/argon2), nunca texto plano',
  `debe_cambiar_contrasena` TINYINT(1) NOT NULL DEFAULT 0,
  `genero` ENUM('femenino') NOT NULL DEFAULT 'femenino',
  `verificada` TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Identidad validada por el personal',
  `fecha_verificacion` DATETIME DEFAULT NULL,
  `estado` ENUM('activo','inactivo','suspendido') NOT NULL DEFAULT 'activo',
  `rol_id` INT DEFAULT NULL,
  `fecha_registro` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_usuarios_correo` (`correo`),
  UNIQUE KEY `uk_usuarios_documento` (`documento`),
  KEY `idx_usuarios_rol` (`rol_id`),
  CONSTRAINT `chk_usuarios_genero` CHECK (`genero` = 'femenino'),
  CONSTRAINT `fk_usuarios_rol` FOREIGN KEY (`rol_id`) REFERENCES `roles` (`id`)
) ENGINE=InnoDB;

CREATE TABLE `cargos` (
  `id_cargo` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(100) NOT NULL,
  `descripcion` VARCHAR(255) NOT NULL DEFAULT '',
  `activo` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id_cargo`),
  UNIQUE KEY `uk_cargos_nombre` (`nombre`)
) ENGINE=InnoDB;

CREATE TABLE `usuario_cargos` (
  `id_usuario` INT NOT NULL,
  `id_cargo` INT NOT NULL,
  PRIMARY KEY (`id_usuario`,`id_cargo`),
  KEY `idx_usuario_cargos_cargo` (`id_cargo`),
  CONSTRAINT `fk_usuario_cargos_usuario` FOREIGN KEY (`id_usuario`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_usuario_cargos_cargo` FOREIGN KEY (`id_cargo`) REFERENCES `cargos` (`id_cargo`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE `usuario_permisos_config` (
  `id_usuario` INT NOT NULL,
  `personalizado` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id_usuario`),
  CONSTRAINT `fk_usuario_permisos_config_usuario` FOREIGN KEY (`id_usuario`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE `usuario_permisos` (
  `id_usuario` INT NOT NULL,
  `id_permiso` INT NOT NULL,
  PRIMARY KEY (`id_usuario`,`id_permiso`),
  KEY `idx_usuario_permisos_permiso` (`id_permiso`),
  CONSTRAINT `fk_usuario_permisos_usuario` FOREIGN KEY (`id_usuario`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_usuario_permisos_permiso` FOREIGN KEY (`id_permiso`) REFERENCES `permisos` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE `recuperacion_contrasenas` (
  `usuario_id` INT NOT NULL,
  `token_hash` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `expira_en` DATETIME NOT NULL,
  `usado_en` DATETIME DEFAULT NULL,
  `creado_en` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`usuario_id`),
  UNIQUE KEY `uk_recuperacion_contrasenas_token` (`token_hash`),
  CONSTRAINT `fk_recuperacion_contrasenas_usuario`
    FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE `contactos_emergencia` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `usuario_id` INT NOT NULL,
  `nombre` VARCHAR(100) NOT NULL,
  `telefono` VARCHAR(20) NOT NULL,
  `parentesco` VARCHAR(50) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_ce_usuario` (`usuario_id`),
  CONSTRAINT `fk_ce_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 3. PARQUEADEROS Y ESPACIOS
-- ---------------------------------------------------------------------
CREATE TABLE `parqueaderos` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(100) NOT NULL,
  `direccion` VARCHAR(255) NOT NULL,
  `telefono` VARCHAR(20) DEFAULT NULL,
  `hora_apertura` TIME NOT NULL DEFAULT '06:00:00',
  `hora_cierre` TIME NOT NULL DEFAULT '22:00:00',
  `capacidad_total` INT NOT NULL,
  `capacidad_motos` INT NOT NULL,
  `capacidad_autos` INT NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `chk_capacidad` CHECK (`capacidad_total` = `capacidad_motos` + `capacidad_autos`)
) ENGINE=InnoDB;

CREATE TABLE `espacios` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `parqueadero_id` INT NOT NULL,
  `codigo` VARCHAR(10) NOT NULL COMMENT 'Ej: A-01',
  `tipo` ENUM('moto','auto','bicicleta') NOT NULL,
  `zona` ENUM('general','cerca_entrada','techado','embarazadas_movilidad') NOT NULL DEFAULT 'general',
  `piso` TINYINT NOT NULL DEFAULT 1,
  `nivel` VARCHAR(20) NOT NULL DEFAULT 'Nivel 1',
  `estado` ENUM('disponible','ocupado','reservado','mantenimiento') NOT NULL DEFAULT 'disponible',
  `vehiculo_id` INT DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_espacio_codigo` (`parqueadero_id`,`codigo`),
  CONSTRAINT `fk_espacios_parq` FOREIGN KEY (`parqueadero_id`) REFERENCES `parqueaderos` (`id`)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 4. VEHÍCULOS
-- ---------------------------------------------------------------------
CREATE TABLE `vehiculos` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `placa` VARCHAR(10) NOT NULL,
  `tipo` ENUM('moto','auto','bicicleta') NOT NULL,
  `marca` VARCHAR(50) DEFAULT NULL,
  `color` VARCHAR(30) DEFAULT NULL,
  `modelo` VARCHAR(30) DEFAULT NULL,
  `usuario_id` INT NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_vehiculos_placa` (`placa`),
  KEY `idx_veh_usuario` (`usuario_id`),
  CONSTRAINT `fk_veh_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB;

ALTER TABLE `espacios`
  ADD CONSTRAINT `fk_espacios_veh` FOREIGN KEY (`vehiculo_id`) REFERENCES `vehiculos` (`id`) ON DELETE SET NULL;

-- ---------------------------------------------------------------------
-- 5. TARIFAS, DESCUENTOS, MEMBRESÍAS
-- ---------------------------------------------------------------------
-- facturas y descuentos se conservan como archivo histórico de bases ya existentes.
CREATE TABLE `tarifas` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `parqueadero_id` INT DEFAULT NULL,
  `tipo_vehiculo` ENUM('moto','auto','bicicleta') NOT NULL,
  `tiempo` ENUM('hora','fraccion_30min','dia','noche','minuto','plana') NOT NULL,
  `precio` DECIMAL(10,2) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_tarifas_parq` (`parqueadero_id`),
  CONSTRAINT `fk_tarifas_parq` FOREIGN KEY (`parqueadero_id`) REFERENCES `parqueaderos` (`id`)
) ENGINE=InnoDB;

CREATE TABLE `descuentos` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `descripcion` VARCHAR(255) NOT NULL,
  `porcentaje` DECIMAL(5,2) NOT NULL,
  `activo` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  CONSTRAINT `chk_desc_pct` CHECK (`porcentaje` BETWEEN 0 AND 100)
) ENGINE=InnoDB;

CREATE TABLE `membresias` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `usuario_id` INT NOT NULL,
  `tipo` ENUM('mensual','anual') NOT NULL,
  `precio` DECIMAL(10,2) NOT NULL DEFAULT 0,
  `fecha_inicio` DATE NOT NULL,
  `fecha_fin` DATE NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_mem_usuario` (`usuario_id`),
  CONSTRAINT `fk_mem_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`),
  CONSTRAINT `chk_mem_fechas` CHECK (`fecha_fin` > `fecha_inicio`)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 6. RESERVAS, INGRESOS/SALIDAS Y ARCHIVO HISTÓRICO
-- ---------------------------------------------------------------------
CREATE TABLE `reservas` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `usuario_id` INT NOT NULL,
  `parqueadero_id` INT NOT NULL,
  `espacio_id` INT DEFAULT NULL,
  `fecha_reserva` DATETIME NOT NULL,
  `reserva_slot` DATETIME DEFAULT NULL,
  `estado` ENUM('pendiente','confirmada','cancelada','cumplida','vencida') NOT NULL DEFAULT 'pendiente',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_reserva_espacio_slot` (`espacio_id`,`reserva_slot`),
  KEY `idx_reserva_estado_slot` (`estado`,`reserva_slot`),
  KEY `idx_res_usuario` (`usuario_id`),
  KEY `idx_res_parq` (`parqueadero_id`),
  KEY `idx_res_espacio` (`espacio_id`),
  CONSTRAINT `fk_res_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`),
  CONSTRAINT `fk_res_parq` FOREIGN KEY (`parqueadero_id`) REFERENCES `parqueaderos` (`id`),
  CONSTRAINT `fk_res_espacio` FOREIGN KEY (`espacio_id`) REFERENCES `espacios` (`id`)
) ENGINE=InnoDB;

CREATE TABLE `ingresos_salidas` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `vehiculo_id` INT NOT NULL,
  `parqueadero_id` INT NOT NULL,
  `espacio_id` INT NOT NULL,
  `registrado_por` INT DEFAULT NULL,
  `puerta_entrada` VARCHAR(30) NOT NULL DEFAULT 'Principal',
  `puerta_salida` VARCHAR(30) DEFAULT NULL,
  `hora_entrada` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `hora_salida` DATETIME DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_is_vehiculo` (`vehiculo_id`),
  KEY `idx_is_parq` (`parqueadero_id`),
  KEY `idx_is_espacio` (`espacio_id`),
  CONSTRAINT `fk_is_vehiculo` FOREIGN KEY (`vehiculo_id`) REFERENCES `vehiculos` (`id`),
  CONSTRAINT `fk_is_parq` FOREIGN KEY (`parqueadero_id`) REFERENCES `parqueaderos` (`id`),
  CONSTRAINT `fk_is_espacio` FOREIGN KEY (`espacio_id`) REFERENCES `espacios` (`id`),
  CONSTRAINT `fk_is_registrado_por` FOREIGN KEY (`registrado_por`) REFERENCES `usuarios` (`id`) ON DELETE SET NULL,
  CONSTRAINT `chk_is_horas` CHECK (`hora_salida` IS NULL OR `hora_salida` >= `hora_entrada`)
) ENGINE=InnoDB;

-- Se conserva para los datos históricos; la aplicación ya no crea registros aquí.
CREATE TABLE `facturas` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `ingreso_salida_id` INT NOT NULL,
  `descuento_id` INT DEFAULT NULL,
  `subtotal` DECIMAL(10,2) NOT NULL,
  `total` DECIMAL(10,2) NOT NULL,
  `metodo_pago` ENUM('efectivo','tarjeta','transferencia') NOT NULL,
  `estado` ENUM('pagado','anulado') NOT NULL DEFAULT 'pagado',
  `fecha_pago` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_fact_ingreso` (`ingreso_salida_id`),
  KEY `idx_fact_desc` (`descuento_id`),
  CONSTRAINT `fk_fact_is` FOREIGN KEY (`ingreso_salida_id`) REFERENCES `ingresos_salidas` (`id`),
  CONSTRAINT `fk_fact_desc` FOREIGN KEY (`descuento_id`) REFERENCES `descuentos` (`id`)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 7. RECONOCIMIENTO DE PLACA
-- ---------------------------------------------------------------------
CREATE TABLE `reconocimiento_placa` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `parqueadero_id` INT DEFAULT NULL,
  `vehiculo_id` INT DEFAULT NULL COMMENT 'NULL si la placa no está registrada',
  `placa` VARCHAR(10) NOT NULL,
  `fecha_hora` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `imagen` VARCHAR(255) NOT NULL,
  `autorizado` TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_rp_placa` (`placa`),
  CONSTRAINT `fk_rpl_parq` FOREIGN KEY (`parqueadero_id`) REFERENCES `parqueaderos` (`id`),
  CONSTRAINT `fk_rpl_veh` FOREIGN KEY (`vehiculo_id`) REFERENCES `vehiculos` (`id`)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 8. SEGURIDAD (el corazón de un parqueadero solo para mujeres)
-- ---------------------------------------------------------------------
CREATE TABLE `incidentes` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `parqueadero_id` INT NOT NULL,
  `usuario_id` INT DEFAULT NULL COMMENT 'Clienta afectada o que reporta',
  `tipo` ENUM('acoso','robo','dano_vehiculo','intento_ingreso_no_autorizado','otro') NOT NULL DEFAULT 'otro',
  `severidad` ENUM('baja','media','alta') NOT NULL DEFAULT 'media',
  `descripcion` TEXT NOT NULL,
  `estado` ENUM('abierto','en_revision','cerrado') NOT NULL DEFAULT 'abierto',
  `fecha` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `vehiculo_id` INT DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_inc_parq` (`parqueadero_id`),
  KEY `idx_inc_usuario` (`usuario_id`),
  CONSTRAINT `fk_inc_parq` FOREIGN KEY (`parqueadero_id`) REFERENCES `parqueaderos` (`id`),
  CONSTRAINT `fk_inc_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`),
  CONSTRAINT `fk_inc_veh` FOREIGN KEY (`vehiculo_id`) REFERENCES `vehiculos` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE `restricciones` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `dia_semana` TINYINT NOT NULL,
  `digitos` VARCHAR(20) NOT NULL COMMENT 'Últimos dígitos restringidos, ej. 1,2',
  `descripcion` VARCHAR(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_restriccion_dia` (`dia_semana`)
) ENGINE=InnoDB;

CREATE TABLE `alertas_seguridad` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `usuario_id` INT NOT NULL,
  `parqueadero_id` INT NOT NULL,
  `espacio_id` INT DEFAULT NULL,
  `tipo` ENUM('panico','ayuda','sospechoso') NOT NULL DEFAULT 'ayuda',
  `atendida` TINYINT(1) NOT NULL DEFAULT 0,
  `atendida_por` INT DEFAULT NULL,
  `fecha` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_al_usuario` (`usuario_id`),
  KEY `idx_al_parq` (`parqueadero_id`),
  KEY `idx_al_atendida` (`atendida_por`),
  CONSTRAINT `fk_al_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`),
  CONSTRAINT `fk_al_parq` FOREIGN KEY (`parqueadero_id`) REFERENCES `parqueaderos` (`id`),
  CONSTRAINT `fk_al_espacio` FOREIGN KEY (`espacio_id`) REFERENCES `espacios` (`id`),
  CONSTRAINT `fk_al_atendida` FOREIGN KEY (`atendida_por`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB;

CREATE TABLE `solicitudes_acompanamiento` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `usuario_id` INT NOT NULL,
  `parqueadero_id` INT NOT NULL,
  `destino` ENUM('hacia_vehiculo','hacia_salida') NOT NULL,
  `estado` ENUM('pendiente','en_camino','completada','cancelada') NOT NULL DEFAULT 'pendiente',
  `asignada_a` INT DEFAULT NULL COMMENT 'Operadora asignada',
  `fecha` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_sa_usuario` (`usuario_id`),
  KEY `idx_sa_parq` (`parqueadero_id`),
  KEY `idx_sa_asignada` (`asignada_a`),
  CONSTRAINT `fk_sa_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`),
  CONSTRAINT `fk_sa_parq` FOREIGN KEY (`parqueadero_id`) REFERENCES `parqueaderos` (`id`),
  CONSTRAINT `fk_sa_asignada` FOREIGN KEY (`asignada_a`) REFERENCES `usuarios` (`id`)
) ENGINE=InnoDB;

CREATE TABLE `notificaciones` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `usuario_id` INT NOT NULL,
  `mensaje` TEXT NOT NULL,
  `leido` TINYINT(1) NOT NULL DEFAULT 0,
  `fecha` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_not_usuario` (`usuario_id`),
  CONSTRAINT `fk_not_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

SET FOREIGN_KEY_CHECKS = 1;

-- =====================================================================
-- VISTA ÚTIL: disponibilidad por parqueadero
-- =====================================================================
CREATE VIEW `v_disponibilidad` AS
SELECT p.id AS parqueadero_id, p.nombre, e.tipo,
       SUM(e.estado = 'disponible') AS disponibles,
       SUM(e.estado = 'ocupado')    AS ocupados,
       SUM(e.estado = 'reservado')  AS reservados,
       COUNT(*)                     AS total
FROM parqueaderos p
JOIN espacios e ON e.parqueadero_id = p.id
GROUP BY p.id, p.nombre, e.tipo;

-- =====================================================================
-- DATOS INICIALES
-- =====================================================================
INSERT INTO `roles` (`nombre`) VALUES
  ('administradora'), ('operadora'), ('clienta');

INSERT INTO `cargos` (`nombre`,`descripcion`) VALUES
  ('Cajera / Recepcionista','Atención a clientas y recaudo.'),
  ('Operario de Logística','Apoyo en la operación y organización del parqueadero.'),
  ('Vigilante','Vigilancia y atención de alertas de seguridad.'),
  ('Aseo','Servicios generales y mantenimiento de espacios.');

INSERT INTO `permisos` (`nombre`,`descripcion`) VALUES
  ('gestionar_clientas','Ver y registrar clientas.'),
  ('verificar_identidad','Verificar la identidad de una clienta.'),
  ('registrar_ingreso_salida','Registrar entradas y salidas.'),
  ('ver_reportes','Consultar reportes.'),
  ('gestionar_tarifas','Ver y gestionar tarifas.'),
  ('atender_alertas','Atender alertas.'),
  ('gestionar_incidentes','Registrar y gestionar incidencias.'),
  ('crear_reserva','Crear reservas.'),
  ('solicitar_acompanamiento','Solicitar acompañamiento.'),
  ('activar_alerta_panico','Activar una alerta de pánico.'),
  ('ver_celdas_reservas','Ver las celdas y las reservas.'),
  ('gestionar_vehiculos','Consultar y gestionar vehículos.'),
  ('gestionar_roles_permisos','Consultar roles y administrar sus permisos.');

-- Administradora: todos los permisos
INSERT INTO `roles_permisos` (`rol_id`,`permiso_id`)
SELECT 1, id FROM permisos;
-- Operadora: operaciones diarias y atención de seguridad
INSERT INTO `roles_permisos` (`rol_id`,`permiso_id`)
SELECT 2, id FROM permisos WHERE nombre IN
  ('ver_celdas_reservas','gestionar_vehiculos','registrar_ingreso_salida',
   'atender_alertas','gestionar_incidentes','verificar_identidad','gestionar_clientas');
-- Clientas
INSERT INTO `roles_permisos` (`rol_id`,`permiso_id`)
SELECT 3, id FROM permisos WHERE nombre IN
  ('ver_celdas_reservas','crear_reserva','solicitar_acompanamiento','activar_alerta_panico');

-- Operarias de prueba; npm run seed reemplaza estos hashes con uno bcrypt
-- derivado de OPERADORA_TEST_INITIAL_PASSWORD.
INSERT INTO `usuarios`
 (`tipo_documento`,`nombre`,`documento`,`telefono`,`correo`,`contrasena`,`debe_cambiar_contrasena`,`verificada`,`fecha_verificacion`,`rol_id`)
VALUES
 ('CC','Carolina Cajera','1000000004','3000000004','carolina.cajera@example.invalid',
  '$2a$10$kZqLg.ld3sdVdjhS.0Cqt.EZbdJsQn.jGVp1EWfdzLHEhgr9WaYUS',1,1,NOW(),
  (SELECT id FROM `roles` WHERE `nombre`='operadora')),
 ('CC','Valentina Torres','1000000005','3000000005','valentina@pinkypark.com',
  '$2a$10$kZqLg.ld3sdVdjhS.0Cqt.EZbdJsQn.jGVp1EWfdzLHEhgr9WaYUS',1,1,NOW(),
  (SELECT id FROM `roles` WHERE `nombre`='operadora'));

INSERT INTO `usuario_cargos` (`id_usuario`,`id_cargo`)
SELECT u.id, c.id_cargo FROM `usuarios` u JOIN `cargos` c
  ON (u.documento = '1000000004' AND c.nombre IN ('Aseo','Vigilante'))
  OR (u.documento = '1000000005' AND c.nombre IN ('Cajera / Recepcionista','Operario de Logística'))
WHERE c.activo = 1;

INSERT INTO `usuario_permisos_config` (`id_usuario`,`personalizado`)
SELECT `id`,1 FROM `usuarios` WHERE `documento` IN ('1000000004','1000000005');

INSERT INTO `usuario_permisos` (`id_usuario`,`id_permiso`)
SELECT u.id, p.id FROM `usuarios` u JOIN `permisos` p
  ON (u.documento = '1000000004' AND p.nombre IN ('atender_alertas','gestionar_incidentes'))
  OR (u.documento = '1000000005' AND p.nombre IN
    ('registrar_ingreso_salida','verificar_identidad','gestionar_clientas'));

INSERT INTO `parqueaderos`
 (`nombre`,`direccion`,`telefono`,`hora_apertura`,`hora_cierre`,`capacidad_total`,`capacidad_motos`,`capacidad_autos`)
VALUES
 ('Pinky Park','Cra. 18, Calle 17 #11-17, Envigado','3111718071','05:00:00','23:00:00',60,20,40);

INSERT INTO `espacios` (`parqueadero_id`,`codigo`,`tipo`,`zona`) VALUES
 (1,'A-01','auto','cerca_entrada'), (1,'A-02','auto','cerca_entrada'),
 (1,'A-03','auto','techado'), (1,'A-04','auto','techado'),
 (1,'A-05','auto','general'), (1,'A-06','auto','embarazadas_movilidad'),
 (1,'A-07','auto','general'), (1,'A-08','auto','techado'),
 (1,'A-09','auto','general'), (1,'A-10','auto','cerca_entrada'),
 (1,'A-11','auto','general'), (1,'A-12','auto','techado'),
 (1,'A-13','auto','general'), (1,'A-14','auto','cerca_entrada'),
 (1,'A-15','auto','general'), (1,'A-16','auto','techado'),
 (1,'A-17','auto','general'), (1,'A-18','auto','cerca_entrada'),
 (1,'A-19','auto','general'), (1,'A-20','auto','techado'),
 (1,'A-21','auto','general'), (1,'A-22','auto','cerca_entrada'),
 (1,'A-23','auto','general'), (1,'A-24','auto','techado'),
 (1,'A-25','auto','general'), (1,'A-26','auto','cerca_entrada'),
 (1,'A-27','auto','general'), (1,'A-28','auto','techado'),
 (1,'A-29','auto','general'), (1,'A-30','auto','cerca_entrada'),
 (1,'A-31','auto','general'), (1,'A-32','auto','techado'),
 (1,'A-33','auto','general'), (1,'A-34','auto','cerca_entrada'),
 (1,'A-35','auto','general'), (1,'A-36','auto','techado'),
 (1,'A-37','auto','general'), (1,'A-38','auto','cerca_entrada'),
 (1,'A-39','auto','general'), (1,'A-40','auto','techado'),
 (1,'M-01','moto','cerca_entrada'), (1,'M-02','moto','techado'),
 (1,'M-03','moto','general'), (1,'M-04','moto','general'),
 (1,'M-05','moto','techado'), (1,'M-06','moto','general'),
 (1,'M-07','moto','cerca_entrada'), (1,'M-08','moto','general'),
 (1,'M-09','moto','techado'), (1,'M-10','moto','general'),
 (1,'M-11','moto','cerca_entrada'), (1,'M-12','moto','general'),
 (1,'M-13','moto','techado'), (1,'M-14','moto','general'),
 (1,'M-15','moto','cerca_entrada'), (1,'M-16','moto','general'),
 (1,'M-17','moto','techado'), (1,'M-18','moto','general'),
 (1,'M-19','moto','cerca_entrada'), (1,'M-20','moto','general');

INSERT INTO `tarifas` (`parqueadero_id`,`tipo_vehiculo`,`tiempo`,`precio`) VALUES
 (1,'auto','hora',5000),
 (1,'auto','fraccion_30min',2800),
 (1,'auto','dia',25000),
 (1,'auto','noche',15000),
 (1,'auto','plana',18000),
 (1,'moto','hora',2500),
 (1,'moto','fraccion_30min',1400),
 (1,'moto','dia',12000),
 (1,'moto','noche',8000),
 (1,'moto','plana',9000),
 (1,'bicicleta','minuto',20),
 (1,'bicicleta','hora',1200),
 (1,'bicicleta','fraccion_30min',700),
 (1,'bicicleta','dia',6000),
 (1,'bicicleta','noche',3500),
 (1,'bicicleta','plana',5000);

INSERT INTO `descuentos` (`descripcion`,`porcentaje`) VALUES
 ('Miembro mensual',10.00),
 ('Miembro anual',20.00),
 ('Mujer embarazada o con movilidad reducida',15.00);

INSERT INTO `restricciones` (`dia_semana`,`digitos`,`descripcion`) VALUES
 (1,'1,2','Lunes'), (2,'3,4','Martes'), (3,'5,6','Miércoles'), (4,'7,8','Jueves'), (5,'9,0','Viernes');

-- Datos reales del cliente (ficha del proyecto). Edítalos si cambian.
UPDATE `parqueaderos`
   SET `nombre` = 'Pinky Park',
       `direccion` = 'Cra. 18, Calle 17 #11-17, Envigado',
       `telefono` = '3111718071'
 WHERE `id` = 1;

-- Datos sintéticos solo para demostrar estados y relaciones en una instalación nueva.
-- Las cuentas demo usan un hash bcrypt de una clave aleatoria no distribuida.
INSERT INTO `usuarios`
 (`tipo_documento`,`nombre`,`documento`,`telefono`,`correo`,`contrasena`,`verificada`,`fecha_verificacion`,`rol_id`)
VALUES
 ('CC','Demo Clienta 01','9000000001','3009000001','demo.clienta01@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 02','9000000002','3009000002','demo.clienta02@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 03','9000000003','3009000003','demo.clienta03@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 04','9000000004','3009000004','demo.clienta04@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 05','9000000005','3009000005','demo.clienta05@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 06','9000000006','3009000006','demo.clienta06@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 07','9000000007','3009000007','demo.clienta07@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 08','9000000008','3009000008','demo.clienta08@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 09','9000000009','3009000009','demo.clienta09@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 10','9000000010','3009000010','demo.clienta10@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 11','9000000011','3009000011','demo.clienta11@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 12','9000000012','3009000012','demo.clienta12@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 13','9000000013','3009000013','demo.clienta13@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 14','9000000014','3009000014','demo.clienta14@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 15','9000000015','3009000015','demo.clienta15@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 16','9000000016','3009000016','demo.clienta16@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 17','9000000017','3009000017','demo.clienta17@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 18','9000000018','3009000018','demo.clienta18@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 19','9000000019','3009000019','demo.clienta19@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta')),
 ('CC','Demo Clienta 20','9000000020','3009000020','demo.clienta20@example.invalid','$2a$10$jUDNV6RwRTh8PR60gJede.B.WoWv2Kc/nEE5nQ2.YOiAze0iEbWU.',1,NOW(),(SELECT id FROM roles WHERE nombre='clienta'));

INSERT INTO `vehiculos` (`placa`,`tipo`,`marca`,`color`,`modelo`,`usuario_id`)
SELECT CONCAT('DMO',LPAD(demo.n,3,'0')),
       CASE WHEN demo.n <= 13 THEN 'auto' ELSE 'moto' END,
       CASE
         WHEN demo.n <= 13 THEN CASE MOD(demo.n,4) WHEN 0 THEN 'Toyota' WHEN 1 THEN 'Kia' WHEN 2 THEN 'Chevrolet' ELSE 'Honda' END
         ELSE CASE MOD(demo.n,4) WHEN 0 THEN 'Yamaha' WHEN 1 THEN 'Honda' WHEN 2 THEN 'Suzuki' ELSE 'Kawasaki' END
       END,
       CASE MOD(demo.n,4) WHEN 0 THEN 'Gris' WHEN 1 THEN 'Negro' WHEN 2 THEN 'Blanco' ELSE 'Rojo' END,
       CASE
         WHEN demo.n <= 13 THEN CASE MOD(demo.n,4) WHEN 0 THEN 'Corolla' WHEN 1 THEN 'Rio' WHEN 2 THEN 'Onix' ELSE 'Civic' END
         ELSE CASE MOD(demo.n,4) WHEN 0 THEN 'NMax' WHEN 1 THEN 'Wave' WHEN 2 THEN 'GN125' ELSE 'Z400' END
       END,
       u.id
FROM (
  SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5
  UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10
  UNION ALL SELECT 11 UNION ALL SELECT 12 UNION ALL SELECT 13 UNION ALL SELECT 14 UNION ALL SELECT 15
  UNION ALL SELECT 16 UNION ALL SELECT 17 UNION ALL SELECT 18 UNION ALL SELECT 19 UNION ALL SELECT 20
) AS demo
JOIN `usuarios` u ON u.documento = CONCAT('90000000',LPAD(demo.n,2,'0'));

UPDATE `espacios` e
JOIN `vehiculos` v
  ON v.placa = CONCAT('DMO',LPAD(
       CASE WHEN e.tipo = 'auto' THEN CAST(SUBSTRING(e.codigo,3) AS UNSIGNED)
            ELSE CAST(SUBSTRING(e.codigo,3) AS UNSIGNED) + 13 END,3,'0'))
SET e.estado = 'ocupado', e.vehiculo_id = v.id
WHERE e.parqueadero_id = 1
  AND ((e.codigo >= 'A-01' AND e.codigo <= 'A-13')
    OR (e.codigo >= 'M-01' AND e.codigo <= 'M-07'));

INSERT INTO `ingresos_salidas` (`vehiculo_id`,`parqueadero_id`,`espacio_id`,`hora_entrada`)
SELECT e.vehiculo_id, e.parqueadero_id, e.id, DATE_SUB(NOW(), INTERVAL 1 HOUR)
FROM `espacios` e
WHERE e.parqueadero_id = 1
  AND ((e.codigo >= 'A-01' AND e.codigo <= 'A-13')
    OR (e.codigo >= 'M-01' AND e.codigo <= 'M-07'));

INSERT INTO `reservas` (`usuario_id`,`parqueadero_id`,`espacio_id`,`fecha_reserva`,`reserva_slot`,`estado`)
SELECT u.id, e.parqueadero_id, e.id,
       DATE_ADD(NOW(), INTERVAL 2 HOUR),
       TIMESTAMP(DATE(DATE_ADD(NOW(), INTERVAL 2 HOUR)),
                 MAKETIME(HOUR(DATE_ADD(NOW(), INTERVAL 2 HOUR)),0,0)),
       'confirmada'
FROM `espacios` e
JOIN `usuarios` u
  ON u.documento = CONCAT('90000000',LPAD(CAST(SUBSTRING(e.codigo,3) AS UNSIGNED),2,'0'))
WHERE e.parqueadero_id = 1
  AND ((e.codigo >= 'A-14' AND e.codigo <= 'A-20')
    OR (e.codigo >= 'M-08' AND e.codigo <= 'M-10'));

UPDATE `espacios`
SET `estado` = 'reservado'
WHERE `parqueadero_id` = 1
  AND ((`codigo` >= 'A-14' AND `codigo` <= 'A-20')
    OR (`codigo` >= 'M-08' AND `codigo` <= 'M-10'));

-- La cuenta administradora se crea o actualiza desde ADMIN_INITIAL_PASSWORD en backend/.env,
-- se guarda con bcrypt y queda activa sin exigir un cambio de contraseña en el primer acceso.
-- Ejecuta npm run seed desde backend para aplicar la migración segura de roles y credenciales.
