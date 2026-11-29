// Token OAuth de Belo con renovación automática (misma lógica que scripts/belo-oauth.mjs).
import fs from 'node:fs';
import path from 'node:path';

const AS = 'https://bifrost.belo.app';
const RESOURCE = 'https://b2b.belo.app';
const MARGEN_MS = 120_000; // renovar 2 min antes de que venza

interface TokenGuardado {
  access_token: string; refresh_token?: string; expires_in?: number; obtained_at?: number;
  client_id: string; scope?: string; token_type?: string;
}

export class TokenBelo {
  private renovando: Promise<string> | null = null;
  constructor(private archivo = process.env.BELO_TOKEN_FILE || path.resolve('.secrets/belo-token.json')) {}

  existe(): boolean {
    return fs.existsSync(this.archivo);
  }

  private leer(): TokenGuardado {
    return JSON.parse(fs.readFileSync(this.archivo, 'utf8'));
  }

  private vencido(t: TokenGuardado): boolean {
    if (!t.obtained_at || !t.expires_in) return false;
    return Date.now() > t.obtained_at + t.expires_in * 1000 - MARGEN_MS;
  }

  async obtener(forzarRenovacion = false): Promise<string> {
    const t = this.leer();
    if (!forzarRenovacion && !this.vencido(t)) return t.access_token;
    this.renovando ??= this.renovar(t).finally(() => { this.renovando = null; });
    return this.renovando;
  }

  private async renovar(viejo: TokenGuardado): Promise<string> {
    if (!viejo.refresh_token) throw new Error('La conexión con Belo venció y no se puede renovar sola. Hay que volver a conectarla.');
    const r = await fetch(`${AS}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token', refresh_token: viejo.refresh_token,
        client_id: viejo.client_id, resource: RESOURCE,
      }),
    });
    const t = (await r.json()) as Partial<TokenGuardado> & { error?: string };
    if (!t.access_token) throw new Error('No se pudo renovar la conexión con Belo. Hay que volver a conectarla.');
    const nuevo = { ...viejo, ...t, obtained_at: Date.now() } as TokenGuardado;
    fs.writeFileSync(this.archivo, JSON.stringify(nuevo, null, 2), { mode: 0o600 });
    return nuevo.access_token;
  }
}
