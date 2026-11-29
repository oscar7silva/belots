import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aCentavosAbajo, formatoUSD, porcentaje, restar, sumar } from '../src/dinero.js';

test('suma sin errores de punto flotante', () => {
  assert.equal(aCentavosAbajo(sumar('0.1', '0.2')), '0.30');
});
test('porcentajes', () => {
  assert.equal(aCentavosAbajo(porcentaje('500', 30)), '150.00');
  assert.equal(aCentavosAbajo(porcentaje('500', '17.3')), '86.50');
});
test('resta y formato latino', () => {
  assert.equal(formatoUSD(restar('1500', '0.5')), '$1.499,50');
  assert.equal(formatoUSD('150.00'), '$150');
});
