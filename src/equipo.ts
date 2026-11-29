// El ciclo de Belots: algo pasa → Clara/Max/Memo proponen → Vigo revisa →
// sale UN mensaje al humano → el humano decide → Belo pide la aprobación en su app →
// Memo lo sigue hasta que llega. Toda decisión de dinero es determinista.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { aCentavosAbajo, dividir, formatoNumero, formatoUSD, porcentaje, sumar, type Monto } from './dinero.js';
import type { BeloPort, Saldo, Transaccion } from './belo/port.js';
import { ErrorBelo } from './belo/port.js';
import { ErrorHerramienta } from './belo/mcp.js';
import { BeloSimulado } from './belo/simulado.js';
import { BeloReal } from './belo/real.js';
import { precioUSDT } from './belo/precios.js';
import { revisar, unirRazones, MONEDAS_QUE_SE_DEVALUAN, type Dictamen, type Propuesta, type ContextoJusto } from './reglas/justo.js';
import { aplicarCambio, configInicial, type ConfigEquipo, type PagoFijo } from './agentes/config.js';
import { proponerApartado, resumir } from './agentes/clara.js';
import { compararMonedas, NOMBRE_MONEDA, proponerInversion } from './agentes/max.js';
import { armarReclamo, proponerPago, textoSeguimiento, venceManana } from './agentes/memo.js';
import { redactar } from './agentes/redaccion.js';
import { entender, WhatsApp } from './whatsapp/evolution.js';

export type Quien = 'clara' | 'max' | 'memo' | 'justo' | 'tu' | 'belo' | 'belots';
export type TipoEvento = 'algo_paso' | 'propone' | 'revisa' | 'mensaje' | 'decide' | 'seguimiento' | 'ensayo' | 'aviso';
export interface Evento {
  id: string; cuando: string; quien: Quien; tipo: TipoEvento; texto: string;
  decision?: Dictamen['decision']; pendienteId?: string; razones?: string[]; detalle?: Record<string, unknown>;
}

export interface Cotizacion {
  tipo: 'swap' | 'transfer'; id: string; vence: string | null;
  sale: { moneda: string; monto: Monto }[]; recibe: { moneda: string; monto: Monto } | null;
  comision: string | null; tasa: string | null; destino: string;
}
export type EstadoPendiente = 'esperando' | 'confirmando' | 'en_app' | 'en_camino' | 'llego' | 'rechazada' | 'fallo' | 'bloqueada' | 'vencida';
export interface Pendiente {
  id: string; creada: string; agente: Propuesta['agente']; propuesta: Propuesta; dictamen: Dictamen;
  cotizacion: Cotizacion; mensaje: string; estado: EstadoPendiente; txId?: string; que: string;
  reclamo?: string;
}

interface Sobres { impuestos: Monto; ahorro: Monto }
interface EstadoModo { cfg: ConfigEquipo; sobres: Sobres; eventos: Evento[]; pendientes: Pendiente[]; enviados: { clave: string; montoUSD: Monto; cuando: string }[] }

const DATOS = path.resolve(process.env.BELOTS_DATOS || 'datos');

function estadoInicial(modo: 'simulado' | 'real'): EstadoModo {
  return {
    cfg: configInicial(modo),
    // Simulado: de pagos anteriores Clara ya apartó $330 y hay $400 de ahorro.
    sobres: modo === 'simulado' ? { impuestos: '330', ahorro: '400' } : { impuestos: '0', ahorro: '0' },
    eventos: [], pendientes: [], enviados: [],
  };
}

export class Equipo {
  readonly sim: BeloSimulado;
  readonly real: BeloReal | null;
  readonly wa = new WhatsApp();
  readonly modo: 'simulado' | 'real';
  private estados: Record<'simulado' | 'real', EstadoModo> = { simulado: estadoInicial('simulado'), real: estadoInicial('real') };
  private oyentes = new Set<(e: { tipo: string }) => void>();
  private vistos = new Set<string>();
  private ocupado = false;

  constructor(opts: { modo?: 'simulado' | 'real'; sim?: BeloSimulado; real?: BeloReal | null } = {}) {
    this.modo = opts.modo ?? 'simulado';
    this.sim = opts.sim ?? new BeloSimulado();
    this.real = opts.real ?? null;
    if (this.modo === 'real' && !this.real) throw new Error('Falta la conexión real con Belo.');
    if (this.modo === 'real') this.cargarReal();
  }

  get belo(): BeloPort { return this.modo === 'real' && this.real ? this.real : this.sim; }
  get st(): EstadoModo { return this.estados[this.modo]; }
  get cfg(): ConfigEquipo { return this.st.cfg; }

  alCambiar(f: (e: { tipo: string }) => void) { this.oyentes.add(f); return () => this.oyentes.delete(f); }
  private avisar(tipo = 'estado') { for (const f of this.oyentes) f({ tipo }); if (this.modo === 'real') this.guardarReal(); }

  private evento(e: Omit<Evento, 'id' | 'cuando'>): Evento {
    const ev = { id: crypto.randomUUID(), cuando: new Date().toISOString(), ...e };
    this.st.eventos.push(ev);
    if (this.st.eventos.length > 300) this.st.eventos.splice(0, this.st.eventos.length - 300);
    this.avisar('evento');
    return ev;
  }

  private async mensajeAlHumano(plantilla: string, pendienteId?: string) {
    const { texto, conIA } = await redactar(plantilla);
    const m = await this.wa.enviar(texto);
    this.evento({ quien: 'belots', tipo: 'mensaje', texto, pendienteId, detalle: { conIA, simulado: m.simulado, enviado: m.enviado } });
    return texto;
  }

  cambiarConfig(agente: string, cambio: Record<string, unknown>): string | null {
    const err = aplicarCambio(this.cfg, agente, cambio);
    if (!err) this.avisar();
    return err;
  }

  reiniciarSimulado() {
    if (this.modo !== 'simulado') return;
    this.sim.reiniciar();
    this.estados.simulado = estadoInicial('simulado');
    this.avisar();
  }

  // La escena siempre arranca desde cero (mismos números en todos lados), pero respeta la configuración.
  reiniciarParaEscena() {
    if (this.modo !== 'simulado' || this.ocupado) return;
    const cfg = JSON.parse(JSON.stringify(this.cfg));
    this.sim.reiniciar();
    this.estados.simulado = estadoInicial('simulado');
    this.estados.simulado.cfg = cfg;
  }

  // ---------- Algo pasa: entra un pago ----------
  async simularEscena(monto = '500'): Promise<void> {
    if (this.modo !== 'simulado') throw new Error('La escena solo corre en el modo simulado.');
    if (this.ocupado) return;
    const tx = this.sim.recibirIngreso(monto, 'Northwind Studio LLC');
    this.vistos.add(tx.id);
    await this.alEntrarIngreso(tx);
  }

  async alEntrarIngreso(tx: Transaccion): Promise<void> {
    if (this.ocupado) return;
    this.ocupado = true;
    try {
      const monto = tx.amount ?? '0';
      const deQuien = (tx.receipt?.counterparty?.name ?? (tx.metadata as any)?.counterpartyName ?? 'un cliente') as string;
      const cfg = this.cfg;
      this.evento({ quien: 'belo', tipo: 'algo_paso', texto: `Te entraron ${formatoUSD(monto)} de ${deQuien}.`, detalle: { txId: tx.id } });
      const partes: string[] = [`Te entraron ${formatoUSD(monto)} de ${deQuien}.`];
      const ensayo: string[] = [];

      // Clara aparta impuestos
      let impuestosDeEste: Monto = '0';
      if (cfg.clara.encendido) {
        const { propuesta, texto } = proponerApartado(monto, cfg.clara);
        this.evento({ quien: 'clara', tipo: 'propone', texto });
        const d = revisar(propuesta, this.contexto({ base: monto }), this.reglas());
        this.evento({ quien: 'justo', tipo: 'revisa', decision: d.decision, texto: d.decision === 'aprobar' ? 'De acuerdo: apartar no saca plata de tu cuenta.' : unirRazones(d.razones), razones: d.razones });
        if (cfg.clara.modo === 'ensayo') {
          ensayo.push(`Clara habría apartado ${formatoUSD(d.montoFinal)} para impuestos.`);
          impuestosDeEste = d.montoFinal; // Vigo lo protege igual, aunque sea ensayo
        } else {
          impuestosDeEste = d.montoFinal;
          this.st.sobres.impuestos = sumar(this.st.sobres.impuestos, d.montoFinal);
          partes.push(`Clara apartó ${formatoUSD(d.montoFinal)} para impuestos.`);
        }
      } else {
        partes.push('Clara está apagada: nadie apartó impuestos de este pago.');
      }
      // Memo separa lo de los pagos fijos del mes
      if (cfg.memo.encendido && cfg.memo.pagosFijos.length) {
        const fijos = cfg.memo.pagosFijos;
        const total = fijos.reduce((a, p) => a + Number(p.montoUSD), 0);
        const lista = fijos.map((p) => `${p.nombre} ${formatoUSD(String(p.montoUSD))} (día ${p.dia})`).join(' y ');
        this.evento({ quien: 'memo', tipo: 'propone', texto: `Separo ${formatoUSD(String(total))} para tus pagos fijos del mes: ${lista}. Eso no se invierte.` });
      }
      if (cfg.max.encendido) this.st.sobres.ahorro = sumar(this.st.sobres.ahorro, porcentaje(monto, cfg.max.pctAhorro));

      // Max propone dónde dejar el ahorro
      let pregunta: string | null = null;
      let pendiente: Pendiente | null = null;
      if (cfg.max.encendido) {
        const saldos = (await this.belo.getBalances()).data;
        const { propuesta, texto } = proponerInversion(monto, saldos, cfg.max);
        this.evento({ quien: 'max', tipo: 'propone', texto });
        if (propuesta) {
          const ctx = await this.contexto({ base: monto, impuestos: impuestosDeEste, saldos, baseNombre: `el pago de ${formatoUSD(monto)}` });
          const d = revisar(propuesta, ctx, this.reglas());
          this.evento({ quien: 'justo', tipo: 'revisa', decision: d.decision, texto: textoJusto(d), razones: d.razones, detalle: { reglas: d.reglas } });
          const moneda = NOMBRE_MONEDA[propuesta.monedaDestino!] ?? propuesta.monedaDestino!;
          const rinde = compararMonedas(saldos).find((o) => o.moneda === propuesta.monedaDestino)?.rinde ?? 0;
          const quiso = `Max quería pasar ${formatoUSD(d.montoOriginal)} a ${moneda} (rinden ${pctTxt(rinde)})`;
          if (cfg.max.modo === 'ensayo') {
            ensayo.push(d.decision === 'vetar' ? `${quiso}; Vigo lo habría frenado porque ${porque(d.razones)}`
              : `${quiso}; Vigo lo habría dejado en ${formatoUSD(d.montoFinal)}.`);
          } else if (d.decision === 'vetar') {
            partes.push(`${quiso}, pero Vigo lo frenó porque ${porque(d.razones)} No se movió nada.`);
          } else {
            const r = await this.prepararCambio(propuesta, d, moneda);
            if ('error' in r) partes.push(`${quiso}. ${r.error}`);
            else {
              pendiente = r.pendiente;
              const intro = d.decision === 'ajustar'
                ? `${quiso}, pero Vigo lo bajó a ${formatoUSD(d.montoFinal)} porque ${porque(d.razones)}`
                : `Max propone pasar ${formatoUSD(d.montoFinal)} a ${moneda} (rinden ${pctTxt(rinde)}). Vigo lo revisó y está dentro de tus reglas.`;
              partes.push(intro, detalleCotizacion(r.pendiente.cotizacion));
              pregunta = d.preguntaAntes || this.modo === 'real' ? '¿Quieres que lo hagamos? Toca Aprobar o Rechazar.' : null;
            }
          }
        }
      }
      if (ensayo.length) partes.push(`Solo te aviso, no toqué nada: ${ensayo.join(' ')}`);
      if (pregunta) partes.push(pregunta);
      else if (pendiente) partes.push('Como no pasa de tu monto para preguntar, ya lo dejé listo: te llegará la notificación de Belo para aprobarlo.');
      const texto = await this.mensajeAlHumano(partes.join('\n\n'), pendiente?.id);
      if (pendiente) {
        pendiente.mensaje = texto;
        if (!pregunta) await this.decidir(pendiente.id, 'si', 'reglas');
      }
    } finally {
      this.ocupado = false;
      this.avisar();
    }
  }

  // ---------- Memo: pagos fijos ----------
  async pagarFijo(id: string): Promise<void> {
    const p = this.cfg.memo.pagosFijos.find((x) => x.id === id);
    if (!p) throw new Error('No encontré ese pago fijo.');
    if (!this.cfg.memo.encendido) {
      this.evento({ quien: 'memo', tipo: 'aviso', texto: 'Memo está apagado. Préndelo para que prepare tus pagos.' });
      return;
    }
    const { propuesta, texto } = proponerPago(p);
    this.evento({ quien: 'memo', tipo: 'propone', texto });
    const ctx = await this.contexto({});
    const d = revisar(propuesta, ctx, this.reglas());
    this.evento({ quien: 'justo', tipo: 'revisa', decision: d.decision, texto: textoJusto(d), razones: d.razones, detalle: { reglas: d.reglas } });
    if (this.cfg.memo.modo === 'ensayo') {
      await this.mensajeAlHumano(`Solo te aviso: Memo habría preparado el pago de ${p.nombre} por ${formatoUSD(d.montoFinal)}. ${d.decision === 'vetar' ? 'Vigo lo habría frenado porque ' + porque(d.razones) : 'Vigo lo habría dejado pasar.'} No toqué nada.`);
      return;
    }
    if (d.decision === 'vetar') {
      await this.mensajeAlHumano(`Memo quería mandar ${formatoUSD(d.montoOriginal)} a ${p.nombre}, pero Vigo lo frenó porque ${porque(d.razones)} No se movió nada.`);
      return;
    }
    const r = await this.prepararEnvio(propuesta, d, p);
    if ('error' in r) { await this.mensajeAlHumano(`Memo quería mandar ${formatoUSD(d.montoFinal)} a ${p.nombre}. ${r.error}`); return; }
    const intro = d.decision === 'ajustar'
      ? `Memo quería mandar ${formatoUSD(d.montoOriginal)} a ${p.nombre}, pero Vigo lo bajó a ${formatoUSD(d.montoFinal)} porque ${porque(d.razones)}`
      : `Memo dejó listo el pago de ${p.nombre}: ${formatoUSD(d.montoFinal)}. Vigo lo revisó y está dentro de tus reglas.`;
    const partes = [intro, detalleCotizacion(r.pendiente.cotizacion)];
    // En la cuenta real siempre se pregunta antes de confirmar, sea cual sea el monto.
    const preguntar = d.preguntaAntes || this.modo === 'real';
    partes.push(preguntar ? '¿Quieres que lo hagamos? Toca Aprobar o Rechazar.' : 'Como no pasa de tu monto para preguntar, te llegará directo la notificación de Belo para aprobarlo.');
    r.pendiente.mensaje = await this.mensajeAlHumano(partes.join('\n\n'), r.pendiente.id);
    if (!preguntar) await this.decidir(r.pendiente.id, 'si', 'reglas');
  }

  /** Revisión diaria: avisar un día antes de cada pago fijo. */
  async revisarCalendario(hoy = new Date()) {
    if (!this.cfg.memo.encendido || !this.cfg.memo.avisarDiaAntes) return;
    for (const p of venceManana(this.cfg.memo.pagosFijos, hoy)) {
      await this.mensajeAlHumano(`Memo te recuerda: mañana toca el pago de ${p.nombre} (${formatoUSD(p.montoUSD)}). Si quieres, lo dejo listo.`);
    }
  }

  // ---------- Cotizar con Belo ----------
  private async prepararCambio(p: Propuesta, d: Dictamen, moneda: string): Promise<{ pendiente: Pendiente } | { error: string }> {
    try {
      const q = await this.belo.previewSwap({ pairCode: `USDT/${p.monedaDestino}`, quoteAmount: d.montoFinal, quoteCurrency: 'USDT', type: 'SELL' });
      const recibe = q.quoteAmount ?? '0';
      const cot: Cotizacion = {
        tipo: 'swap', id: q.id, vence: q.expiresAt, sale: [{ moneda: 'USDT', monto: q.baseAmount ?? d.montoFinal }],
        recibe: { moneda: p.monedaDestino!, monto: recibe }, comision: null, tasa: q.price, destino: `tus ${moneda}`,
      };
      return { pendiente: this.nuevoPendiente(p, d, cot, `el cambio a ${moneda}`) };
    } catch (e) {
      return { error: explicarError(e) };
    }
  }

  private async prepararEnvio(p: Propuesta, d: Dictamen, fijo: PagoFijo): Promise<{ pendiente: Pendiente } | { error: string }> {
    try {
      const q = await this.belo.previewTransfer({
        address: fijo.clave, addressType: fijo.addressType, quoteAmount: d.montoFinal, currency: fijo.moneda,
        ...(fijo.moneda !== 'USDT' ? { quoteCurrency: 'USDT' } : {}),
      });
      const cot: Cotizacion = {
        tipo: 'transfer', id: q.id, vence: q.expiresAt, sale: (q.debits ?? []).map((x) => ({ moneda: x.currency, monto: x.amount })),
        recibe: { moneda: q.currency, monto: q.amount ?? d.montoFinal }, comision: q.fee, tasa: q.exchangeRate?.rate ?? null,
        destino: fijo.nombre,
      };
      return { pendiente: this.nuevoPendiente(p, d, cot, `el pago de ${fijo.nombre}`) };
    } catch (e) {
      return { error: explicarError(e) };
    }
  }

  private nuevoPendiente(p: Propuesta, d: Dictamen, cot: Cotizacion, que: string): Pendiente {
    const pe: Pendiente = { id: crypto.randomUUID(), creada: new Date().toISOString(), agente: p.agente, propuesta: p, dictamen: d, cotizacion: cot, mensaje: '', estado: 'esperando', que };
    this.st.pendientes.unshift(pe);
    return pe;
  }

  // ---------- El humano decide ----------
  async decidir(id: string, respuesta: 'si' | 'no', via: 'panel' | 'whatsapp' | 'reglas'): Promise<string> {
    const pe = this.st.pendientes.find((x) => x.id === id);
    if (!pe) return 'No encontré esa propuesta.';
    if (pe.estado !== 'esperando') return 'Esa propuesta ya se decidió.';
    if (via !== 'reglas') {
      this.evento({ quien: 'tu', tipo: 'decide', pendienteId: id, texto: respuesta === 'si' ? `Dijiste que sí${via === 'whatsapp' ? ' por WhatsApp' : ''}.` : `Dijiste que no${via === 'whatsapp' ? ' por WhatsApp' : ''}.` });
    }
    if (respuesta === 'no') {
      pe.estado = 'rechazada';
      this.evento({ quien: 'justo', tipo: 'seguimiento', pendienteId: id, texto: 'Listo, no se hace. No se movió plata.' });
      return 'No se hace.';
    }
    // Una aprobación vale solo para ESA cotización. Si venció, se cotiza de nuevo y se vuelve a preguntar.
    if (pe.cotizacion.vence && Date.now() > new Date(pe.cotizacion.vence).getTime()) {
      pe.estado = 'vencida';
      await this.mensajeAlHumano(`El precio de ${pe.que} venció antes de tu sí. Pide la escena o el pago de nuevo y te traigo un precio fresco.`, id);
      return 'Venció.';
    }
    if (via === 'reglas' && this.modo === 'real') return 'En la cuenta real siempre se pregunta antes.';
    pe.estado = 'confirmando';
    this.avisar();
    try {
      if (this.belo instanceof BeloReal) this.belo.autorizar(pe.cotizacion.id);
      const c = pe.cotizacion.tipo === 'swap'
        ? await this.belo.confirmSwap({ transactionId: pe.cotizacion.id })
        : await this.belo.confirmTransfer({ transactionId: pe.cotizacion.id });
      pe.txId = c.id;
      pe.estado = 'en_app';
      if (pe.propuesta.contacto) this.st.enviados.push({ clave: pe.propuesta.contacto.clave, montoUSD: pe.dictamen.montoFinal, cuando: new Date().toISOString() });
      this.seguir(pe);
      return 'Confirmado; falta tu aprobación en la app de Belo.';
    } catch (e) {
      pe.estado = e instanceof ErrorBelo && e.codigo === 'confirmar_bloqueado' ? 'bloqueada' : 'fallo';
      const msg = explicarError(e);
      this.evento({ quien: 'memo', tipo: 'seguimiento', pendienteId: id, texto: msg });
      return msg;
    } finally {
      this.avisar();
    }
  }

  /** Memo sigue la operación hasta un estado final. */
  private seguir(pe: Pendiente) {
    let ultimo = '';
    const inicio = Date.now();
    const belo = this.belo;
    const paso = async () => {
      try {
        const tx = await belo.getTransaction({ transactionId: pe.txId! });
        if (tx.status !== ultimo) {
          ultimo = tx.status;
          const que = pe.cotizacion.recibe && pe.cotizacion.tipo === 'swap'
            ? `${pe.que} (${montoMoneda(pe.cotizacion.recibe.monto, pe.cotizacion.recibe.moneda)})` : pe.que;
          const t = textoSeguimiento(tx, que);
          if (tx.status === 'pending') pe.estado = 'en_camino';
          if (tx.status === 'success') pe.estado = 'llego';
          if (tx.status === 'failed') { pe.estado = tx.approval?.status === 'rejected' ? 'rechazada' : 'fallo'; if (!tx.approval || tx.approval.status === 'approved') pe.reclamo = armarReclamo(tx); }
          if (t) {
            this.evento({ quien: tx.status === 'awaiting_approval' ? 'belo' : 'memo', tipo: 'seguimiento', pendienteId: pe.id, texto: t, detalle: { estado: tx.status } });
            if (tx.status === 'success' || tx.status === 'failed' || tx.status === 'awaiting_approval') await this.mensajeAlHumano(t, pe.id);
          }
          this.avisar();
        }
        if (tx.status === 'success' || tx.status === 'failed') return;
      } catch { /* reintenta */ }
      if (Date.now() - inicio < 30 * 60_000) setTimeout(paso, belo.modo === 'simulado' ? 1000 : 5000);
    };
    setTimeout(paso, 300);
  }

  // ---------- WhatsApp entrante ----------
  async alMensaje(texto: string): Promise<void> {
    this.evento({ quien: 'tu', tipo: 'decide', texto: `Escribiste: "${texto}"` });
    const i = entender(texto);
    const pendiente = this.st.pendientes.find((x) => x.estado === 'esperando');
    if (i.tipo === 'si' || i.tipo === 'no') {
      if (!pendiente) { await this.mensajeAlHumano('No tengo nada esperando tu respuesta ahora.'); return; }
      await this.decidir(pendiente.id, i.tipo, 'whatsapp');
      return;
    }
    if (i.tipo === 'prender' || i.tipo === 'apagar') {
      this.cambiarConfig(i.agente, { encendido: i.tipo === 'prender' });
      await this.mensajeAlHumano(`Listo: ${cap(i.agente)} quedó ${i.tipo === 'prender' ? 'prendido' : 'apagado'}.`);
      return;
    }
    if (i.tipo === 'ajuste') {
      const err = this.cambiarConfig(i.agente, i.cambio);
      await this.mensajeAlHumano(err ? `No pude cambiarlo: ${err}.` : `Listo, ${cap(i.agente)} quedó ajustado.`);
      return;
    }
    if (i.tipo === 'estado') { await this.mensajeAlHumano((await this.resumenClara()).texto); return; }
    await this.mensajeAlHumano('Puedes responder SÍ o NO a lo que te proponga, pedir tu "resumen", o decir cosas como "prende a Max" o "Clara, aparta 25 %".');
  }

  // ---------- Clara: resumen ----------
  async resumenClara() {
    const txs = (await this.belo.listTransactions({ limit: 100 })).data;
    return resumir(txs, this.st.sobres.impuestos, this.cfg.clara.resumen);
  }

  async enviarResumen() {
    const r = await this.resumenClara();
    this.evento({ quien: 'clara', tipo: 'propone', texto: r.texto });
    await this.mensajeAlHumano(`Clara te cuenta: ${r.texto}`);
  }

  // ---------- Modo real: detectar ingresos ----------
  async vigilarIngresos(primeraVez = false) {
    if (!this.real || this.modo !== 'real') return;
    try {
      const txs = (await this.real.listTransactions({ type: 'deposit', limit: 20 })).data;
      for (const t of txs) {
        if (this.vistos.has(t.id)) continue;
        this.vistos.add(t.id);
        if (!primeraVez && t.status === 'success' && (t.currency === 'USDT' || t.currency === 'USDC')) {
          await this.alEntrarIngreso(t);
        }
      }
    } catch { /* sin red o sin permiso: se reintenta en la próxima vuelta */ }
  }

  // ---------- Contexto para Vigo ----------
  private reglas() {
    return { umbralPregunta: this.cfg.justo.umbral, contactosNuevosPreguntan: this.cfg.justo.contactosNuevosPreguntan, perfil: this.cfg.max.perfil };
  }

  private contexto(o: { base: Monto }): ContextoJusto; // apartar: síncrono, no consulta Belo
  private contexto(o: { base?: Monto; impuestos?: Monto; saldos?: Saldo[]; baseNombre?: string }): Promise<ContextoJusto>;
  private contexto(o: { base?: Monto; impuestos?: Monto; saldos?: Saldo[]; baseNombre?: string }): ContextoJusto | Promise<ContextoJusto> {
    if (o.base && o.impuestos === undefined && !o.saldos && !o.baseNombre) {
      return { saldoUSDT: o.base, base: o.base, impuestos: '0', pagosFijos: '0', ahorroTotal: this.st.sobres.ahorro, enDevaluables: '0', contactosConocidos: [], recientes: [] };
    }
    return (async () => {
      const saldos = o.saldos ?? (await this.belo.getBalances()).data;
      const usdt = saldos.find((s) => s.currencyCode === 'USDT')?.available ?? '0';
      let enDevaluables = '0';
      for (const s of saldos) {
        if (!MONEDAS_QUE_SE_DEVALUAN.has(s.currencyCode) || !Number(s.available)) continue;
        try { enDevaluables = sumar(enDevaluables, dividir(s.available, (await precioUSDT(s.currencyCode)).bid)); } catch { /* sin precio */ }
      }
      const contactos = (await this.belo.listContacts()).data;
      const claves = contactos.flatMap((c) => [c.belotag ?? '', ...c.accounts.flatMap((a) => a.addresses.map((d) => d.address))]).filter(Boolean);
      const hace24 = new Date(Date.now() - 24 * 3600_000).toISOString();
      const recientesBelo = (await this.belo.listTransactions({ type: 'transfer', from: hace24, limit: 50 })).data
        .filter((t) => t.currency === 'USDT' && t.status !== 'failed')
        .map((t) => ({ clave: String((t.metadata as any)?.address ?? ''), montoUSD: t.amount ?? '0', cuando: t.createdAt }));
      const fijos = this.cfg.memo.encendido ? this.cfg.memo.pagosFijos.reduce((s, p) => sumar(s, p.montoUSD), '0') : '0';
      return {
        saldoUSDT: usdt,
        base: o.base ?? usdt,
        baseNombre: o.baseNombre,
        impuestos: o.impuestos ?? this.st.sobres.impuestos,
        pagosFijos: aCentavosAbajo(fijos),
        ahorroTotal: this.st.sobres.ahorro,
        enDevaluables: aCentavosAbajo(enDevaluables),
        contactosConocidos: claves,
        recientes: [...recientesBelo, ...this.st.enviados.filter((e) => e.cuando >= hace24)],
      };
    })();
  }

  // ---------- Para el panel ----------
  async foto() {
    let saldos: Saldo[] = [];
    let errorSaldos: string | null = null;
    try { saldos = (await this.belo.getBalances()).data; } catch (e) { errorSaldos = explicarError(e); }
    const visibles = saldos.filter((s) => Number(s.available) > 0 || ['USDT', 'BRAt', 'ARGt', 'COLt'].includes(s.currencyCode));
    return {
      modo: this.modo,
      realDisponible: Boolean(this.real),
      realPuedeConfirmar: this.real?.puedeConfirmar() ?? false,
      whatsapp: { simulado: this.wa.dryRun, configurado: this.wa.configurado(), destino: this.wa.destino ? '•••' + this.wa.destino.slice(-4) : null },
      config: this.cfg,
      sobres: this.st.sobres,
      saldos: visibles.map((s) => ({ moneda: s.currencyCode, nombre: NOMBRE_MONEDA[s.currencyCode] ?? s.name, disponible: s.available, rinde: s.yield?.totalYield ?? s.yield?.rate ?? null })),
      errorSaldos,
      rendimientos: compararMonedas(saldos),
      eventos: this.st.eventos.slice(-150),
      pendientes: this.st.pendientes.slice(0, 20),
      ocupado: this.ocupado,
    };
  }

  // ---------- Persistencia del modo real ----------
  private archivoReal() { return path.join(DATOS, 'estado-real.json'); }
  private guardarReal() {
    try { fs.mkdirSync(DATOS, { recursive: true }); fs.writeFileSync(this.archivoReal(), JSON.stringify(this.estados.real)); } catch { /* */ }
  }
  private cargarReal() {
    try { const e = JSON.parse(fs.readFileSync(this.archivoReal(), 'utf8')); this.estados.real = { ...estadoInicial('real'), ...e, pendientes: [] }; } catch { /* */ }
  }
}

// ---------- textos ----------
function textoJusto(d: Dictamen): string {
  if (d.decision === 'vetar') return `Lo freno porque ${porque(d.razones)}`;
  if (d.decision === 'ajustar') return `Lo ajusto a ${formatoUSD(d.montoFinal)} porque ${porque(d.razones)}`;
  const porQue = d.reglas.filter((r) => r.resultado === 'pregunta').map((r) => r.detalle).join(' ');
  return d.preguntaAntes ? `Está dentro de tus reglas, pero te pregunto antes. ${porQue}`.trim() : 'De acuerdo: está dentro de tus reglas.';
}

function detalleCotizacion(c: Cotizacion): string {
  const sale = c.sale.map((s) => `${montoMoneda(s.monto, s.moneda)} de tus ${NOMBRE_MONEDA[s.moneda] ?? s.moneda}`).join(' y ');
  const partes = [`Detalle de Belo: salen ${sale || 'de tu saldo'}`];
  if (c.recibe) partes.push(c.tipo === 'swap' ? `recibes ${montoMoneda(c.recibe.monto, c.recibe.moneda)}` : `${c.destino} recibe ${montoMoneda(c.recibe.monto, c.recibe.moneda)}`);
  if (c.tasa) partes.push(`a ${formatoNumero(c.tasa)} por dólar`);
  partes.push(c.comision && Number(c.comision) > 0 ? `comisión ${c.comision}` : 'sin comisión');
  let t = partes.join(', ') + '.';
  if (c.vence) t += ` El precio vale hasta las ${new Date(c.vence).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', hour12: false, timeZone: process.env.TZ_MOSTRAR || 'America/Bogota' })}.`;
  return t;
}

function montoMoneda(m: string, moneda: string) {
  if (moneda === 'USDT' || moneda === 'USDC') return formatoUSD(m);
  const simbolo: Record<string, string> = { BRAt: 'R$ ', ARGt: 'ARS ', COLt: 'COP ', MEXt: 'MXN ' };
  return (simbolo[moneda] ?? '') + formatoNumero(m) + (simbolo[moneda] ? '' : ' ' + moneda);
}

const pctTxt = (n: number) => String(n).replace('.', ',') + ' %';
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const porque = (r: string[]) => { const t = unirRazones(r); return t.charAt(0).toLowerCase() + t.slice(1); };

/** Error para la persona: si se movió plata, la causa en simple y qué hacer. Nunca códigos. */
export function explicarError(e: unknown): string {
  if (e instanceof ErrorBelo) return e.paraHumano;
  if (e instanceof ErrorHerramienta) {
    const causas: Record<string, string> = {
      insufficient_funds: 'Belo no lo pudo cotizar porque no te alcanza el saldo. No se movió plata. Carga saldo o baja el monto.',
      quote_expired: 'El precio venció. No se movió plata. Pide uno nuevo.',
      not_found: 'Belo no encontró esa operación. No se movió plata.',
      below_minimum: 'El monto es menor al mínimo de envío. No se movió plata. Sube el monto.',
      unauthorized: 'La conexión con Belo venció. No se movió plata. Hay que volver a conectarla.',
      forbidden: 'Tu conexión con Belo no incluye ese permiso. No se movió plata. Puedes reconectarla dándolo.',
    };
    return causas[e.codigo] ?? 'Belo no pudo hacerlo. No se movió plata. Si sigue pasando, hay que escribirle a Belo.';
  }
  return 'No pude hablar con Belo en este momento. No se movió plata. Intenta de nuevo en un rato.';
}
