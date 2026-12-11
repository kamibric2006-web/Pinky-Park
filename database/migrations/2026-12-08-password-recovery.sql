CREATE TABLE IF NOT EXISTS `recuperacion_contrasenas` (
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
