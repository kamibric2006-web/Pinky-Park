require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { pool } = require('../config/db');

async function run() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[permiso]] = await conn.query(
      'SELECT id FROM permisos WHERE nombre = ? FOR UPDATE', ['cobrar']);
    if (!permiso) {
      await conn.commit();
      return 0;
    }

    await conn.query('DELETE FROM roles_permisos WHERE permiso_id = ?', [permiso.id]);
    const [resultado] = await conn.query('DELETE FROM permisos WHERE id = ?', [permiso.id]);
    await conn.commit();
    return resultado.affectedRows;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  run()
    .then((eliminados) => console.log(eliminados ? 'Permiso de cobro retirado' : 'El permiso de cobro ya no existía'))
    .catch((error) => {
      console.error('No se pudo retirar el permiso de cobro:', error.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { run };
