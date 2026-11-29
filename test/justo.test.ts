import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revisar, REGLAS_POR_DEFECTO, type ContextoJusto, type Propuesta } from '../src/reglas/justo.js';

const base: ContextoJusto = {
  saldoUSDT: '1500', base: '1500', impuestos: '0', pagosFijos: '0', ahorroTotal: '500', enDevaluables: '0',
  contactosConocidos: ['mamalucia', '0000003100010000000001'], recientes: [], ahora: new Date('2026-11-29T12:00:00Z'),
};

test('la escena: Max quiere $200 a reales, Justo ajusta a $100 (impuestos + tope 20 %)', () => {
  const p: Propuesta = { agente: 'max', tipo: 'convertir', montoUSD: '200', monedaDestino: 'BRAt' };
  const ctx = { ...base, base: '500', impuestos: '150', pagosFijos: '200', baseNombre: 'el pago de $500' };
  const d = revisar(p, ctx);
  assert.equal(d.decision, 'ajustar');
  assert.equal(d.montoFinal, '100.00');
  assert.equal(d.preguntaAntes, true);
  assert.match(d.razones.join(' '), /\$50 de esos \$200 son de impuestos/);
  assert.match(d.razones.join(' '), /20 %/);
});

test('no toca la plata de impuestos: si todo está apartado, veta', () => {
  const d = revisar({ agente: 'max', tipo: 'convertir', montoUSD: '100', monedaDestino: 'USDC' },
    { ...base, base: '300', impuestos: '300' });
  assert.equal(d.decision, 'vetar');
  assert.equal(d.montoFinal, '0.00');
  assert.match(d.razones[0], /impuestos/);
});

test('perfil Tranquilo: 0 % en monedas que se devalúan', () => {
  const d = revisar({ agente: 'max', tipo: 'convertir', montoUSD: '20', monedaDestino: 'ARGt' }, base,
    { ...REGLAS_POR_DEFECTO, perfil: 'tranquilo' });
  assert.equal(d.decision, 'vetar');
  assert.match(d.razones[0], /Tranquilo/);
});

test('perfil Atrevido: 40 % del ahorro', () => {
  const d = revisar({ agente: 'max', tipo: 'convertir', montoUSD: '300', monedaDestino: 'BRAt' }, base,
    { ...REGLAS_POR_DEFECTO, perfil: 'atrevido' });
  assert.equal(d.decision, 'ajustar');
  assert.equal(d.montoFinal, '200.00');
});

test('el tope descuenta lo que ya está en monedas que se devalúan', () => {
  const d = revisar({ agente: 'max', tipo: 'convertir', montoUSD: '80', monedaDestino: 'BRAt' }, { ...base, enDevaluables: '100' });
  assert.equal(d.decision, 'vetar');
  assert.match(d.razones[0], /Ya llegaste a tu límite/);
});

test('convertir a una moneda que no se devalúa no aplica el tope', () => {
  const d = revisar({ agente: 'max', tipo: 'convertir', montoUSD: '30', monedaDestino: 'USDC' }, base);
  assert.equal(d.decision, 'aprobar');
  assert.equal(d.preguntaAntes, false);
});

test('monto mayor al umbral ($50) siempre pregunta', () => {
  const d = revisar({ agente: 'memo', tipo: 'enviar', montoUSD: '120', contacto: { clave: 'mamalucia', nombre: 'Mamá' }, esPagoFijo: true }, base);
  assert.equal(d.decision, 'aprobar');
  assert.equal(d.preguntaAntes, true);
  assert.ok(d.reglas.some((r) => r.regla === 'umbral' && r.resultado === 'pregunta'));
});

test('monto igual o menor al umbral a un contacto conocido no pregunta antes', () => {
  const d = revisar({ agente: 'memo', tipo: 'enviar', montoUSD: '50', contacto: { clave: 'mamalucia', nombre: 'Mamá' } }, base);
  assert.equal(d.decision, 'aprobar');
  assert.equal(d.preguntaAntes, false);
});

test('el umbral es configurable', () => {
  const d = revisar({ agente: 'memo', tipo: 'enviar', montoUSD: '40', contacto: { clave: 'mamalucia', nombre: 'Mamá' } }, base,
    { ...REGLAS_POR_DEFECTO, umbralPregunta: '20' });
  assert.equal(d.preguntaAntes, true);
});

test('contacto nuevo pregunta aunque el monto sea chico', () => {
  const d = revisar({ agente: 'memo', tipo: 'enviar', montoUSD: '10', contacto: { clave: 'desconocido', nombre: 'Pedro' } }, base);
  assert.equal(d.decision, 'aprobar');
  assert.equal(d.preguntaAntes, true);
  assert.match(d.razones.join(' '), /no está en tus contactos/);
});

test('contacto nuevo no pregunta si la persona lo apagó', () => {
  const d = revisar({ agente: 'memo', tipo: 'enviar', montoUSD: '10', contacto: { clave: 'desconocido', nombre: 'Pedro' } }, base,
    { ...REGLAS_POR_DEFECTO, contactosNuevosPreguntan: false });
  assert.equal(d.preguntaAntes, false);
});

test('duplicado: mismo monto y contacto en menos de 24 h bloquea', () => {
  const d = revisar({ agente: 'memo', tipo: 'enviar', montoUSD: '100', contacto: { clave: 'mamalucia', nombre: 'Mamá' } },
    { ...base, recientes: [{ clave: 'mamalucia', montoUSD: '100.00', cuando: '2026-11-29T09:00:00Z' }] });
  assert.equal(d.decision, 'vetar');
  assert.match(d.razones[0], /repetido/);
});

test('no es duplicado si pasaron más de 24 h o el monto cambia', () => {
  const ctx = { ...base, recientes: [{ clave: 'mamalucia', montoUSD: '100', cuando: '2026-11-28T09:00:00Z' }, { clave: 'mamalucia', montoUSD: '90', cuando: '2026-11-29T11:00:00Z' }] };
  const d = revisar({ agente: 'memo', tipo: 'enviar', montoUSD: '100', contacto: { clave: 'mamalucia', nombre: 'Mamá' } }, ctx);
  assert.notEqual(d.decision, 'vetar');
});

test('saldo insuficiente bloquea', () => {
  const d = revisar({ agente: 'memo', tipo: 'enviar', montoUSD: '2000', contacto: { clave: 'mamalucia', nombre: 'Mamá' } }, base);
  assert.equal(d.decision, 'vetar');
  assert.match(d.razones[0], /No te alcanza/);
});

test('un pago fijo puede usar su propia reserva', () => {
  const ctx = { ...base, saldoUSDT: '300', base: '300', impuestos: '100', pagosFijos: '200' };
  const fijo = revisar({ agente: 'memo', tipo: 'enviar', montoUSD: '150', contacto: { clave: 'mamalucia', nombre: 'Mamá' }, esPagoFijo: true }, ctx);
  assert.equal(fijo.decision, 'aprobar');
  const otro = revisar({ agente: 'memo', tipo: 'enviar', montoUSD: '150', contacto: { clave: 'mamalucia', nombre: 'Mamá' } }, ctx);
  assert.equal(otro.decision, 'vetar');
});

test('apartar para impuestos no saca plata y se aprueba', () => {
  const d = revisar({ agente: 'clara', tipo: 'apartar', montoUSD: '150' }, { ...base, base: '500' });
  assert.equal(d.decision, 'aprobar');
  assert.equal(d.montoFinal, '150.00');
  assert.equal(d.preguntaAntes, false);
});

test('monto cero o negativo se veta', () => {
  assert.equal(revisar({ agente: 'max', tipo: 'convertir', montoUSD: '0', monedaDestino: 'BRAt' }, base).decision, 'vetar');
});

test('los montos se cuidan como texto, sin errores de decimales', () => {
  const d = revisar({ agente: 'max', tipo: 'convertir', montoUSD: '0.30', monedaDestino: 'USDC' },
    { ...base, base: '0.30', impuestos: '0.10', pagosFijos: '0.10' });
  assert.equal(d.montoFinal, '0.10');
});

test('las razones no traen jerga técnica', () => {
  const d = revisar({ agente: 'max', tipo: 'convertir', montoUSD: '200', monedaDestino: 'BRAt' }, { ...base, base: '500', impuestos: '150', pagosFijos: '200' });
  for (const r of d.razones) assert.doesNotMatch(r, /belo_|error|code|null|undefined|NaN/i);
});
