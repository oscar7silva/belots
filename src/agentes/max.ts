// Max, el Inversionista. Compara cuánto rinde cada moneda contra cuánto se devalúa
// y propone dónde dejar el ahorro. Es optimista a propósito: Justo es quien lo frena.
import { aCentavosAbajo, formatoUSD, porcentaje, type Monto } from '../dinero.js';
import type { Saldo } from '../belo/port.js';
import type { Propuesta } from '../reglas/justo.js';
import type { ConfigEquipo } from './config.js';

export const MAX = { nombre: 'Max', rol: 'el Inversionista', lema: 'Que tu plata trabaje.' };

/** Devaluación estimada a 12 meses frente al dólar (supuesto editable, no viene de Belo). */
export const DEVALUACION_ESTIMADA: Record<string, number> = { USDT: 0, USDC: 0, BRAt: 6, COLt: 5, MEXt: 4, ARGt: 25 };
export const NOMBRE_MONEDA: Record<string, string> = {
  USDT: 'dólares', USDC: 'dólares (USDC)', BRAt: 'reales', COLt: 'pesos colombianos', MEXt: 'pesos mexicanos', ARGt: 'pesos argentinos',
};

export interface OpcionRendimiento { moneda: string; nombre: string; rinde: number; devaluacion: number; neto: number }

/** Lee el rendimiento real de cada moneda (de los saldos de Belo) y le resta la devaluación estimada. */
export function compararMonedas(saldos: Saldo[]): OpcionRendimiento[] {
  const out: OpcionRendimiento[] = [];
  for (const s of saldos) {
    if (!(s.currencyCode in DEVALUACION_ESTIMADA)) continue;
    const rinde = parseFloat((s.yield?.totalYield ?? s.yield?.rate ?? '0').replace('%', '')) || 0;
    const devaluacion = DEVALUACION_ESTIMADA[s.currencyCode];
    out.push({ moneda: s.currencyCode, nombre: NOMBRE_MONEDA[s.currencyCode] ?? s.currencyCode, rinde, devaluacion, neto: Math.round((rinde - devaluacion) * 100) / 100 });
  }
  return out.sort((a, b) => b.neto - a.neto);
}

const pct = (n: number) => String(n).replace('.', ',') + ' %';

export function proponerInversion(ingresoUSD: Monto, saldos: Saldo[], cfg: ConfigEquipo['max']):
  { propuesta: Propuesta | null; texto: string; opciones: OpcionRendimiento[] } {
  const opciones = compararMonedas(saldos);
  const mejor = opciones[0];
  const dolar = opciones.find((o) => o.moneda === 'USDT');
  if (!mejor || mejor.moneda === 'USDT' || (dolar && mejor.neto <= dolar.neto)) {
    return { propuesta: null, opciones, texto: `Hoy lo que más rinde, descontando la devaluación, sigue siendo dejarlo en dólares (${pct(dolar?.rinde ?? 0)}). No muevo nada.` };
  }
  // Max es ambicioso: quiere mover el doble de tu % de ahorro de este pago.
  const monto = aCentavosAbajo(porcentaje(ingresoUSD, cfg.pctAhorro * 2));
  return {
    opciones,
    propuesta: { agente: 'max', tipo: 'convertir', montoUSD: monto, monedaDestino: mejor.moneda },
    texto: `Quiero pasar ${formatoUSD(monto)} a ${mejor.nombre}: rinden ${pct(mejor.rinde)} al año y, aun restando lo que se suelen devaluar (cerca de ${pct(mejor.devaluacion)}), te dejan más que los dólares (${pct(dolar?.rinde ?? 0)}).`,
  };
}
