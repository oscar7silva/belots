// Clara, la Contadora. Aparta los impuestos de cada pago y lleva las cuentas en simple.
import { aCentavosAbajo, formatoUSD, porcentaje, sumar, type Monto } from '../dinero.js';
import type { Transaccion } from '../belo/port.js';
import type { Propuesta } from '../reglas/justo.js';
import type { ConfigEquipo } from './config.js';

export const CLARA = { nombre: 'Clara', rol: 'la Contadora', lema: 'Cuentas claras.' };

export function proponerApartado(ingresoUSD: Monto, cfg: ConfigEquipo['clara']): { propuesta: Propuesta; texto: string } {
  const monto = aCentavosAbajo(porcentaje(ingresoUSD, cfg.pctImpuestos));
  return {
    propuesta: { agente: 'clara', tipo: 'apartar', montoUSD: monto },
    texto: `Entraron ${formatoUSD(ingresoUSD)}. Aparto ${formatoUSD(monto)} (${cfg.pctImpuestos} %) para impuestos, en dólares. Esa plata no se toca.`,
  };
}

export interface Resumen {
  periodo: string; ingresos: Monto; comisiones: Monto; enviado: Monto; apartadoImpuestos: Monto; movimientos: number; texto: string;
}

/** Resumen simple del periodo a partir de los movimientos de Belo. */
export function resumir(txs: Transaccion[], apartadoImpuestos: Monto, periodo: 'semanal' | 'mensual', hoy = new Date()): Resumen {
  const desde = new Date(hoy);
  if (periodo === 'semanal') desde.setDate(desde.getDate() - 7); else desde.setDate(1);
  desde.setHours(0, 0, 0, 0);
  const delPeriodo = txs.filter((t) => new Date(t.createdAt) >= desde && t.status === 'success');
  let ingresos = '0', comisiones = '0', enviado = '0';
  for (const t of delPeriodo) {
    const usd = t.currency === 'USDT' || t.currency === 'USDC';
    if (t.type === 'deposit' && usd && t.amount) ingresos = sumar(ingresos, t.amount);
    if (t.receipt?.fee && (t.receipt.feeCurrency === 'USDT' || t.receipt.feeCurrency === 'USDC')) comisiones = sumar(comisiones, t.receipt.fee);
    if ((t.type === 'transfer' || t.type === 'pix_payout') && usd && t.amount) enviado = sumar(enviado, t.amount);
  }
  const nombre = periodo === 'semanal' ? 'Esta semana' : 'Este mes';
  const texto = `${nombre} ganaste ${formatoUSD(ingresos)}, pagaste ${formatoUSD(comisiones)} en comisiones, enviaste ${formatoUSD(enviado)} en dólares y tienes ${formatoUSD(apartadoImpuestos)} apartados para impuestos.`;
  return { periodo: nombre, ingresos, comisiones, enviado, apartadoImpuestos, movimientos: delPeriodo.length, texto };
}
