// WhatsApp por Evolution API. Un solo destino (el dueño de la cuenta).
// Por defecto WHATSAPP_DRY_RUN=1: no envía nada, solo lo registra en el log.
import fs from 'node:fs';
import path from 'node:path';

export interface MensajeSaliente { cuando: string; para: string; texto: string; enviado: boolean; simulado: boolean; error?: string }

const LOG = path.resolve(process.env.BELOTS_DATOS || 'datos', 'whatsapp.log');

export class WhatsApp {
  readonly dryRun = process.env.WHATSAPP_DRY_RUN !== '0';
  readonly destino = (process.env.WHATSAPP_DESTINO || '').replace(/\D/g, '');
  private url = (process.env.EVOLUTION_API_URL || '').replace(/\/$/, '');
  private apikey = process.env.EVOLUTION_API_KEY || '';
  private instancia = process.env.EVOLUTION_INSTANCE || '';
  readonly bandeja: MensajeSaliente[] = [];

  configurado() { return Boolean(this.url && this.apikey && this.instancia && this.destino); }

  async enviar(texto: string): Promise<MensajeSaliente> {
    const m: MensajeSaliente = { cuando: new Date().toISOString(), para: enmascarar(this.destino), texto, enviado: false, simulado: this.dryRun };
    if (!this.dryRun && this.configurado()) {
      try {
        const r = await fetch(`${this.url}/message/sendText/${encodeURIComponent(this.instancia)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: this.apikey },
          body: JSON.stringify({ number: this.destino, text: texto, linkPreview: false }),
          signal: AbortSignal.timeout(20_000),
        });
        m.enviado = r.ok;
        if (!r.ok) m.error = `No se pudo enviar (${r.status})`;
      } catch {
        m.error = 'No se pudo enviar';
      }
    }
    this.bandeja.unshift(m);
    this.bandeja.length = Math.min(this.bandeja.length, 100);
    registrar(m);
    return m;
  }
}

function registrar(m: MensajeSaliente) {
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    fs.appendFileSync(LOG, JSON.stringify(m) + '\n');
  } catch { /* el log no debe tumbar el servicio */ }
  console.log(`[whatsapp${m.simulado ? ' · simulado' : ''}] ${m.texto.replace(/\n/g, ' ')}`);
}

function enmascarar(n: string) { return n ? n.slice(0, 2) + '•••••' + n.slice(-4) : '(sin destino)'; }

// ---------- Entrada (webhook de Evolution) ----------

export interface MensajeEntrante { de: string; texto: string }

/**
 * Lee un evento `messages.upsert` de Evolution y devuelve el texto si viene del destino.
 * Considera el direccionamiento por LID (remoteJid @lid con el número en remoteJidAlt/senderPn).
 */
export function leerWebhook(body: any, destino: string): MensajeEntrante | null {
  const ev = String(body?.event ?? '').toLowerCase().replace('_', '.');
  if (ev && ev !== 'messages.upsert') return null;
  const d = Array.isArray(body?.data) ? body.data[0] : body?.data;
  if (!d?.key || d.key.fromMe) return null;
  const candidatos = [d.key.remoteJid, d.key.remoteJidAlt, d.key.senderPn, d.key.participant]
    .filter(Boolean).map((j: string) => String(j).split('@')[0].replace(/\D/g, ''));
  if (!destino || !candidatos.includes(destino)) return null;
  const texto = d.message?.conversation ?? d.message?.extendedTextMessage?.text
    ?? d.message?.buttonsResponseMessage?.selectedDisplayText ?? d.message?.listResponseMessage?.title ?? '';
  return texto ? { de: destino, texto: String(texto).trim() } : null;
}

export type Intencion =
  | { tipo: 'si' } | { tipo: 'no' } | { tipo: 'estado' } | { tipo: 'ayuda' }
  | { tipo: 'prender' | 'apagar'; agente: 'clara' | 'max' | 'memo' }
  | { tipo: 'ajuste'; agente: 'clara' | 'max'; cambio: Record<string, unknown> }
  | { tipo: 'desconocido' };

/** Entiende respuestas cortas en español: "sí", "no", "prende a Max", "Clara, aparta 25 %". */
export function entender(texto: string): Intencion {
  const t = texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¡!¿?.,]/g, ' ').trim();
  if (/^(si|sii+|dale|ok|okay|de una|hazlo|aprobar|aprobado|va|listo|claro)\b/.test(t)) return { tipo: 'si' };
  if (/^(no|nop|nel|rechazar|cancelar|cancela|para)\b/.test(t)) return { tipo: 'no' };
  const agente = (['clara', 'max', 'memo'] as const).find((a) => t.includes(a));
  if (agente && /\b(prende|enciende|activa|prender|encender)\b/.test(t)) return { tipo: 'prender', agente };
  if (agente && /\b(apaga|desactiva|apagar)\b/.test(t)) return { tipo: 'apagar', agente };
  const n = t.match(/(\d+(?:[.,]\d+)?)\s*%?/);
  if (agente === 'clara' && n && /aparta|impuesto/.test(t)) return { tipo: 'ajuste', agente: 'clara', cambio: { pctImpuestos: Number(n[1].replace(',', '.')) } };
  if (agente === 'max' && n && /ahorr/.test(t)) return { tipo: 'ajuste', agente: 'max', cambio: { pctAhorro: Number(n[1].replace(',', '.')) } };
  if (agente === 'max') {
    const perfil = ['tranquilo', 'normal', 'atrevido'].find((p) => t.includes(p));
    if (perfil) return { tipo: 'ajuste', agente: 'max', cambio: { perfil } };
  }
  if (/\b(estado|como voy|saldo|resumen)\b/.test(t)) return { tipo: 'estado' };
  if (/\b(ayuda|hola|menu)\b/.test(t)) return { tipo: 'ayuda' };
  return { tipo: 'desconocido' };
}
