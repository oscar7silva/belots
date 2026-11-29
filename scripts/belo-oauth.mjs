// Conexión OAuth (PKCE + registro dinámico) al MCP de Belo.
// Uso:
//   node scripts/belo-oauth.mjs start            -> registra el cliente e imprime la URL de login
//   node scripts/belo-oauth.mjs finish "<url>"   -> recibe la URL de regreso (con ?code=) y guarda el token
//   node scripts/belo-oauth.mjs refresh          -> renueva el token
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const AS = 'https://bifrost.belo.app';
const RESOURCE = 'https://b2b.belo.app';
const REDIRECT = 'http://localhost:8765/callback';
const SCOPES = [
  'account:read', 'cards:read', 'cards:write', 'contacts:read', 'deposits:read',
  'end-users:read', 'payments:read', 'payments:write', 'pix:read', 'pix:write',
  'swaps:execute', 'transactions:read', 'transfers:initiate', 'transfers:read',
  'vaults:read', 'vaults:write', 'offline_access',
];
const DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../.secrets');
const STATE_FILE = path.join(DIR, 'oauth-state.json');
const TOKEN_FILE = path.join(DIR, 'belo-token.json');
const b64url = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 2), { mode: 0o600 });

async function start() {
  const reg = await fetch(`${AS}/oauth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Agente Contador (Hackathon 30X)',
      redirect_uris: [REDIRECT],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });
  const client = await reg.json();
  if (!client.client_id) throw new Error('Registro falló: ' + JSON.stringify(client));
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  save(STATE_FILE, { client_id: client.client_id, verifier, state });
  const u = new URL(`${AS}/oauth/authorize`);
  u.search = new URLSearchParams({
    response_type: 'code', client_id: client.client_id, redirect_uri: REDIRECT,
    code_challenge: challenge, code_challenge_method: 'S256', state,
    scope: SCOPES.join(' '), resource: RESOURCE,
  }).toString();
  console.log(u.toString());
}

async function token(params) {
  const r = await fetch(`${AS}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const t = await r.json();
  if (!t.access_token) throw new Error('Token falló: ' + JSON.stringify(t));
  t.obtained_at = Date.now();
  return t;
}

async function finish(back) {
  const st = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const u = new URL(back);
  if (u.searchParams.get('state') !== st.state) throw new Error('state no coincide');
  const code = u.searchParams.get('code');
  if (!code) throw new Error('No vino code: ' + u.search);
  const t = await token({
    grant_type: 'authorization_code', code, redirect_uri: REDIRECT,
    client_id: st.client_id, code_verifier: st.verifier, resource: RESOURCE,
  });
  save(TOKEN_FILE, { ...t, client_id: st.client_id });
  console.log('OK token guardado. scope:', t.scope, 'expira en (s):', t.expires_in, 'refresh:', !!t.refresh_token);
}

async function refresh() {
  const old = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
  const t = await token({ grant_type: 'refresh_token', refresh_token: old.refresh_token, client_id: old.client_id, resource: RESOURCE });
  save(TOKEN_FILE, { ...old, ...t });
  console.log('OK token renovado');
}

const [cmd, arg] = process.argv.slice(2);
({ start, finish: () => finish(arg), refresh })[cmd]?.().catch((e) => { console.error(e.message); process.exit(1); })
  ?? console.log('comandos: start | finish <url> | refresh');
