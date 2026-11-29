// Cliente mínimo del MCP de Belo (Streamable HTTP).
// Uso: node scripts/belo-mcp.mjs tools
//      node scripts/belo-mcp.mjs call <tool> '<json args>'
import fs from 'node:fs';
import path from 'node:path';

const URL_MCP = 'https://b2b.belo.app/mcp';
const TOKEN_FILE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../.secrets/belo-token.json');
const tok = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8')).access_token;
let sid = null; let id = 0;

async function rpc(method, params, notify = false) {
  const body = { jsonrpc: '2.0', method, ...(params ? { params } : {}), ...(notify ? {} : { id: ++id }) };
  const r = await fetch(URL_MCP, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18',
      ...(sid ? { 'Mcp-Session-Id': sid } : {}),
    },
    body: JSON.stringify(body),
  });
  sid = r.headers.get('mcp-session-id') || sid;
  const txt = await r.text();
  if (notify) return null;
  if (!r.ok) throw new Error(`${r.status} ${txt}`);
  const ct = r.headers.get('content-type') || '';
  if (ct.includes('event-stream')) {
    const datas = txt.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)));
    return datas.find((d) => d.id === id) ?? datas.at(-1);
  }
  return JSON.parse(txt);
}

const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'agente-contador', version: '0.1' } });
await rpc('notifications/initialized', null, true);
const [cmd, name, args] = process.argv.slice(2);
if (cmd === 'tools') {
  const r = await rpc('tools/list', {});
  console.log(JSON.stringify({ server: init.result?.serverInfo, instructions: init.result?.instructions, tools: r.result?.tools ?? r }, null, 2));
} else if (cmd === 'call') {
  const r = await rpc('tools/call', { name, arguments: args ? JSON.parse(args) : {} });
  console.log(JSON.stringify(r.result ?? r, null, 2));
}
