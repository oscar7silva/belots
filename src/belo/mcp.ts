// Cliente MCP (Streamable HTTP) del servidor de Belo. Port de scripts/belo-mcp.mjs.
import { TokenBelo } from './oauth.js';

const URL_MCP = process.env.BELO_MCP_URL || 'https://b2b.belo.app/mcp';
const PROTOCOLO = '2025-06-18';

interface RespuestaRpc { jsonrpc: '2.0'; id?: number; result?: any; error?: { code: number; message: string } }

export class ClienteMcp {
  private sid: string | null = null;
  private id = 0;
  private iniciado: Promise<void> | null = null;
  constructor(private token = new TokenBelo()) {}

  private async rpc(method: string, params?: unknown, notificacion = false, reintento = false): Promise<RespuestaRpc | null> {
    const body = { jsonrpc: '2.0', method, ...(params ? { params } : {}), ...(notificacion ? {} : { id: ++this.id }) };
    const miId = this.id;
    const r = await fetch(URL_MCP, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await this.token.obtener()}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': PROTOCOLO,
        ...(this.sid ? { 'Mcp-Session-Id': this.sid } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    this.sid = r.headers.get('mcp-session-id') || this.sid;
    const txt = await r.text();
    if (r.status === 401 && !reintento) {
      await this.token.obtener(true);
      return this.rpc(method, params, notificacion, true);
    }
    if (r.status === 404 && this.sid && !reintento && method !== 'initialize') {
      // la sesión del servidor expiró: reabrir
      this.sid = null; this.iniciado = null;
      await this.iniciar();
      return this.rpc(method, params, notificacion, true);
    }
    if (notificacion) return null;
    if (!r.ok) throw new Error(`Belo respondió ${r.status}`);
    const ct = r.headers.get('content-type') || '';
    if (ct.includes('event-stream')) {
      const datos = txt.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)));
      return datos.find((d) => d.id === miId) ?? datos.at(-1);
    }
    return JSON.parse(txt);
  }

  iniciar(): Promise<void> {
    this.iniciado ??= (async () => {
      await this.rpc('initialize', { protocolVersion: PROTOCOLO, capabilities: {}, clientInfo: { name: 'belots', version: '1.0' } });
      await this.rpc('notifications/initialized', undefined, true);
    })().catch((e) => { this.iniciado = null; throw e; });
    return this.iniciado;
  }

  async listarHerramientas(): Promise<any[]> {
    await this.iniciar();
    const r = await this.rpc('tools/list', {});
    return r?.result?.tools ?? [];
  }

  /** Llama una herramienta y devuelve su `structuredContent` (o el JSON del texto). */
  async llamar<T = unknown>(nombre: string, args: Record<string, unknown> = {}): Promise<T> {
    await this.iniciar();
    const r = await this.rpc('tools/call', { name: nombre, arguments: args });
    if (r?.error) throw new ErrorHerramienta(nombre, String(r.error.code), r.error.message);
    const res = r?.result ?? {};
    const texto = (res.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n');
    let datos: any = res.structuredContent;
    if (datos === undefined) {
      try { datos = JSON.parse(texto); } catch { datos = { text: texto }; }
    }
    if (res.isError) {
      // Belo responde los errores como texto: "...\nhint: ...\ncode: insufficient_funds (...)"
      const codigo = datos?.code ?? texto.match(/code:\s*([a-z0-9_]+)/i)?.[1] ?? 'error';
      const pista = datos?.hint ?? texto.match(/hint:\s*(.+)/i)?.[1] ?? texto;
      throw new ErrorHerramienta(nombre, codigo, pista);
    }
    return datos as T;
  }
}

export class ErrorHerramienta extends Error {
  constructor(public herramienta: string, public codigo: string, public pista: string) {
    super(`${herramienta}: ${codigo}`);
  }
}
