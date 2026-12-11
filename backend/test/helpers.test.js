const test = require('node:test');
const assert = require('node:assert/strict');
const { calcularTarifa } = require('../src/utils/helpers');

test('uses the per-minute price when one is configured', () => {
  assert.equal(calcularTarifa(17, { minuto: 125 }), 2125);
});

test('retains the fraction, hourly rounding, and daily cap without a minute rate', () => {
  const tarifas = { hora: 5000, fraccion_30min: 2800, dia: 25000 };
  assert.equal(calcularTarifa(30, tarifas), 2800);
  assert.equal(calcularTarifa(31, tarifas), 5000);
  assert.equal(calcularTarifa(360, tarifas), 25000);
});

test('applies the night price when the complete stay is within 7 pm to 6 am', () => {
  const entrada = new Date(2026, 0, 15, 20, 0);
  const salida = new Date(2026, 0, 16, 2, 0);
  assert.equal(calcularTarifa(360, { hora: 5000, noche: 15000 }, entrada, salida), 15000);
});

test('does not apply the night price when any part of the stay is outside the window', () => {
  const entrada = new Date(2026, 0, 15, 18, 0);
  const salida = new Date(2026, 0, 15, 22, 0);
  assert.equal(calcularTarifa(240, { hora: 5000, noche: 15000 }, entrada, salida), 20000);
});
