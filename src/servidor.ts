// Servidor de Belots: panel web + API del panel + webhook de WhatsApp.
import crypto from 'node:crypto';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import { BeloSimulado } from './belo/simulado.js';
import { BeloReal } from './belo/real.js';
import { TokenBelo } from './belo/oauth.js';
import { Equipo, explicarError } from './equipo.js';
import { leerWebhook } from './whatsapp/evolution.js';
import { usaIA } from './agentes/redaccion.js';

const PUERTO = Number(process.env.PORT || 3000);
const CLAVE_PANEL = process.env.PANEL_CLAVE || '';
const TOKEN_WEBHOOK = process.env.WEBHOOK_TOKEN || '';

const simulado = new Equipo({ modo: 'simulado', sim: new BeloSimulado() });
let real: Equipo | null = null;
if (new TokenBelo().existe() && process.env.BELO_REAL !== '0') {
  real = new Equipo({ modo: 'real', real: new BeloReal() });
  void real.vigilarIngresos(true);
  setInterval(() => void real!.vigilarIngresos(), 60_000).unref();
}
// Memo revisa el calendario una vez por hora (avisa un día antes de cada pago fijo).
const avisados = new Set<string>();
setInterval(() => {
  const hoy = new Date().toISOString().slice(0, 10);
  const hora = new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Bogota' });
  for (const eq of [simulado, real]) {
    if (!eq || Number(hora) !== 9 || avisados.has(eq.modo + hoy)) continue;
    avisados.add(eq.modo + hoy);
    void eq.revisarCalendario();
  }
}, 3600_000).unref();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '200kb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

function claveValida(c: unknown): boolean {
  if (!CLAVE_PANEL || typeof c !== 'string') return false;
  const a = Buffer.from(c), b = Buffer.from(CLAVE_PANEL);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Elige el equipo según el modo pedido. El real exige la clave del panel en cada llamada. */
function equipo(req: Request, res: Response): Equipo | null {
  const modo = (req.query.modo ?? req.body?.modo ?? 'simulado') as string;
  if (modo !== 'real') return simulado;
  if (!real) { res.status(409).json({ error: 'La cuenta real no está conectada en este servidor.' }); return null; }
  if (!claveValida(req.get('x-belots-clave') ?? req.query.clave)) { res.status(401).json({ error: 'Para ver tu cuenta real necesitas la clave del panel.' }); return null; }
  return real;
}

const envolver = (f: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
  f(req, res).catch((e) => { console.error(e); res.status(500).json({ error: explicarError(e) }); next; });

app.get('/salud', (_req, res) => res.json({ ok: true }));

app.get('/api/estado', envolver(async (req, res) => {
  const eq = equipo(req, res); if (!eq) return;
  res.json({ ...(await eq.foto()), realDisponible: Boolean(real), realConClave: Boolean(CLAVE_PANEL), redaccionConIA: usaIA() });
}));

const intentos = new Map<string, { n: number; desde: number }>();
app.post('/api/clave', (req, res) => {
  const ip = req.ip ?? '?';
  const i = intentos.get(ip);
  if (i && Date.now() - i.desde < 60_000 && i.n >= 5) return res.status(429).json({ error: 'Demasiados intentos. Espera un minuto.' });
  if (!i || Date.now() - i.desde >= 60_000) intentos.set(ip, { n: 1, desde: Date.now() }); else i.n++;
  if (!real) return res.status(409).json({ error: 'La cuenta real no está conectada en este servidor.' });
  res.json({ ok: claveValida(req.body?.clave) });
});

app.get('/api/eventos', (req, res) => {
  const eq = equipo(req, res); if (!eq) return;
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 3000\n\n');
  const quitar = eq.alCambiar((e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
  const latido = setInterval(() => res.write(': latido\n\n'), 25_000);
  req.on('close', () => { quitar(); clearInterval(latido); });
});

app.post('/api/agentes/:agente', envolver(async (req, res) => {
  const eq = equipo(req, res); if (!eq) return;
  const err = eq.cambiarConfig(req.params.agente, req.body?.cambio ?? {});
  if (err) return res.status(400).json({ error: err });
  res.json({ ok: true });
}));

app.post('/api/escena', envolver(async (req, res) => {
  const eq = equipo(req, res); if (!eq) return;
  if (eq.modo !== 'simulado') return res.status(400).json({ error: 'La escena solo corre en el modo simulado.' });
  eq.reiniciarParaEscena();
  await eq.simularEscena('500');
  res.json({ ok: true });
}));

app.post('/api/memo/pagar/:id', envolver(async (req, res) => {
  const eq = equipo(req, res); if (!eq) return;
  await eq.pagarFijo(req.params.id);
  res.json({ ok: true });
}));

app.post('/api/clara/resumen', envolver(async (req, res) => {
  const eq = equipo(req, res); if (!eq) return;
  await eq.enviarResumen();
  res.json({ ok: true });
}));

app.post('/api/decidir/:id', envolver(async (req, res) => {
  const eq = equipo(req, res); if (!eq) return;
  const r = req.body?.respuesta;
  if (r !== 'si' && r !== 'no') return res.status(400).json({ error: 'Responde sí o no.' });
  res.json({ ok: true, mensaje: await eq.decidir(req.params.id, r, 'panel') });
}));

app.post('/api/whatsapp/probar', envolver(async (req, res) => {
  // Simula que la persona escribe por WhatsApp (para la demo, sin WhatsApp real).
  const eq = equipo(req, res); if (!eq) return;
  const texto = String(req.body?.texto ?? '').slice(0, 300);
  if (!texto) return res.status(400).json({ error: 'Escribe algo.' });
  await eq.alMensaje(texto);
  res.json({ ok: true });
}));

app.post('/api/simulado/reiniciar', (_req, res) => { simulado.reiniciarSimulado(); res.json({ ok: true }); });

// Webhook de Evolution API: respuestas "sí / no" y órdenes cortas del dueño de la cuenta.
// Va al equipo de la demo, salvo WHATSAPP_EQUIPO=real (y la cuenta real conectada).
app.post('/webhook/whatsapp', envolver(async (req, res) => {
  const t = String(req.query.token ?? req.get('x-webhook-token') ?? '');
  if (!TOKEN_WEBHOOK || t.length !== TOKEN_WEBHOOK.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(TOKEN_WEBHOOK))) {
    return res.status(401).json({ error: 'no autorizado' });
  }
  res.json({ ok: true }); // responder rápido; Evolution reintenta si tarda
  const eq = (process.env.WHATSAPP_EQUIPO === 'real' && real) ? real : simulado;
  const m = leerWebhook(req.body, eq.wa.destino);
  if (m) await eq.alMensaje(m.texto);
}));

const WEB = path.resolve(process.env.BELOTS_WEB || 'web');
app.use(express.static(WEB, { extensions: ['html'], maxAge: '5m' }));
app.get('*', (_req, res) => res.sendFile(path.join(WEB, 'index.html')));

app.listen(PUERTO, () => {
  console.log(`Belots escuchando en :${PUERTO} · real: ${real ? 'conectado (solo consulta y cotiza)' : 'no'} · WhatsApp: ${simulado.wa.dryRun ? 'solo log' : 'envía'} · redacción con IA: ${usaIA() ? 'sí' : 'no'}`);
});
