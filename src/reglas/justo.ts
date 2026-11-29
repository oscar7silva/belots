// Justo, el Revisor Fiscal. Código puro: sin IA, sin red, sin azar.
// Recibe una propuesta de Clara, Max o Memo y el contexto de la cuenta, y devuelve
// aprobar / ajustar (con monto propuesto) / vetar, con la razón en español simple.
import { aCentavosAbajo, comparar, esCero, formatoUSD, mayor, minimo, noNegativo, porcentaje, restar, type Monto } from '../dinero.js';

export type Perfil = 'tranquilo' | 'normal' | 'atrevido';
export const TOPE_DEVALUABLES: Record<Perfil, number> = { tranquilo: 0, normal: 20, atrevido: 40 };
export const NOMBRE_PERFIL: Record<Perfil, string> = { tranquilo: 'Tranquilo', normal: 'Normal', atrevido: 'Atrevido' };

/** Monedas que pierden valor frente al dólar. */
export const MONEDAS_QUE_SE_DEVALUAN = new Set(['ARGt', 'BRAt', 'COLt', 'MEXt', 'CHLt', 'BOLt', 'PENt', 'ARS', 'BRL', 'COP', 'MXN']);

export interface ReglasJusto {
  /** Desde este monto (USD) siempre te pregunta. */
  umbralPregunta: Monto;
  /** Contactos nuevos siempre preguntan. */
  contactosNuevosPreguntan: boolean;
  /** Qué tan arriesgado (lo elige la persona en la tarjeta de Max). */
  perfil: Perfil;
}
export const REGLAS_POR_DEFECTO: ReglasJusto = { umbralPregunta: '50', contactosNuevosPreguntan: true, perfil: 'normal' };

export type TipoPropuesta = 'apartar' | 'convertir' | 'enviar' | 'pix';
export type NombreAgente = 'clara' | 'max' | 'memo';

export interface Propuesta {
  agente: NombreAgente;
  tipo: TipoPropuesta;
  /** Monto en dólares (USDT). */
  montoUSD: Monto;
  /** Para convertir: a qué moneda. */
  monedaDestino?: string;
  /** Para enviar/pix: a quién. `clave` = dirección/belotag/CVU/llave. */
  contacto?: { clave: string; nombre: string };
  /** Para enviar: si es uno de los pagos fijos que la persona declaró. */
  esPagoFijo?: boolean;
}

export interface MovimientoReciente { clave: string; montoUSD: Monto; cuando: string }

export interface ContextoJusto {
  /** USDT disponible en la cuenta. */
  saldoUSDT: Monto;
  /**
   * De dónde sale la plata. Si la propuesta usa un ingreso concreto (el pago que acaba de entrar),
   * `base` es ese ingreso y lo protegido es lo de ese ingreso. Si no, `base` es el saldo.
   */
  base: Monto;
  baseNombre?: string;
  /** Plata apartada para impuestos dentro de la base: intocable. */
  impuestos: Monto;
  /** Plata reservada para pagos fijos dentro de la base. */
  pagosFijos: Monto;
  /** Total del ahorro (base del tope en monedas que se devalúan). */
  ahorroTotal: Monto;
  /** Lo que ya está en monedas que se devalúan, en USD. */
  enDevaluables: Monto;
  /** Claves (belotag, CVU, dirección) de los contactos que ya existen. */
  contactosConocidos: string[];
  /** Envíos de las últimas horas (para detectar duplicados). */
  recientes: MovimientoReciente[];
  ahora?: Date;
}

export type Resultado = 'ok' | 'ajusta' | 'veta' | 'pregunta';
export interface ReglaAplicada { regla: string; resultado: Resultado; detalle: string }
export interface Dictamen {
  decision: 'aprobar' | 'ajustar' | 'vetar';
  montoOriginal: Monto;
  montoFinal: Monto;
  /** Razones en español simple, en orden de importancia (frases sin punto final; ver unirRazones). */
  razones: string[];
  reglas: ReglaAplicada[];
  /** true: te pregunta antes ("¿Le doy?"). false: queda listo y lo apruebas en la app de Belo. */
  preguntaAntes: boolean;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Une las razones en una frase: "A y B." */
export function unirRazones(r: string[]): string {
  if (!r.length) return '';
  const m = r.map((x, i) => (i === 0 ? x : x.charAt(0).toLowerCase() + x.slice(1)));
  return (m.length === 1 ? m[0] : m.slice(0, -1).join(', ') + ' y ' + m.at(-1)) + '.';
}

const VENTANA_DUPLICADO_MS = 24 * 3600_000;

export function revisar(p: Propuesta, ctx: ContextoJusto, reglas: ReglasJusto = REGLAS_POR_DEFECTO): Dictamen {
  const reglasAplicadas: ReglaAplicada[] = [];
  const razones: string[] = [];
  const original = aCentavosAbajo(p.montoUSD);
  let monto = original;
  let veto = false;
  let pregunta = false;
  const usd = formatoUSD;

  const vetar = (regla: string, detalle: string) => {
    veto = true; reglasAplicadas.push({ regla, resultado: 'veta', detalle }); razones.push(detalle);
  };

  if (!mayor(original, '0')) {
    vetar('monto', 'El monto tiene que ser mayor que cero');
    return cerrar();
  }

  // Apartar es solo llevar las cuentas (no sale plata de la cuenta).
  if (p.tipo === 'apartar') {
    if (mayor(original, ctx.base)) {
      monto = aCentavosAbajo(ctx.base);
      reglasAplicadas.push({ regla: 'apartar', resultado: 'ajusta', detalle: `No se puede apartar más de lo que entró (${usd(ctx.base)}).` });
      razones.push(`No se puede apartar más de lo que entró: aparto ${usd(monto)}`);
    } else {
      reglasAplicadas.push({ regla: 'apartar', resultado: 'ok', detalle: 'Apartar no saca plata de tu cuenta.' });
    }
    return cerrar();
  }

  // 1. Saldo insuficiente → bloquea.
  if (mayor(original, ctx.saldoUSDT)) {
    vetar('saldo', `No te alcanza: quiere usar ${usd(original)} y tienes ${usd(ctx.saldoUSDT)} disponibles`);
  } else {
    reglasAplicadas.push({ regla: 'saldo', resultado: 'ok', detalle: 'Te alcanza el saldo.' });
  }

  // 2. Duplicado: mismo monto al mismo contacto en menos de 24 h → bloquea.
  if (p.contacto && (p.tipo === 'enviar' || p.tipo === 'pix')) {
    const t = (ctx.ahora ?? new Date()).getTime();
    const dup = ctx.recientes.find((m) => m.clave === p.contacto!.clave && comparar(m.montoUSD, original) === 0
      && t - new Date(m.cuando).getTime() < VENTANA_DUPLICADO_MS);
    if (dup) {
      const horas = Math.max(1, Math.round((t - new Date(dup.cuando).getTime()) / 3600_000));
      vetar('duplicado', `Parece repetido: hace ${horas} h ya se le mandaron ${usd(original)} a ${p.contacto.nombre}`);
    } else {
      reglasAplicadas.push({ regla: 'duplicado', resultado: 'ok', detalle: 'No está repetido.' });
    }
  }

  // 3. Plata de impuestos (y de pagos fijos) → no se toca.
  const protegidoFijos = p.esPagoFijo ? '0' : ctx.pagosFijos; // un pago fijo sí puede usar su propia reserva
  const libre = noNegativo(restar(restar(ctx.base, ctx.impuestos), protegidoFijos));
  if (mayor(monto, libre)) {
    const exceso = restar(monto, libre);
    const deImpuestos = minimo(exceso, ctx.impuestos);
    const deFijos = noNegativo(restar(exceso, deImpuestos));
    const partes: string[] = [];
    if (mayor(deImpuestos, '0')) partes.push(`${usd(deImpuestos)} de esos ${usd(original)} son de impuestos`);
    if (mayor(deFijos, '0')) partes.push(`${usd(deFijos)} son de tus pagos fijos`);
    const detalle = partes.join(' y ') || `se pasaba de lo que tienes libre`;
    if (mayor(libre, '0')) {
      monto = aCentavosAbajo(libre);
      reglasAplicadas.push({ regla: 'impuestos', resultado: 'ajusta', detalle: `Tocaba plata apartada: ${detalle}.` });
      razones.push(cap(detalle));
    } else {
      vetar('impuestos', `Toda esa plata está apartada: ${detalle}`);
    }
  } else {
    reglasAplicadas.push({ regla: 'impuestos', resultado: 'ok', detalle: 'No toca la plata de impuestos ni la de pagos fijos.' });
  }

  // 4. Tope en monedas que se devalúan según el perfil.
  if (p.tipo === 'convertir' && p.monedaDestino && MONEDAS_QUE_SE_DEVALUAN.has(p.monedaDestino)) {
    const pct = TOPE_DEVALUABLES[reglas.perfil];
    const tope = porcentaje(ctx.ahorroTotal, pct);
    const cabe = noNegativo(restar(tope, ctx.enDevaluables));
    const perfil = NOMBRE_PERFIL[reglas.perfil];
    if (pct === 0) {
      vetar('tope', `Tu perfil es ${perfil}: nada de tu ahorro va a monedas que se devalúan`);
    } else if (mayor(monto, cabe)) {
      const limite = `máximo ${pct} % de tu ahorro en monedas que se devalúan (${usd(tope)})`;
      if (mayor(cabe, '0')) {
        monto = aCentavosAbajo(minimo(monto, cabe));
        reglasAplicadas.push({ regla: 'tope', resultado: 'ajusta', detalle: `Se pasaba de tu límite: ${limite}.` });
        razones.push(`Se pasaba de tu límite: ${limite}`);
      } else {
        vetar('tope', `Ya llegaste a tu límite: ${limite}, y ya tienes ${usd(ctx.enDevaluables)} ahí`);
      }
    } else {
      reglasAplicadas.push({ regla: 'tope', resultado: 'ok', detalle: `Cabe en tu límite de ${pct} % (perfil ${perfil}).` });
    }
  }

  // 5. Contacto nuevo → pregunta.
  if (p.contacto && (p.tipo === 'enviar' || p.tipo === 'pix')) {
    const nuevo = !ctx.contactosConocidos.includes(p.contacto.clave);
    if (nuevo && reglas.contactosNuevosPreguntan) {
      pregunta = true;
      reglasAplicadas.push({ regla: 'contacto', resultado: 'pregunta', detalle: `${p.contacto.nombre} no está en tus contactos.` });
      razones.push(`${p.contacto.nombre} no está en tus contactos, así que te pregunto`);
    } else {
      reglasAplicadas.push({ regla: 'contacto', resultado: 'ok', detalle: nuevo ? 'Contacto nuevo (tu regla dice que no pregunte).' : 'Es un contacto tuyo.' });
    }
  }

  // 6. Umbral: desde cierto monto siempre pregunta.
  if (!veto) {
    if (comparar(monto, reglas.umbralPregunta) > 0) {
      pregunta = true;
      reglasAplicadas.push({ regla: 'umbral', resultado: 'pregunta', detalle: `Pasa de ${usd(reglas.umbralPregunta)}: siempre te pregunto.` });
    } else {
      reglasAplicadas.push({ regla: 'umbral', resultado: 'ok', detalle: `No pasa de ${usd(reglas.umbralPregunta)}.` });
    }
  }

  return cerrar();

  function cerrar(): Dictamen {
    const ajustado = !veto && comparar(monto, original) < 0;
    if (veto) monto = '0.00';
    if (ajustado) pregunta = true; // si Justo cambió el monto, la persona decide
    return {
      decision: veto ? 'vetar' : ajustado ? 'ajustar' : 'aprobar',
      montoOriginal: original,
      montoFinal: esCero(monto) ? '0.00' : aCentavosAbajo(monto),
      razones,
      reglas: reglasAplicadas,
      preguntaAntes: veto ? false : pregunta,
    };
  }
}
