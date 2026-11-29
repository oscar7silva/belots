// Lo que la persona decide de cada agente: interruptor, modo y máximo 3 ajustes simples.
import type { Perfil } from '../reglas/justo.js';

export type Modo = 'ensayo' | 'prepara_y_pregunta';

export interface PagoFijo {
  id: string;
  nombre: string;          // "Mamá"
  clave: string;           // belotag / CVU / dirección del contacto
  addressType: string;     // BELOTAG, CVU, ...
  moneda: string;          // moneda en que se envía (USDT, ARGt)
  montoUSD: string;        // cuánto, en dólares
  dia: number;             // día del mes
}

export interface ConfigEquipo {
  clara: { encendido: boolean; modo: Modo; pctImpuestos: number; resumen: 'semanal' | 'mensual' };
  max: { encendido: boolean; modo: Modo; pctAhorro: number; perfil: Perfil };
  memo: { encendido: boolean; modo: Modo; pagosFijos: PagoFijo[]; avisarDiaAntes: boolean };
  justo: { encendido: true; umbral: string; contactosNuevosPreguntan: boolean };
}

/** Por dónde puede pagar Memo un pago fijo. */
export const MEDIOS: Record<string, { addressType: string; moneda: string; patron: RegExp; error: string }> = {
  belotag: { addressType: 'BELOTAG', moneda: 'USDT', patron: /^[a-zA-Z0-9._-]{3,40}$/, error: 'Ese usuario de Belo no parece válido' },
  cvu: { addressType: 'CVU', moneda: 'ARGt', patron: /^\d{22}$/, error: 'El CVU tiene 22 números' },
  alias: { addressType: 'ALIAS', moneda: 'ARGt', patron: /^[a-zA-Z0-9.-]{6,20}$/, error: 'Ese alias no parece válido' },
};

export function configInicial(modoBelo: 'simulado' | 'real'): ConfigEquipo {
  // En el simulado vienen en "Prepara y me pregunta" para que se vea el ciclo completo.
  // En la cuenta real arrancan en "Ensayo": dicen qué harían, sin tocar nada.
  const modo: Modo = modoBelo === 'simulado' ? 'prepara_y_pregunta' : 'ensayo';
  return {
    clara: { encendido: true, modo, pctImpuestos: 30, resumen: 'mensual' },
    max: { encendido: true, modo, pctAhorro: 20, perfil: 'normal' },
    memo: {
      encendido: true, modo, avisarDiaAntes: true,
      pagosFijos: modoBelo === 'simulado' ? [
        { id: 'mama', nombre: 'Mamá', clave: 'mamalucia', addressType: 'BELOTAG', moneda: 'USDT', montoUSD: '100', dia: 5 },
        { id: 'arriendo', nombre: 'Arriendo', clave: '0000003100010000000001', addressType: 'CVU', moneda: 'ARGt', montoUSD: '100', dia: 10 },
      ] : [],
    },
    justo: { encendido: true, umbral: '50', contactosNuevosPreguntan: true },
  };
}

/** Valida y aplica un cambio parcial que viene del panel o de WhatsApp. */
export function aplicarCambio(c: ConfigEquipo, agente: string, cambio: Record<string, unknown>): string | null {
  const num = (v: unknown, min: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 100) / 100 : null;
  };
  const modo = (v: unknown) => (v === 'ensayo' || v === 'prepara_y_pregunta' ? v : null);
  const bool = (v: unknown) => (typeof v === 'boolean' ? v : null);
  switch (agente) {
    case 'clara': {
      if ('encendido' in cambio) { const b = bool(cambio.encendido); if (b === null) return 'Valor inválido'; c.clara.encendido = b; }
      if ('modo' in cambio) { const m = modo(cambio.modo); if (!m) return 'Modo inválido'; c.clara.modo = m; }
      if ('pctImpuestos' in cambio) { const n = num(cambio.pctImpuestos, 0, 60); if (n === null) return 'El % de impuestos va de 0 a 60'; c.clara.pctImpuestos = n; }
      if ('resumen' in cambio) { if (cambio.resumen !== 'semanal' && cambio.resumen !== 'mensual') return 'Resumen semanal o mensual'; c.clara.resumen = cambio.resumen; }
      return null;
    }
    case 'max': {
      if ('encendido' in cambio) { const b = bool(cambio.encendido); if (b === null) return 'Valor inválido'; c.max.encendido = b; }
      if ('modo' in cambio) { const m = modo(cambio.modo); if (!m) return 'Modo inválido'; c.max.modo = m; }
      if ('pctAhorro' in cambio) { const n = num(cambio.pctAhorro, 0, 80); if (n === null) return 'El % de ahorro va de 0 a 80'; c.max.pctAhorro = n; }
      if ('perfil' in cambio) { if (!['tranquilo', 'normal', 'atrevido'].includes(String(cambio.perfil))) return 'Perfil inválido'; c.max.perfil = cambio.perfil as Perfil; }
      return null;
    }
    case 'memo': {
      if ('encendido' in cambio) { const b = bool(cambio.encendido); if (b === null) return 'Valor inválido'; c.memo.encendido = b; }
      if ('modo' in cambio) { const m = modo(cambio.modo); if (!m) return 'Modo inválido'; c.memo.modo = m; }
      if ('avisarDiaAntes' in cambio) { const b = bool(cambio.avisarDiaAntes); if (b === null) return 'Valor inválido'; c.memo.avisarDiaAntes = b; }
      if ('pagosFijos' in cambio) {
        const lista = cambio.pagosFijos;
        if (!Array.isArray(lista) || lista.length > 10) return 'Lista de pagos inválida';
        const limpios: PagoFijo[] = [];
        for (const p of lista as any[]) {
          const monto = num(p?.montoUSD, 0.01, 100000); const dia = num(p?.dia, 1, 31);
          if (monto === null || dia === null) return 'Cada pago necesita monto y día válidos';
          const existente = c.memo.pagosFijos.find((x) => x.id === p?.id);
          if (existente) { limpios.push({ ...existente, montoUSD: String(monto), dia: Math.round(dia) }); continue; }
          // Pago nuevo: a quién y por dónde.
          const nombre = String(p?.nombre ?? '').trim().slice(0, 40);
          const clave = String(p?.clave ?? '').trim().replace(/^@/, '');
          const via = MEDIOS[String(p?.medio)];
          if (!nombre) return 'Ponle un nombre al pago';
          if (!via) return 'Elige por dónde se paga';
          if (!via.patron.test(clave)) return via.error;
          limpios.push({ id: 'p' + Date.now().toString(36) + limpios.length, nombre, clave, addressType: via.addressType, moneda: via.moneda, montoUSD: String(monto), dia: Math.round(dia) });
        }
        c.memo.pagosFijos = limpios;
      }
      return null;
    }
    case 'justo': {
      if ('encendido' in cambio && cambio.encendido === false) return 'Justo no se apaga: es el que te cuida.';
      if ('umbral' in cambio) { const n = num(cambio.umbral, 1, 100000); if (n === null) return 'Monto inválido'; c.justo.umbral = String(n); }
      if ('contactosNuevosPreguntan' in cambio) { const b = bool(cambio.contactosNuevosPreguntan); if (b === null) return 'Valor inválido'; c.justo.contactosNuevosPreguntan = b; }
      return null;
    }
  }
  return 'Agente desconocido';
}
