const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'parqueaderodb',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,        // fechas como texto 'YYYY-MM-DD HH:mm:ss'
  timezone: 'local'
});

async function probarConexion() {
  try {
    const c = await pool.getConnection();
    c.release();
    console.log('✅ Conexión a la base de datos establecida');
  } catch (e) {
    console.error('❌ No se pudo conectar a la base de datos:', e.message);
  }
}

module.exports = { pool, probarConexion };
