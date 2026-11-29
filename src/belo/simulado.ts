// Belo simulado: las mismas herramientas y la misma forma de respuesta que el MCP real,
// con $1.000 USDT ficticios, rendimientos reales, contactos ficticios y estados que avanzan
// awaiting_approval → pending → success.
import crypto from 'node:crypto';
import { aUnidades, comparar, deUnidades, dividir, mayor, multiplicar, restar, sumar } from '../dinero.js';
import { precioUSDT } from './precios.js';
import {
  Alcancia, AlcanciaDetalle, BeloPort, Confirmacion, Contacto, Debito, ErrorBelo, PreviewPix, PreviewSwap,
  PreviewTransfer, Red, Saldo, Transaccion,
} from './port.js';

interface Moneda { code: string; name: string; type: string; decimals: number; rate?: string; extra?: string }
const MONEDAS: Moneda[] = [
  { code: 'BTC', name: 'Bitcoin', type: 'crypto', decimals: 8, rate: '0.10%' },
  { code: 'ETH', name: 'Ethereum', type: 'crypto', decimals: 18, rate: '2.81%' },
  { code: 'USDT', name: 'Tether USD', type: 'stablecoin', decimals: 6, rate: '3.32%', extra: '6.67%' }, // total 10 %
  { code: 'USDC', name: 'USD Coin', type: 'stablecoin', decimals: 6, rate: '2.32%' },
  { code: 'BRAt', name: 'Brazilian Real Token', type: 'fiat_token', decimals: 2, rate: '17.30%' },
  { code: 'ARGt', name: 'Argentine Peso Token', type: 'fiat_token', decimals: 2, rate: '19.00%' },
  { code: 'MEXt', name: 'Mexican Peso Token', type: 'fiat_token', decimals: 2, rate: '4.50%' },
  { code: 'COLt', name: 'Colombian Peso Token', type: 'fiat_token', decimals: 2, rate: '14.23%' },
];

const REDES_USDT: Red[] = [
  { addressType: 'BELOTAG', minAmount: '', maxAmount: '', fee: '0', available: true },
  { addressType: 'POLYGON', minAmount: '1', maxAmount: '', fee: '1', available: true },
  { addressType: 'TRON', minAmount: '5', maxAmount: '', fee: '2', available: true },
  { addressType: 'ETHEREUM', minAmount: '5', maxAmount: '', fee: '1', available: true },
  { addressType: 'SOLANA', minAmount: '5', maxAmount: '', fee: '1', available: true },
];

const DIRECTORIO_PIX: Record<string, string> = {
  'ana.souza@exemplo.com.br': 'Ana Souza (ficticia)',
};

export interface TiemposSimulados {
  /** ms hasta que la "app de Belo" aprueba sola (0 = esperar aprobarEnApp). */
  aprobacionApp: number;
  /** ms en estado pending antes de success. */
  liquidacion: number;
}

interface TxInterna extends Transaccion {
  _tipoOp?: 'transfer' | 'swap' | 'pix_payout';
  _debitos?: Debito[];
  _creditos?: Debito[];
  _expira?: number;
}

const ahora = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const hex24 = (s: string) => crypto.createHash('md5').update(s).digest('hex').slice(0, 24);

export class BeloSimulado implements BeloPort {
  readonly modo = 'simulado' as const;
  private saldos = new Map<string, string>();
  private ganado = new Map<string, string>();
  private txs: TxInterna[] = [];
  private contactos: Contacto[] = [];
  private alcancias: AlcanciaDetalle[] = [];
  private oyentes: ((tx: Transaccion) => void)[] = [];
  private timers = new Set<NodeJS.Timeout>();

  constructor(public tiempos: TiemposSimulados = { aprobacionApp: 4000, liquidacion: 5000 }) {
    this.reiniciar();
  }

  /** Vuelve al estado inicial: $1.000 USDT ficticios. */
  reiniciar() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.saldos = new Map(MONEDAS.map((m) => [m.code, '0']));
    this.ganado = new Map(MONEDAS.map((m) => [m.code, '0']));
    this.saldos.set('USDT', '1000');
    this.ganado.set('USDT', '8.21');
    const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
    this.contactos = [
      contacto('Lucía Gómez', 'Mamá', 'mamalucia', true, hace(30), 'USDT', [
        { addressType: 'BELOTAG', address: 'mamalucia', network: null, country: 'CO', fields: [] },
      ]),
      contacto('Inmobiliaria Palermo SRL', 'Arriendo', null, true, hace(28), 'ARGt', [
        { addressType: 'CVU', address: '0000003100010000000001', network: null, country: 'AR', fields: [] },
      ]),
      contacto('Northwind Studio LLC', 'Cliente EE.UU.', null, false, null, 'USDT', [
        { addressType: 'POLYGON', address: '0x7a3b9c1e5f2d4a6b8c0e1f3a5b7d9e1f2a4c6e8d', network: 'POLYGON', country: 'US', fields: [] },
      ]),
    ];
    this.alcancias = [{
      id: '1295', currencyCode: 'USDT', balance: '0', isYieldActive: true, rate: '10.00%',
      details: { name: 'Fondo de emergencia', icon: null, cover: null, description: 'Tres meses de gastos', goalAmount: '1500' },
      earned: { total: '0', today: '0', yesterday: '0', week: '0', month: '0', year: '0' },
    }];
    this.txs = [];
    this.txs.push(txIngreso('1100', 'Northwind Studio LLC', hace(35)));
    this.txs.push(txSalida('transfer', '100', 'USDT', 'Lucía Gómez', 'mamalucia', 'BELOTAG', hace(30)));
    this.txs.push(txSalida('transfer', '120000', 'ARGt', 'Inmobiliaria Palermo SRL', '0000003100010000000001', 'CVU', hace(28)));
  }

  /** Para el panel: avisa cada vez que una transacción cambia. */
  alCambiar(f: (tx: Transaccion) => void) { this.oyentes.push(f); }
  private emitir(tx: TxInterna) { const p = publica(tx); for (const f of this.oyentes) f(p); }

  /** Simula que entra plata de un cliente (por ejemplo $500 de EE.UU.). */
  recibirIngreso(monto: string, deQuien = 'Northwind Studio LLC'): Transaccion {
    const tx = txIngreso(monto, deQuien, ahora());
    this.txs.unshift(tx);
    this.saldos.set('USDT', sumar(this.saldos.get('USDT')!, monto));
    this.emitir(tx);
    return publica(tx);
  }

  /** Simula la aprobación de la persona en la app de Belo (o su rechazo). */
  aprobarEnApp(transactionId: string, aprobar = true) {
    const tx = this.txs.find((t) => t.id === transactionId);
    if (!tx || tx.status !== 'awaiting_approval') return;
    if (!aprobar) {
      tx.status = 'failed'; tx.approval = { status: 'rejected', expiresAt: tx.approval?.expiresAt ?? null };
      tx.updatedAt = ahora(); this.emitir(tx); return;
    }
    // Revisar saldo justo antes de ejecutar (pudo cambiar).
    for (const d of tx._debitos ?? []) {
      if (mayor(d.amount, this.saldos.get(d.currency) ?? '0')) {
        tx.status = 'failed'; tx.approval = { status: 'approved', expiresAt: null };
        tx.metadata = { ...(tx.metadata ?? {}), failureReason: 'insufficient_funds' };
        tx.updatedAt = ahora(); this.emitir(tx); return;
      }
    }
    for (const d of tx._debitos ?? []) this.saldos.set(d.currency, restar(this.saldos.get(d.currency)!, d.amount));
    tx.status = 'pending'; tx.approval = { status: 'approved', expiresAt: null }; tx.updatedAt = ahora();
    this.emitir(tx);
    this.programar(() => {
      for (const c of tx._creditos ?? []) this.saldos.set(c.currency, sumar(this.saldos.get(c.currency) ?? '0', c.amount));
      tx.status = 'success'; tx.updatedAt = ahora();
      this.emitir(tx);
    }, this.tiempos.liquidacion);
  }

  private programar(f: () => void, ms: number) {
    const t = setTimeout(() => { this.timers.delete(t); f(); }, ms);
    this.timers.add(t);
  }

  // ---------- Consultar ----------
  async getBalances(): Promise<{ data: Saldo[] }> {
    return {
      data: MONEDAS.map((m) => ({
        currencyCode: m.code, name: m.name, type: m.type, decimals: m.decimals,
        available: deUnidades(aUnidades(this.saldos.get(m.code) ?? '0'), Math.min(m.decimals, 8)),
        earned: { total: this.ganado.get(m.code) ?? '0', today: '0', month: this.ganado.get(m.code) ?? '0' },
        ...(m.rate ? { yield: m.extra ? { rate: m.rate, extraYield: m.extra, totalYield: '10.00%' } : { rate: m.rate } } : {}),
      })),
    };
  }

  async getDepositAddresses(a: { currency?: string } = {}) {
    const todas = [
      { currencyCode: 'USDT', network: 'POLYGON', value: '0xSIMULADO00000000000000000000000000000001' },
      { currencyCode: 'USDT', network: 'TRON', value: 'TSIMULADO0000000000000000000000001' },
      { currencyCode: 'USDC', network: 'BASE', value: '0xSIMULADO00000000000000000000000000000002' },
    ];
    return { data: a.currency ? todas.filter((d) => d.currencyCode === a.currency) : todas };
  }

  async listTransactions(a: { page?: number; limit?: number; type?: string; from?: string; to?: string; currency?: string } = {}) {
    const limit = Math.min(Math.max(a.limit ?? 20, 1), 100);
    const page = Math.max(a.page ?? 1, 1);
    const lista = this.txs
      .filter((t) => t.status !== 'quoted')
      .filter((t) => !a.type || t.type === a.type)
      .filter((t) => !a.currency || t.currency === a.currency)
      .filter((t) => !a.from || t.createdAt >= a.from)
      .filter((t) => !a.to || t.createdAt <= a.to)
      .sort((x, y) => y.createdAt.localeCompare(x.createdAt));
    const total = lista.length;
    const data = lista.slice((page - 1) * limit, page * limit).map(publica);
    const ultima = Math.max(1, Math.ceil(total / limit));
    return { data, pagination: { total, limit, currentPage: page, nextPage: page < ultima ? page + 1 : null, prevPage: page > 1 ? page - 1 : null } };
  }

  async getTransaction(a: { transactionId: string }): Promise<Transaccion> {
    const tx = this.txs.find((t) => t.id === a.transactionId && t.status !== 'quoted');
    if (!tx) throw new ErrorBelo('not_found', 'No encontré ese movimiento en tu cuenta.');
    return publica(tx);
  }

  async listContacts(a: { addressType?: string; search?: string } = {}) {
    const q = a.search?.toLowerCase();
    return {
      data: this.contactos
        .filter((c) => !a.addressType || c.accounts.some((ac) => ac.addresses.some((d) => d.addressType === a.addressType)))
        .filter((c) => !q || `${c.name} ${c.nickname}`.toLowerCase().includes(q))
        .slice(0, 30),
    };
  }

  async getContact(a: { contactId: string }) {
    const c = this.contactos.find((x) => x.id === a.contactId);
    if (!c) throw new ErrorBelo('not_found', 'No encontré ese contacto.');
    return c;
  }

  async listVaults(a: { currencyCode?: string } = {}): Promise<{ data: Alcancia[] }> {
    return { data: this.alcancias.filter((v) => !a.currencyCode || v.currencyCode === a.currencyCode).map(({ earned: _e, ...v }) => v) };
  }

  async getVault(a: { vaultId: string }) {
    const v = this.alcancias.find((x) => x.id === a.vaultId);
    if (!v) throw new ErrorBelo('not_found', 'No encontré esa alcancía.');
    return v;
  }

  async findPixRecipient(a: { address: string }) {
    const name = DIRECTORIO_PIX[a.address.toLowerCase()];
    return { data: name ? [{ name, address: a.address, addressType: a.address.includes('@') ? 'EMAIL' : 'EVP' }] : [] };
  }

  async getPixPayoutPrice(_a: { brlAmount?: string } = {}) {
    const p = await precioUSDT('BRAt');
    return { price: redondear(p.ask, 2), pairCode: 'USDT/BRL' };
  }

  async getTransferNetworks(a: { currency: string }) {
    if (a.currency === 'USDT') return { currency: 'USDT', networks: REDES_USDT };
    if (a.currency === 'ARGt') return { currency: 'ARGt', networks: [
      { addressType: 'BELOTAG', minAmount: '', maxAmount: '', fee: '0', available: true },
      { addressType: 'CVU', minAmount: '', maxAmount: '', fee: '0', available: true },
      { addressType: 'CBU', minAmount: '', maxAmount: '', fee: '0', available: true },
      { addressType: 'ALIAS', minAmount: '', maxAmount: '', fee: '0', available: true },
    ] };
    return { currency: a.currency, networks: [{ addressType: 'BELOTAG', minAmount: '', maxAmount: '', fee: '0', available: true }] };
  }

  // ---------- Cotizar ----------
  async previewTransfer(a: { address: string; addressType: string; quoteAmount: string; currency: string; quoteCurrency?: string }): Promise<PreviewTransfer> {
    validarMonto(a.quoteAmount);
    const redes = (await this.getTransferNetworks({ currency: a.currency })).networks;
    const red = redes.find((r) => r.addressType === a.addressType);
    if (!red || !red.available) throw new ErrorBelo('network_unavailable', 'Esa moneda no se puede enviar por ese medio.');
    if (red.minAmount && mayor(red.minAmount, a.quoteAmount)) throw new ErrorBelo('below_minimum', `El mínimo para ese envío es ${red.minAmount} ${a.currency}.`);
    let amount = a.quoteAmount;
    let exchangeRate = null as PreviewTransfer['exchangeRate'];
    if (a.quoteCurrency && a.quoteCurrency !== a.currency) {
      // Monto expresado en otra moneda (p. ej. 100 USDT a enviar en ARGt).
      const p = await precioUSDT(a.currency === 'USDT' ? a.quoteCurrency : a.currency);
      amount = a.currency === 'USDT' ? dividir(a.quoteAmount, p.ask) : multiplicar(a.quoteAmount, p.bid);
      exchangeRate = { base: 'USDT', quote: a.currency === 'USDT' ? a.quoteCurrency : a.currency, rate: redondear(p.bid, 2) };
    }
    const fee = red.fee || '0';
    const debits = await this.calcularDebitos(a.currency, sumar(amount, fee));
    if (debits.length > 1 && !exchangeRate) {
      const p = await precioUSDT(a.currency);
      exchangeRate = { base: 'USDT', quote: a.currency, rate: redondear(p.bid, 2) };
    }
    const contacto = this.contactos.find((c) => c.accounts.some((ac) => ac.addresses.some((d) => d.address === a.address)));
    const tx = this.nuevaCotizacion('transfer', amount, a.currency, debits, [], {
      address: a.address, addressType: a.addressType, direction: 'out', fee, counterpartyName: contacto?.name ?? null,
    });
    return { id: tx.id, status: 'quoted', address: a.address, addressType: a.addressType, currency: a.currency,
      amount: deUnidades(aUnidades(amount), 2), fee, exchangeRate, expiresAt: tx.approval!.expiresAt, debits };
  }

  async previewPixPayout(a: { address: string; amount: string }): Promise<PreviewPix> {
    validarMonto(a.amount);
    const quien = (await this.findPixRecipient({ address: a.address })).data[0];
    if (!quien) throw new ErrorBelo('pix_key_not_found', 'Esa llave Pix no existe en el directorio de Brasil.');
    const p = await precioUSDT('BRAt');
    const usdt = dividir(a.amount, p.bid);
    const fee = '0.50';
    const debits = await this.calcularDebitos('BRAt', a.amount, fee);
    const tx = this.nuevaCotizacion('pix_payout', a.amount, 'BRL', debits, [], { address: a.address, addressType: 'PIX', direction: 'out', counterpartyName: quien.name });
    return { id: tx.id, status: 'quoted', address: a.address, currency: 'USDT', brlAmount: a.amount, recipientName: quien.name,
      amount: deUnidades(aUnidades(usdt), 2), fee, exchangeRate: { base: 'USDT', quote: 'BRL', rate: redondear(p.bid, 2) },
      expiresAt: tx.approval!.expiresAt, debits };
  }

  async previewSwap(a: { pairCode: string; quoteAmount: string; quoteCurrency: string; type: 'BUY' | 'SELL' }): Promise<PreviewSwap> {
    validarMonto(a.quoteAmount);
    const [base, quote] = a.pairCode.split('/');
    if (!base || !quote || !this.saldos.has(base) || !this.saldos.has(quote)) throw new ErrorBelo('invalid_pair', 'Ese cambio de moneda no está disponible.');
    if (a.quoteCurrency !== base && a.quoteCurrency !== quote) throw new ErrorBelo('invalid_amount_currency', 'El monto tiene que estar en una de las dos monedas del cambio.');
    // precio = cuántas `quote` por 1 `base`
    const precio = await this.precioPar(base, quote, a.type);
    const baseAmount = a.quoteCurrency === base ? a.quoteAmount : dividir(a.quoteAmount, precio);
    const quoteAmount = a.quoteCurrency === quote ? a.quoteAmount : multiplicar(a.quoteAmount, precio);
    const sale = a.type === 'SELL' ? { currency: base, amount: baseAmount } : { currency: quote, amount: quoteAmount };
    const entra = a.type === 'SELL' ? { currency: quote, amount: quoteAmount } : { currency: base, amount: baseAmount };
    if (mayor(sale.amount, this.saldos.get(sale.currency)!)) {
      throw new ErrorBelo('insufficient_funds', 'No te alcanza el saldo para ese cambio.');
    }
    const tx = this.nuevaCotizacion('swap', sale.amount, sale.currency, [sale], [entra], {
      pairCode: a.pairCode, side: a.type, price: precio, receives: entra,
    });
    tx.receipt = recibo({ debits: [sale], conversion: { pairCode: a.pairCode, type: a.type, price: redondear(precio, 6), baseAmount: redondear(baseAmount, 6), quoteAmount: redondear(quoteAmount, 6) }, netAmount: entra.amount, netCurrency: entra.currency });
    return { id: tx.id, status: 'quoted', pairCode: a.pairCode, type: a.type, price: redondear(precio, 6),
      baseAmount: redondear(baseAmount, 6), quoteAmount: redondear(quoteAmount, 6), expiresAt: tx.approval!.expiresAt };
  }

  // ---------- Confirmar ----------
  confirmTransfer(a: { transactionId: string }) { return this.confirmar(a.transactionId, 'transfer'); }
  confirmPixPayout(a: { transactionId: string }) { return this.confirmar(a.transactionId, 'pix_payout'); }
  confirmSwap(a: { transactionId: string }) { return this.confirmar(a.transactionId, 'swap'); }
  async acceptPixPayoutTerms(_a: { acceptedTerms: true }) { return { acceptedTerms: true }; }

  private async confirmar(id: string, tipo: TxInterna['_tipoOp']): Promise<Confirmacion> {
    const tx = this.txs.find((t) => t.id === id && t._tipoOp === tipo);
    if (!tx) throw new ErrorBelo('not_found', 'No encontré esa cotización.');
    if (tx.status !== 'quoted') {
      // Repetir una confirmación devuelve la respuesta original.
      return { id: tx.id, status: 'awaiting_approval', approvalExpiresAt: tx.approval?.expiresAt ?? null };
    }
    if (Date.now() > (tx._expira ?? 0)) throw new ErrorBelo('quote_expired', 'La cotización venció. Hay que pedir una nueva.');
    for (const d of tx._debitos ?? []) {
      if (mayor(d.amount, this.saldos.get(d.currency) ?? '0')) throw new ErrorBelo('insufficient_funds', 'No te alcanza el saldo para esa operación.');
    }
    const vence = new Date(Date.now() + 10 * 60_000).toISOString();
    tx.status = 'awaiting_approval'; tx.approval = { status: 'awaiting', expiresAt: vence };
    tx.createdAt = ahora(); tx.updatedAt = ahora();
    this.emitir(tx);
    if (this.tiempos.aprobacionApp > 0) this.programar(() => this.aprobarEnApp(tx.id), this.tiempos.aprobacionApp);
    return { id: tx.id, status: 'awaiting_approval', approvalExpiresAt: vence };
  }

  // ---------- Internos ----------
  private nuevaCotizacion(tipo: NonNullable<TxInterna['_tipoOp']>, amount: string, currency: string, debitos: Debito[], creditos: Debito[], metadata: Record<string, unknown>): TxInterna {
    const expira = Date.now() + 15 * 60_000;
    const tx: TxInterna = {
      id: uuid(), type: tipo, status: 'quoted', amount: deUnidades(aUnidades(amount), 2), currency, metadata,
      receipt: recibo({ debits: debitos, counterparty: metadata.counterpartyName ? { name: String(metadata.counterpartyName), bank: null, belotag: metadata.addressType === 'BELOTAG' ? String(metadata.address) : null, account: String(metadata.address ?? ''), accountType: String(metadata.addressType ?? '') } : null, fee: (metadata.fee as string) ?? null, feeCurrency: currency }),
      approval: { status: 'quoted', expiresAt: new Date(expira).toISOString() },
      createdAt: ahora(), updatedAt: ahora(), _tipoOp: tipo, _debitos: debitos, _creditos: creditos, _expira: expira,
    };
    this.txs.unshift(tx);
    return tx;
  }

  /** Qué sale de cada saldo: primero la moneda pedida; lo que falte, desde USDT (como Belo). */
  private async calcularDebitos(currency: string, total: string, feeUsdt?: string): Promise<Debito[]> {
    const tiene = this.saldos.get(currency) ?? '0';
    const out: Debito[] = [];
    if (comparar(tiene, total) >= 0) out.push({ currency, amount: redondear(total, 2) });
    else {
      if (mayor(tiene, '0')) out.push({ currency, amount: redondear(tiene, 2) });
      if (currency === 'USDT') throw new ErrorBelo('insufficient_funds', 'No te alcanza el saldo para esa operación.');
      const falta = restar(total, tiene);
      const p = await precioUSDT(currency);
      const usdt = dividir(falta, p.bid); // se venden dólares al precio de compra de Belo
      out.push({ currency: 'USDT', amount: redondear(sumar(usdt, feeUsdt ?? '0'), 2) });
      feeUsdt = undefined;
    }
    if (feeUsdt) {
      const u = out.find((d) => d.currency === 'USDT');
      if (u) u.amount = redondear(sumar(u.amount, feeUsdt), 2); else out.push({ currency: 'USDT', amount: feeUsdt });
    }
    const usdt = out.find((d) => d.currency === 'USDT');
    if (usdt && mayor(usdt.amount, this.saldos.get('USDT')!)) throw new ErrorBelo('insufficient_funds', 'No te alcanza el saldo para esa operación.');
    return out;
  }

  private async precioPar(base: string, quote: string, lado: 'BUY' | 'SELL'): Promise<string> {
    if (base === 'USDT') { const p = await precioUSDT(quote); return lado === 'SELL' ? p.bid : p.ask; }
    if (quote === 'USDT') { const p = await precioUSDT(base); return dividir('1', lado === 'SELL' ? p.ask : p.bid); }
    const pb = await precioUSDT(base); const pq = await precioUSDT(quote);
    return dividir(pq.bid, pb.ask);
  }
}

// ---------- utilidades ----------
function validarMonto(m: string) {
  if (!/^\d+(\.\d+)?$/.test(m) || aUnidades(m) <= 0n) throw new ErrorBelo('invalid_amount', 'El monto no es válido.');
}
function redondear(m: string, d: number) { return deUnidades(aUnidades(m), d); }

function contacto(name: string, nickname: string, belotag: string | null, fav: boolean, last: string | null, currency: string, addresses: Contacto['accounts'][0]['addresses']): Contacto {
  return { id: hex24(name), name, nickname, belotag, isFavorite: fav, tier: fav ? 'favorite' : 'recent', lastTransferAt: last, accounts: [{ currency, ownerName: name, addresses }] };
}

function recibo(p: Partial<Transaccion['receipt'] & object>): NonNullable<Transaccion['receipt']> {
  return { counterparty: null, debits: [], netAmount: null, netCurrency: null, fee: null, feeCurrency: null, taxes: null, taxCurrency: null,
    conversion: null, network: null, transactionHash: null, explorerUrl: null, bankReference: null, ...p } as NonNullable<Transaccion['receipt']>;
}

function txIngreso(monto: string, deQuien: string, cuando: string): TxInterna {
  return { id: uuid(), type: 'deposit', status: 'success', amount: deUnidades(aUnidades(monto), 2), currency: 'USDT',
    metadata: { direction: 'in', network: 'POLYGON', counterpartyName: deQuien },
    receipt: recibo({ counterparty: { name: deQuien, bank: null, belotag: null, account: null, accountType: 'POLYGON' }, netAmount: monto, netCurrency: 'USDT', fee: '0', feeCurrency: 'USDT', network: 'POLYGON' }),
    approval: null, createdAt: cuando, updatedAt: cuando };
}

function txSalida(type: string, monto: string, currency: string, nombre: string, address: string, addressType: string, cuando: string): TxInterna {
  return { id: uuid(), type, status: 'success', amount: monto, currency, metadata: { direction: 'out', address, addressType, counterpartyName: nombre },
    receipt: recibo({ counterparty: { name: nombre, bank: null, belotag: addressType === 'BELOTAG' ? address : null, account: address, accountType: addressType }, debits: [{ currency, amount: monto }], fee: '0', feeCurrency: currency }),
    approval: null, createdAt: cuando, updatedAt: cuando };
}

function publica(tx: TxInterna): Transaccion {
  const { _tipoOp, _debitos, _creditos, _expira, ...resto } = tx;
  return JSON.parse(JSON.stringify(resto));
}
