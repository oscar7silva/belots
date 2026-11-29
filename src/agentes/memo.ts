// Memo, el Pagador. Se acuerda de lo fijo, revisa que alcance, prepara el envío
// y no da nada por hecho hasta verlo llegar.
import { formatoUSD } from '../dinero.js';
import type { Transaccion } from '../belo/port.js';
import type { Propuesta } from '../reglas/justo.js';
import type { PagoFijo } from './config.js';

export const MEMO = { nombre: 'Memo', rol: 'el Pagador', lema: 'Hasta no verlo llegar, no está hecho.' };

export function proponerPago(p: PagoFijo): { propuesta: Propuesta; texto: string } {
  return {
    propuesta: { agente: 'memo', tipo: 'enviar', montoUSD: p.montoUSD, contacto: { clave: p.clave, nombre: p.nombre }, esPagoFijo: true },
    texto: `Toca el pago de ${p.nombre}: ${formatoUSD(p.montoUSD)} el día ${p.dia}. Reviso que alcance y lo dejo listo.`,
  };
}

/** Pagos fijos que vencen mañana (para avisar un día antes). */
export function venceManana(pagos: PagoFijo[], hoy = new Date()): PagoFijo[] {
  const m = new Date(hoy); m.setDate(m.getDate() + 1);
  return pagos.filter((p) => p.dia === m.getDate());
}

/** Lo que Memo dice al ver cada estado de un envío o cambio. */
export function textoSeguimiento(tx: Transaccion, que: string): string | null {
  switch (tx.status) {
    case 'awaiting_approval': return `Belo te mandó una notificación para que apruebes ${que} en la app. Te espero.`;
    case 'pending': return `Aprobado. ${cap(que)} va en camino; lo sigo.`;
    case 'success': return `Llegó: ${que} quedó listo.`;
    case 'failed': {
      const s = tx.approval?.status;
      if (s === 'rejected') return `Lo rechazaste en la app de Belo. No se movió plata.`;
      if (s === 'expired') return `La aprobación en la app venció sin respuesta. No se movió plata.`;
      return `${cap(que)} no salió. Si ves algo raro, te armo el reclamo para soporte de Belo.`;
    }
  }
  return null;
}

/** Texto listo para pegar en soporte de Belo si un envío se traba o sale doble. */
export function armarReclamo(tx: Transaccion): string {
  return `Hola, equipo de Belo. Tengo un problema con un movimiento de mi cuenta.\n`
    + `Referencia: ${tx.id}\nFecha: ${new Date(tx.createdAt).toLocaleString('es-CO')}\n`
    + `Monto: ${tx.amount ?? '-'} ${tx.currency ?? ''}\nEstado que veo: ${tx.status}\n`
    + `¿Me ayudan a revisarlo? Gracias.`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
