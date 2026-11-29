import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BeloSimulado } from '../src/belo/simulado.js';
import { Equipo } from '../src/equipo.js';
import { BeloReal } from '../src/belo/real.js';
import { ErrorBelo } from '../src/belo/port.js';

process.env.WHATSAPP_DRY_RUN = '1';
process.env.BELOTS_SIN_IA = '1';
process.env.BELOTS_DATOS = '/tmp/belots-prueba';

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function hasta(f: () => boolean, ms = 8000) {
  const t = Date.now();
  while (!f()) { if (Date.now() - t > ms) throw new Error('tiempo agotado'); await esperar(50); }
}

test('la escena completa: $500 → Clara aparta $150 → Max quiere $200 → Vigo deja $100 → sí → llegó', async () => {
  const sim = new BeloSimulado({ aprobacionApp: 200, liquidacion: 200 });
  const eq = new Equipo({ sim, real: null });
  await eq.simularEscena('500');
  const f1 = await eq.foto();
  const textos = f1.eventos.map((e) => `${e.quien}: ${e.texto}`).join('\n');
  assert.match(textos, /clara: .*Aparto \$150/);
  assert.match(textos, /max: Quiero pasar \$200 a reales/);
  assert.match(textos, /justo: Lo ajusto a \$100/);
  const msg = f1.eventos.filter((e) => e.tipo === 'mensaje').at(-1)!.texto;
  assert.match(msg, /Max quería pasar \$200 a reales/);
  assert.match(msg, /\$50 de esos \$200 son de impuestos/);
  assert.match(msg, /Vigo lo bajó a \$100/);
  assert.match(msg, /¿Quieres que lo hagamos\?/);
  assert.doesNotMatch(msg, /belo_|code|null|undefined|NaN/);
  assert.equal(f1.sobres.impuestos, '480.00000000');
  const pe = f1.pendientes[0];
  assert.equal(pe.estado, 'esperando');
  assert.equal(pe.dictamen.montoFinal, '100.00');

  await eq.decidir(pe.id, 'si', 'panel');
  await hasta(() => eq.st.pendientes[0].estado === 'llego');
  const f2 = await eq.foto();
  const brl = f2.saldos.find((s) => s.moneda === 'BRAt')!;
  assert.ok(Number(brl.disponible) > 400, `recibió reales: ${brl.disponible}`);
  const usdt = f2.saldos.find((s) => s.moneda === 'USDT')!;
  assert.equal(Number(usdt.disponible), 1400);
  assert.match(f2.eventos.map((e) => e.texto).join('\n'), /Llegó/);
});

test('decir que no: no se mueve plata', async () => {
  const sim = new BeloSimulado({ aprobacionApp: 100, liquidacion: 100 });
  const eq = new Equipo({ sim, real: null });
  await eq.simularEscena('500');
  const pe = eq.st.pendientes[0];
  await eq.decidir(pe.id, 'no', 'panel');
  assert.equal(pe.estado, 'rechazada');
  const usdt = (await sim.getBalances()).data.find((s) => s.currencyCode === 'USDT')!;
  assert.equal(Number(usdt.available), 1500);
});

test('Memo: el pago de mamá pregunta (pasa de $50) y el repetido se bloquea', async () => {
  const sim = new BeloSimulado({ aprobacionApp: 100, liquidacion: 100 });
  const eq = new Equipo({ sim, real: null });
  await eq.pagarFijo('mama');
  const pe = eq.st.pendientes[0];
  assert.equal(pe.estado, 'esperando');
  await eq.decidir(pe.id, 'si', 'whatsapp');
  await hasta(() => pe.estado === 'llego');
  await eq.pagarFijo('mama');
  const ultimo = eq.st.eventos.filter((e) => e.quien === 'justo').at(-1)!;
  assert.equal(ultimo.decision, 'vetar');
  assert.match(ultimo.texto, /repetido/);
});

test('perfil Tranquilo: Max no puede mover nada a reales', async () => {
  const eq = new Equipo({ sim: new BeloSimulado({ aprobacionApp: 0, liquidacion: 0 }), real: null });
  eq.cambiarConfig('max', { perfil: 'tranquilo' });
  await eq.simularEscena('500');
  const msg = eq.st.eventos.filter((e) => e.tipo === 'mensaje').at(-1)!.texto;
  assert.match(msg, /Tranquilo/);
  assert.match(msg, /No se movió nada/);
  assert.equal(eq.st.pendientes.length, 0);
});

test('modo ensayo: dice qué haría sin tocar nada', async () => {
  const sim = new BeloSimulado({ aprobacionApp: 0, liquidacion: 0 });
  const eq = new Equipo({ sim, real: null });
  eq.cambiarConfig('max', { modo: 'ensayo' });
  await eq.simularEscena('500');
  const msg = eq.st.eventos.filter((e) => e.tipo === 'mensaje').at(-1)!.texto;
  assert.match(msg, /Solo te aviso/);
  assert.equal(eq.st.pendientes.length, 0);
});

test('Vigo no se apaga', () => {
  const eq = new Equipo({ sim: new BeloSimulado(), real: null });
  assert.match(eq.cambiarConfig('justo', { encendido: false })!, /no se apaga/);
});

test('WhatsApp: "sí" aprueba lo pendiente y "prende a Max" cambia la tarjeta', async () => {
  const sim = new BeloSimulado({ aprobacionApp: 100, liquidacion: 100 });
  const eq = new Equipo({ sim, real: null });
  eq.cambiarConfig('max', { encendido: false });
  await eq.alMensaje('prende a Max');
  assert.equal(eq.cfg.max.encendido, true);
  await eq.simularEscena('500');
  await eq.alMensaje('Sí, dale');
  await hasta(() => eq.st.pendientes[0].estado === 'llego');
});

test('Belo real: confirmar está bloqueado por defecto y no llama al servidor', async () => {
  let llamadas = 0;
  const falso = { llamar: async () => { llamadas++; return {}; } } as any;
  const real = new BeloReal(falso, false);
  real.autorizar('00000000-0000-0000-0000-000000000000');
  for (const f of [() => real.confirmSwap({ transactionId: '00000000-0000-0000-0000-000000000000' }),
    () => real.confirmTransfer({ transactionId: '00000000-0000-0000-0000-000000000000' }),
    () => real.confirmPixPayout({ transactionId: '00000000-0000-0000-0000-000000000000' }),
    () => real.acceptPixPayoutTerms()]) {
    await assert.rejects(f(), ErrorBelo);
  }
  assert.equal(llamadas, 0);
});

test('Belo real: aun habilitado, confirmar exige el sí del humano para esa cotización', async () => {
  let llamadas = 0;
  const falso = { llamar: async () => { llamadas++; return { id: 'x', status: 'awaiting_approval' }; } } as any;
  const real = new BeloReal(falso, true);
  await assert.rejects(real.confirmSwap({ transactionId: 'a' }), /no tiene tu sí/);
  real.autorizar('a');
  await real.confirmSwap({ transactionId: 'a' });
  await assert.rejects(real.confirmSwap({ transactionId: 'a' }), /no tiene tu sí/); // se usa una sola vez
  assert.equal(llamadas, 1);
});

test('Memo: agregar y quitar pagos fijos con validación', () => {
  const eq = new Equipo({ sim: new BeloSimulado(), real: null });
  const actuales = eq.cfg.memo.pagosFijos.map((p) => ({ id: p.id, montoUSD: p.montoUSD, dia: p.dia }));
  assert.match(eq.cambiarConfig('memo', { pagosFijos: [...actuales, { nombre: 'Hermano', medio: 'cvu', clave: '123', montoUSD: 30, dia: 3 }] })!, /22 números/);
  assert.equal(eq.cambiarConfig('memo', { pagosFijos: [...actuales, { nombre: 'Hermano', medio: 'belotag', clave: '@hermano', montoUSD: 30, dia: 3 }] }), null);
  const nuevo = eq.cfg.memo.pagosFijos.at(-1)!;
  assert.equal(nuevo.clave, 'hermano');
  assert.equal(nuevo.addressType, 'BELOTAG');
  assert.equal(eq.cambiarConfig('memo', { pagosFijos: actuales }), null);
  assert.equal(eq.cfg.memo.pagosFijos.length, 2);
});

test('pagar a un pago fijo nuevo pregunta por ser contacto nuevo', async () => {
  const eq = new Equipo({ sim: new BeloSimulado({ aprobacionApp: 0, liquidacion: 0 }), real: null });
  eq.cambiarConfig('memo', { pagosFijos: [{ nombre: 'Hermano', medio: 'belotag', clave: 'hermano', montoUSD: 20, dia: 3 }] });
  await eq.pagarFijo(eq.cfg.memo.pagosFijos[0].id);
  const justo = eq.st.eventos.filter((e) => e.quien === 'justo').at(-1)!;
  assert.match(justo.texto, /no está en tus contactos/);
  assert.equal(eq.st.pendientes[0].estado, 'esperando');
});
