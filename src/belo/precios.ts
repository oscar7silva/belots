// Precios públicos de Belo (https://api.belo.app/public/price). Sin autenticación.
// Se guardan 60 s en memoria; si no hay red, se usan precios de respaldo.

export interface Par { pairCode: string; ask: string; bid: string }

// Respaldo aproximado (unidades de moneda local por 1 USDT).
const RESPALDO: Record<string, { ask: string; bid: string }> = {
  'USDT/ARGt': { ask: '1751', bid: '1733' },
  'USDT/BRAt': { ask: '5.70', bid: '5.62' },
  'USDT/COLt': { ask: '3480', bid: '3420' },
  'USDT/MEXt': { ask: '19.70', bid: '19.40' },
};

let cache: { cuando: number; pares: Par[] } | null = null;

export async function preciosPublicos(): Promise<Par[]> {
  if (cache && Date.now() - cache.cuando < 60_000) return cache.pares;
  try {
    const r = await fetch('https://api.belo.app/public/price', { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(String(r.status));
    const pares = (await r.json()) as Par[];
    cache = { cuando: Date.now(), pares };
    return pares;
  } catch {
    return cache?.pares ?? [];
  }
}

/**
 * Cuántas unidades de `moneda` da 1 USDT (precio de compra y de venta).
 * Belo publica casi todo contra ARS, así que se cruza: USDT/ARS ÷ MONEDA/ARS.
 */
export async function precioUSDT(moneda: string): Promise<{ ask: string; bid: string; fuente: 'belo' | 'respaldo' }> {
  if (moneda === 'USDT' || moneda === 'USDC') return { ask: '1', bid: '1', fuente: 'belo' };
  const pares = await preciosPublicos();
  const directo = pares.find((p) => p.pairCode === `USDT/${moneda}`);
  if (directo) return { ask: directo.ask, bid: directo.bid, fuente: 'belo' };
  const usdtArs = pares.find((p) => p.pairCode === 'USDT/ARS');
  if (moneda === 'ARGt' && usdtArs) return { ask: usdtArs.ask, bid: usdtArs.bid, fuente: 'belo' };
  const monArs = pares.find((p) => p.pairCode === `${moneda}/ARS`);
  if (usdtArs && monArs) {
    const ask = Number(usdtArs.ask) / Number(monArs.bid);
    const bid = Number(usdtArs.bid) / Number(monArs.ask);
    // Solo para mostrar/cotizar en el simulado; los montos se guardan como texto.
    return { ask: ask.toFixed(6), bid: bid.toFixed(6), fuente: 'belo' };
  }
  const r = RESPALDO[`USDT/${moneda}`];
  if (r) return { ...r, fuente: 'respaldo' };
  throw new Error(`Sin precio para ${moneda}`);
}
