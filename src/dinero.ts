// Montos como texto decimal ("1500.00"), como exige Belo.
// Las cuentas se hacen con enteros (BigInt) a 8 decimales: nunca con float.

const ESCALA = 8;
const FACTOR = 10n ** BigInt(ESCALA);

export type Monto = string;

export function aUnidades(m: Monto | number): bigint {
  const s = typeof m === 'number' ? m.toFixed(ESCALA) : String(m).trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`Monto inválido: ${s}`);
  const neg = s.startsWith('-');
  const [ent, dec = ''] = (neg ? s.slice(1) : s).split('.');
  const decRelleno = (dec + '0'.repeat(ESCALA)).slice(0, ESCALA);
  const v = BigInt(ent) * FACTOR + BigInt(decRelleno);
  return neg ? -v : v;
}

export function deUnidades(u: bigint, decimales = 2): Monto {
  const neg = u < 0n;
  let a = neg ? -u : u;
  // redondeo a `decimales`
  const corte = 10n ** BigInt(ESCALA - decimales);
  a = ((a + corte / 2n) / corte) * corte;
  const ent = a / FACTOR;
  const dec = (a % FACTOR).toString().padStart(ESCALA, '0').slice(0, decimales);
  return (neg && a !== 0n ? '-' : '') + ent.toString() + (decimales > 0 ? '.' + dec : '');
}

export const sumar = (...ms: Monto[]): Monto => deUnidades(ms.reduce((t, m) => t + aUnidades(m), 0n), 8);
export const restar = (a: Monto, b: Monto): Monto => deUnidades(aUnidades(a) - aUnidades(b), 8);
export const comparar = (a: Monto, b: Monto): number => {
  const d = aUnidades(a) - aUnidades(b);
  return d === 0n ? 0 : d > 0n ? 1 : -1;
};
export const mayor = (a: Monto, b: Monto) => comparar(a, b) > 0;
export const menorOIgual = (a: Monto, b: Monto) => comparar(a, b) <= 0;
export const minimo = (...ms: Monto[]): Monto => ms.reduce((x, y) => (comparar(x, y) <= 0 ? x : y));
export const maximo = (...ms: Monto[]): Monto => ms.reduce((x, y) => (comparar(x, y) >= 0 ? x : y));
export const esCero = (a: Monto) => aUnidades(a) === 0n;
export const noNegativo = (a: Monto): Monto => (comparar(a, '0') < 0 ? '0' : a);

/** Porcentaje entero o decimal ("30", "17.3") de un monto. */
export function porcentaje(m: Monto, pct: number | string): Monto {
  const p = aUnidades(String(pct));
  return deUnidades((aUnidades(m) * p) / (100n * FACTOR), 8);
}

/** Multiplica un monto por un precio (texto decimal). */
export function multiplicar(m: Monto, precio: string): Monto {
  return deUnidades((aUnidades(m) * aUnidades(precio)) / FACTOR, 8);
}
export function dividir(m: Monto, precio: string): Monto {
  const p = aUnidades(precio);
  if (p === 0n) throw new Error('División por cero');
  return deUnidades((aUnidades(m) * FACTOR) / p, 8);
}

/** Recorta a 2 decimales, hacia abajo (para no proponer más de lo que hay). */
export function aCentavosAbajo(m: Monto): Monto {
  const u = aUnidades(m);
  const corte = 10n ** BigInt(ESCALA - 2);
  const r = u >= 0n ? (u / corte) * corte : -((-u + corte - 1n) / corte) * corte;
  return deUnidades(r, 2);
}

/** "$1.234,50" estilo latino, para mostrar a la persona. */
export function formatoUSD(m: Monto): string {
  return '$' + formatoNumero(m, 2);
}
export function formatoNumero(m: Monto, decimales = 2): string {
  const s = deUnidades(aUnidades(m), decimales);
  const neg = s.startsWith('-');
  const [ent, dec] = (neg ? s.slice(1) : s).split('.');
  const entMiles = ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dTxt = dec && !/^0+$/.test(dec) ? ',' + dec : '';
  return (neg ? '-' : '') + entMiles + dTxt;
}
