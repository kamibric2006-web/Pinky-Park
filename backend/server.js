require('dotenv').config();
const app = require('./src/app');
const { probarConexion } = require('./src/config/db');
const { vencerReservas } = require('./src/services/reservas.service');
const { ensureSchema } = require('./src/scripts/ensure-schema');

const PORT = process.env.PORT || 3000;

app.listen(PORT, async () => {
  console.log(`🚗 Softpark escuchando en http://localhost:${PORT}`);
  await probarConexion();
  try {
    await ensureSchema();
    console.log('✅ Esquema de la base de datos al día');
  } catch (error) {
    console.error('❌ No se pudo actualizar el esquema de la base de datos:', error.message);
  }
  const revisarVencimientos = () => vencerReservas()
    .catch((error) => console.error('No se pudieron actualizar las reservas vencidas:', error.message));
  await revisarVencimientos();
  const temporizador = setInterval(revisarVencimientos, 60 * 1000);
  temporizador.unref();
});
