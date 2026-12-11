CREATE TABLE IF NOT EXISTS `cargos` (
  `id_cargo` INT NOT NULL AUTO_INCREMENT,
  `nombre` VARCHAR(100) NOT NULL,
  `descripcion` VARCHAR(255) NOT NULL DEFAULT '',
  `activo` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id_cargo`),
  UNIQUE KEY `uk_cargos_nombre` (`nombre`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `usuario_cargos` (
  `id_usuario` INT NOT NULL,
  `id_cargo` INT NOT NULL,
  PRIMARY KEY (`id_usuario`,`id_cargo`),
  KEY `idx_usuario_cargos_cargo` (`id_cargo`),
  CONSTRAINT `fk_usuario_cargos_usuario` FOREIGN KEY (`id_usuario`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_usuario_cargos_cargo` FOREIGN KEY (`id_cargo`) REFERENCES `cargos` (`id_cargo`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `usuario_permisos_config` (
  `id_usuario` INT NOT NULL,
  `personalizado` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id_usuario`),
  CONSTRAINT `fk_usuario_permisos_config_usuario` FOREIGN KEY (`id_usuario`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `usuario_permisos` (
  `id_usuario` INT NOT NULL,
  `id_permiso` INT NOT NULL,
  PRIMARY KEY (`id_usuario`,`id_permiso`),
  KEY `idx_usuario_permisos_permiso` (`id_permiso`),
  CONSTRAINT `fk_usuario_permisos_usuario` FOREIGN KEY (`id_usuario`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_usuario_permisos_permiso` FOREIGN KEY (`id_permiso`) REFERENCES `permisos` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

INSERT INTO `cargos` (`nombre`,`descripcion`,`activo`) VALUES
  ('Cajera / Recepcionista','Atención a clientas y recaudo.',1),
  ('Operario de Logística','Apoyo en la operación y organización del parqueadero.',1),
  ('Vigilante','Vigilancia y atención de alertas de seguridad.',1),
  ('Aseo','Servicios generales y mantenimiento de espacios.',1)
ON DUPLICATE KEY UPDATE `descripcion` = VALUES(`descripcion`);

INSERT INTO `permisos` (`nombre`,`descripcion`) VALUES
  ('ver_celdas_reservas','Ver las celdas y las reservas.'),
  ('gestionar_vehiculos','Consultar y gestionar vehículos.'),
  ('gestionar_roles_permisos','Consultar roles y administrar sus permisos.')
ON DUPLICATE KEY UPDATE `descripcion` = VALUES(`descripcion`);
