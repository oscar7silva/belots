// Panel de Belots. Sin librerías. Todo texto se inserta con textContent.
'use strict';

const AGENTES = {
  clara: { nombre: 'Clara', rol: 'la Contadora', lema: 'Aparta tus impuestos y te dice en simple en qué se fue tu plata.', color: 'var(--clara)' },
  max: { nombre: 'Max', rol: 'el Inversionista', lema: 'Busca dónde rinde más tu ahorro, sin pasarse de tus límites.', color: 'var(--max)' },
  memo: { nombre: 'Memo', rol: 'el Pagador', lema: 'Se acuerda de tus pagos y los sigue hasta que llegan.', color: 'var(--memo)' },
  justo: { nombre: 'Justo', rol: 'el Revisor Fiscal', lema: 'Revisa todo con tus reglas. Nunca mueve plata.', color: 'var(--justo)' },
};
const INFO = {
  clara: { objetivo: 'Que nunca te falte para impuestos.', ayuda: 'Cada vez que te pagan, aparta tu % en dólares y te dice en simple cuánto ganaste.' },
  max: { objetivo: 'Que tu ahorro rinda más.', ayuda: 'Compara cuánto rinde cada moneda en Belo y te propone dónde dejarlo, sin pasarse de tu riesgo.' },
  memo: { objetivo: 'Que no se te olvide ningún pago.', ayuda: 'Separa lo de tus pagos fijos (familia, arriendo), los prepara y los sigue hasta que llegan.' },
  justo: { objetivo: 'Que ninguna IA mueva tu plata por fuera de tus reglas.', ayuda: 'Revisa cada propuesta, la frena o la ajusta y te explica por qué. Nunca mueve plata.' },
};
const QUIEN = {
  ...AGENTES,
  tu: { nombre: 'Tú', color: 'var(--tu)' },
  belo: { nombre: 'Belo', color: 'var(--belo)' },
  belots: { nombre: 'Belots · resumen para ti', color: 'var(--ok)' },
};
const DECISION = { aprobar: 'Visto bueno', ajustar: 'Bajó el monto', vetar: 'Lo frenó' };
const NOMBRE_MONEDA = { USDT: 'Dólares', BRAt: 'Reales', ARGt: 'Pesos argentinos', COLt: 'Pesos colombianos', MEXt: 'Pesos mexicanos', USDC: 'Dólares (USDC)' };

let modo = 'simulado';
let estado = null;
let fuente = null;

// ---------- utilidades ----------
const $ = (s) => document.querySelector(s);
function el(tag, attrs = {}, ...hijos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'style') n.setAttribute('style', v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const h of hijos.flat()) if (h !== null && h !== undefined && h !== false) n.append(h.nodeType ? h : String(h));
  return n;
}
function icono(id, cls = 'ic') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#i-' + id); s.append(u); return s;
}
function dinero(m, moneda = 'USDT') {
  const n = Number(m || 0);
  const dec = Math.abs(n) >= 1000 || Number.isInteger(n) ? 0 : 2;
  const txt = n.toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: 2 });
  if (moneda === 'USDT' || moneda === 'USDC') return '$' + txt;
  const simb = { BRAt: 'R$ ', ARGt: 'ARS ', COLt: 'COP ', MEXt: 'MXN ' }[moneda] || '';
  return simb + txt;
}
const hora = (iso) => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
function avisar(t) {
  const a = $('#aviso'); a.textContent = t; a.hidden = false;
  clearTimeout(avisar.t); avisar.t = setTimeout(() => { a.hidden = true; }, 4000);
}
function clave() { return localStorage.getItem('belots-clave') || ''; }

async function api(ruta, cuerpo) {
  const url = ruta + (ruta.includes('?') ? '&' : '?') + 'modo=' + modo;
  const r = await fetch(url, {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(modo === 'real' ? { 'x-belots-clave': clave() } : {}) },
    body: cuerpo === undefined ? undefined : JSON.stringify({ ...cuerpo, modo }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Algo salió mal. Intenta de nuevo.');
  return j;
}

// ---------- carga y tiempo real ----------
let pidiendo = false, otraVez = false;
async function cargar() {
  if (pidiendo) { otraVez = true; return; }
  pidiendo = true;
  try {
    estado = await api('/api/estado');
    pintar();
  } catch (e) {
    if (modo === 'real') { localStorage.removeItem('belots-clave'); avisar(e.message); cambiarModo('simulado'); }
    else avisar(e.message);
  } finally {
    pidiendo = false;
    if (otraVez) { otraVez = false; cargar(); }
  }
}

function escuchar() {
  if (fuente) fuente.close();
  const q = 'modo=' + modo + (modo === 'real' ? '&clave=' + encodeURIComponent(clave()) : '');
  fuente = new EventSource('/api/eventos?' + q);
  let t = null;
  fuente.onmessage = () => { clearTimeout(t); t = setTimeout(cargar, 120); };
}

function cambiarModo(m) {
  modo = m;
  document.querySelectorAll('.barra .segmentado button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.modo === m)));
  escuchar();
  cargar();
}

// ---------- pintar ----------
function pintar() {
  const e = estado;
  document.body.dataset.modo = e.modo;
  $('#acciones-demo').hidden = e.modo !== 'simulado'; $('#btn-reiniciar').hidden = e.modo !== 'simulado';
  $('#nota-modo').textContent = e.modo === 'simulado'
    ? 'Demo con $1.000 ficticios, contactos de ejemplo y precios reales de Belo. Nada de esto toca plata de verdad.'
    : (e.realPuedeConfirmar
      ? 'Tu cuenta real. Cada operación necesita tu sí aquí o por WhatsApp, y luego tu aprobación en la app de Belo.'
      : 'Tu cuenta real. Por ahora Belots solo consulta y cotiza: no puede mover plata.');
  $('#nota-wa').textContent = e.whatsapp.simulado
    ? 'Así te llegarían los mensajes. Ahora mismo no se envía nada a WhatsApp: puedes responder aquí abajo.'
    : 'Los mensajes llegan a tu WhatsApp ' + (e.whatsapp.destino || '') + '. También puedes responder aquí.';
  pintarCuenta(e);
  pintarTarjetas(e);
  pintarQuienes();
  pintarAnalisis(e);
  pintarLinea(e);
  pintarChat(e);
  pintarRendimientos(e);
  $('#btn-escena').disabled = e.ocupado || simulando;
}

function pintarCuenta(e) {
  const c = $('#saldos'); c.replaceChildren();
  if (e.errorSaldos) { c.append(el('p', { class: 'nota' }, e.errorSaldos)); }
  for (const s of e.saldos) {
    c.append(el('div', { class: 'saldo' },
      el('span', {}, NOMBRE_MONEDA[s.moneda] || s.nombre),
      el('strong', {}, dinero(s.disponible, s.moneda)),
      s.rinde ? el('em', {}, 'rinde ' + s.rinde.replace('.', ',').replace('%', ' %') + ' al año') : null));
  }
  $('#sobre-impuestos').textContent = dinero(e.sobres.impuestos);
  $('#sobre-ahorro').textContent = dinero(e.sobres.ahorro);
}

function interruptor(id, checked, onchange, disabled, etiqueta) {
  return el('label', { class: 'interruptor', title: etiqueta },
    el('input', { type: 'checkbox', id, role: 'switch', checked, disabled, 'aria-label': etiqueta, onchange }),
    el('span'));
}

async function cambiar(agente, cambio) {
  marcarPaso(2);
  try { await api('/api/agentes/' + agente, { cambio }); }
  catch (err) { avisar(err.message); }
  cargar();
}

function selectorModo(agente, actual) {
  const seg = el('div', { class: 'segmentado chico', role: 'radiogroup', 'aria-label': 'Cómo trabaja ' + AGENTES[agente].nombre });
  for (const [v, t] of [['ensayo', 'Solo avísame'], ['prepara_y_pregunta', 'Hazlo si apruebo']]) {
    seg.append(el('button', { type: 'button', role: 'radio', 'aria-checked': String(actual === v), onclick: () => cambiar(agente, { modo: v }) }, t));
  }
  return seg;
}

function numero(valor, min, max, paso, alCambiar, etiqueta) {
  return el('input', { type: 'number', value: valor, min, max, step: paso, 'aria-label': etiqueta,
    onchange: (ev) => { const v = Number(ev.target.value); if (Number.isFinite(v)) alCambiar(v); } });
}

function pintarTarjetas(e) {
  const cont = $('#tarjetas');
  // No repintar mientras alguien escribe en una tarjeta.
  if (cont.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') return;
  cont.replaceChildren();
  const c = e.config;
  for (const id of ['clara', 'max', 'memo', 'justo']) {
    const a = AGENTES[id], cfg = c[id];
    const t = el('article', { class: 'tarjeta' + (cfg.encendido ? '' : ' apagada') + (escribiendo === id ? ' activo' : ''), 'data-agente': id, style: '--color:' + a.color, 'aria-label': a.nombre });
    t.append(el('header', {},
      el('div', { class: 'avatar' }, icono(id)),
      el('div', {}, el('h3', {}, a.nombre), el('div', { class: 'rol' }, a.rol)),
      interruptor('sw-' + id, cfg.encendido, (ev) => cambiar(id, { encendido: ev.target.checked }), id === 'justo',
        id === 'justo' ? 'Justo no se apaga' : (cfg.encendido ? 'Apagar a ' : 'Prender a ') + a.nombre)));
    t.append(el('p', { class: 'objetivo' }, el('b', {}, 'Objetivo: '), INFO[id].objetivo));
    t.append(el('p', { class: 'lema' }, INFO[id].ayuda));
    if (id !== 'justo') t.append(el('div', { class: 'campo' }, '¿Cómo quieres que trabaje?', selectorModo(id, cfg.modo)));

    if (id === 'clara') {
      t.append(el('label', { class: 'campo' }, '¿Qué % de cada pago aparto para impuestos?',
        el('div', { class: 'fila' }, numero(cfg.pctImpuestos, 0, 60, 1, (v) => cambiar('clara', { pctImpuestos: v }), '% para impuestos'), '%')));
      const sel = el('select', { 'aria-label': 'Cada cuánto el resumen', onchange: (ev) => cambiar('clara', { resumen: ev.target.value }) },
        el('option', { value: 'semanal', selected: cfg.resumen === 'semanal' }, 'Semanal'),
        el('option', { value: 'mensual', selected: cfg.resumen === 'mensual' }, 'Mensual'));
      t.append(el('label', { class: 'campo' }, '¿Cada cuánto te mando el resumen?', sel));
      t.append(el('button', { class: 'boton chico', type: 'button', onclick: () => accion('/api/clara/resumen', 'Clara te mandó el resumen.') }, 'Pedir el resumen ahora'));
    }
    if (id === 'max') {
      t.append(el('label', { class: 'campo' }, '¿Qué % de cada pago va a ahorro?',
        el('div', { class: 'fila' }, numero(cfg.pctAhorro, 0, 80, 1, (v) => cambiar('max', { pctAhorro: v }), '% para ahorro'), '%')));
      const seg = el('div', { class: 'segmentado chico', role: 'radiogroup', 'aria-label': 'Qué tan arriesgado' });
      for (const [v, txt] of [['tranquilo', 'Tranquilo'], ['normal', 'Normal'], ['atrevido', 'Atrevido']]) {
        seg.append(el('button', { type: 'button', role: 'radio', 'aria-checked': String(cfg.perfil === v), onclick: () => cambiar('max', { perfil: v }) }, txt));
      }
      t.append(el('div', { class: 'campo' }, '¿Qué tan arriesgado?', seg,
        el('span', { class: 'sello' }, { tranquilo: 'Nada en monedas que se devalúan.', normal: 'Hasta 20 % del ahorro en monedas que se devalúan.', atrevido: 'Hasta 40 % del ahorro en monedas que se devalúan.' }[cfg.perfil])));
    }
    if (id === 'memo') {
      const lista = el('div', { class: 'campo' }, '¿Qué pagos fijos tienes?');
      if (!cfg.pagosFijos.length) lista.append(el('span', { class: 'sello' }, 'Aún no tienes pagos fijos.'));
      for (const p of cfg.pagosFijos) {
        const otros = () => cfg.pagosFijos.map((x) => ({ id: x.id, montoUSD: x.montoUSD, dia: x.dia }));
        lista.append(el('div', { class: 'fijo' },
          el('strong', {}, p.nombre),
          el('span', { class: 'fila', style: 'flex-basis:auto;gap:4px' },
            el('button', { class: 'boton chico', type: 'button', onclick: () => accion('/api/memo/pagar/' + p.id, 'Memo está preparando el pago.') }, 'Preparar'),
            el('button', { class: 'boton chico icono', type: 'button', 'aria-label': 'Quitar ' + p.nombre, title: 'Quitar',
              onclick: () => cambiar('memo', { pagosFijos: otros().filter((x) => x.id !== p.id) }) }, icono('x'))),
          el('div', { class: 'fila' }, '$', numero(p.montoUSD, 1, 100000, 1, (v) => cambiar('memo', { pagosFijos: otros().map((x) => (x.id === p.id ? { ...x, montoUSD: v } : x)) }), 'Monto de ' + p.nombre),
            'día', numero(p.dia, 1, 31, 1, (v) => cambiar('memo', { pagosFijos: otros().map((x) => (x.id === p.id ? { ...x, dia: v } : x)) }), 'Día de ' + p.nombre))));
      }
      t.append(lista);
      t.append(formPago(cfg));
      t.append(el('label', { class: 'campo' }, el('div', { class: 'fila' },
        interruptor('sw-memo-aviso', cfg.avisarDiaAntes, (ev) => cambiar('memo', { avisarDiaAntes: ev.target.checked }), false, 'Avisar un día antes'),
        '¿Te aviso un día antes?')));
    }
    if (id === 'justo') {
      t.append(el('label', { class: 'campo' }, '¿Desde qué monto siempre te pregunto?',
        el('div', { class: 'fila' }, '$', numero(cfg.umbral, 1, 100000, 1, (v) => cambiar('justo', { umbral: v }), 'Monto para preguntar'))));
      t.append(el('label', { class: 'campo' }, el('div', { class: 'fila' },
        interruptor('sw-justo-nuevos', cfg.contactosNuevosPreguntan, (ev) => cambiar('justo', { contactosNuevosPreguntan: ev.target.checked }), false, 'Contactos nuevos preguntan'),
        '¿Contactos nuevos siempre preguntan?')));
      t.append(el('div', { class: 'sello' }, icono('lock'), 'Justo no se apaga: es el que te cuida.'));
    }
    cont.append(t);
  }
}

function formPago(cfg) {
  const d = el('details', { class: 'agregar' }, el('summary', {}, 'Agregar un pago fijo'));
  const nombre = el('input', { placeholder: 'A quién (ej. Mamá)', maxlength: 40, 'aria-label': 'A quién' });
  const medio = el('select', { 'aria-label': 'Por dónde' },
    el('option', { value: 'belotag' }, 'Usuario de Belo (dólares)'),
    el('option', { value: 'cvu' }, 'CVU en Argentina (pesos)'),
    el('option', { value: 'alias' }, 'Alias en Argentina (pesos)'));
  const clave = el('input', { placeholder: 'Usuario, CVU o alias', maxlength: 40, 'aria-label': 'Usuario, CVU o alias' });
  const monto = el('input', { type: 'number', min: 1, step: 1, placeholder: 'Monto en dólares', 'aria-label': 'Monto en dólares' });
  const dia = el('input', { type: 'number', min: 1, max: 31, step: 1, placeholder: 'Día', 'aria-label': 'Día del mes' });
  const f = el('form', { class: 'campo', onsubmit: async (ev) => {
    ev.preventDefault();
    const actuales = cfg.pagosFijos.map((x) => ({ id: x.id, montoUSD: x.montoUSD, dia: x.dia }));
    await cambiar('memo', { pagosFijos: [...actuales, { nombre: nombre.value, medio: medio.value, clave: clave.value, montoUSD: Number(monto.value), dia: Number(dia.value) }] });
  } }, nombre, medio, clave, el('div', { class: 'fila' }, monto, dia), el('button', { class: 'boton chico', type: 'submit' }, 'Agregar'));
  d.append(f);
  return d;
}

const PASOS = [['esperando', 'Esperando tu sí'], ['en_app', 'En la app de Belo'], ['en_camino', 'En camino'], ['llego', 'Llegó']];
function progreso(pe) {
  const orden = ['esperando', 'confirmando', 'en_app', 'en_camino', 'llego'];
  const i = orden.indexOf(pe.estado);
  const finales = { rechazada: 'No se hizo', fallo: 'No salió', bloqueada: 'Solo consulta', vencida: 'Precio vencido' };
  const p = el('div', { class: 'progreso', 'aria-label': 'Estado' });
  if (finales[pe.estado]) { p.append(el('span', { class: 'mal' }, finales[pe.estado])); return p; }
  for (const [k, t] of PASOS) {
    const j = orden.indexOf(k);
    p.append(el('span', { class: j < i || (j === i && k === 'llego') ? 'hecho' : '' }, (j === i && k !== 'llego' ? '· ' : '') + t));
  }
  return p;
}

function pintarLinea(e) {
  const ol = $('#linea'); ol.replaceChildren();
  $('#linea-vacia').hidden = e.eventos.length > 0;
  const pendientes = Object.fromEntries(e.pendientes.map((p) => [p.id, p]));
  const ultimoMsgDe = {};
  for (const ev of e.eventos) if (ev.tipo === 'mensaje' && ev.pendienteId) ultimoMsgDe[ev.pendienteId] ??= ev.id;
  const eventos = e.eventos.slice();
  const textos = new Set(e.eventos.filter((x) => x.tipo !== 'mensaje').map((x) => x.texto));
  for (const ev of eventos) {
    // Un aviso de seguimiento que ya está en la reunión no se repite como mensaje.
    if (ev.tipo === 'mensaje' && textos.has(ev.texto)) continue;
    const q = QUIEN[ev.quien] || QUIEN.belo;
    const pe = ev.pendienteId ? pendientes[ev.pendienteId] : null;
    const li = el('li', { class: 'paso' + (ev.tipo === 'mensaje' ? ' mensaje' : ''), style: '--color:' + q.color });
    const cuerpo = el('div', {},
      el('div', { class: 'quien' }, el('strong', {}, q.nombre), el('time', { datetime: ev.cuando }, hora(ev.cuando)),
        ev.decision ? el('span', { class: 'insignia ' + ev.decision }, DECISION[ev.decision]) : null,
        ev.tipo === 'mensaje' && /^Solo te aviso/.test(ev.texto) ? el('span', { class: 'insignia ensayo' }, 'Solo aviso') : null),
      el('p', {}, ev.texto));
    if (pe && ev.tipo === 'mensaje' && ultimoMsgDe[pe.id] === ev.id) {
      if (pe.estado === 'esperando') {
        cuerpo.append(el('div', { class: 'botones' },
          el('button', { class: 'boton ok chico', type: 'button', onclick: () => decidir(pe.id, 'si') }, icono('check'), 'Aprobar'),
          el('button', { class: 'boton no chico', type: 'button', onclick: () => decidir(pe.id, 'no') }, icono('x'), 'Rechazar')));
      }
      cuerpo.append(progreso(pe));
      if (pe.reclamo) cuerpo.append(el('details', {}, el('summary', {}, 'Reclamo listo para soporte de Belo'), el('p', {}, pe.reclamo)));
    }
    li.append(el('div', { class: 'avatar' }, icono(ev.quien in QUIEN ? ev.quien : 'belo')), cuerpo);
    ol.append(li);
  }
}

function pintarQuienes() {
  document.querySelectorAll('#tarjetas .tarjeta').forEach((t) => t.classList.toggle('activo', t.dataset.agente === escribiendo));
}

let pasoActual = 1;
function marcarPaso(n) {
  pasoActual = Math.max(pasoActual, n);
  document.querySelectorAll('#pasos-guia li').forEach((li) => {
    const k = Number(li.dataset.paso);
    li.classList.toggle('activo', k === pasoActual); li.classList.toggle('hecho', k < pasoActual);
  });
}

function textoConfig(id, c) {
  if (id === 'justo') return `Te pregunta desde $${c.umbral}. Contactos nuevos: ${c.contactosNuevosPreguntan ? 'siempre pregunta' : 'no pregunta'}.`;
  if (!c.encendido) return 'Apagado.';
  const m = c.modo === 'ensayo' ? 'solo te avisa' : 'lo hace si apruebas';
  if (id === 'clara') return `Prendida, ${m}. Aparta ${c.pctImpuestos} % de cada pago para impuestos.`;
  if (id === 'max') return `Prendido, ${m}. Ahorra ${c.pctAhorro} % de cada pago. Riesgo ${c.perfil} (${{ tranquilo: '0 %', normal: 'máx. 20 %', atrevido: 'máx. 40 %' }[c.perfil]} en monedas que se devalúan).`;
  if (id === 'memo') { const t = c.pagosFijos.reduce((a, p) => a + Number(p.montoUSD), 0); return `Prendido, ${m}. ${c.pagosFijos.length} pagos fijos ($${t} al mes).`; }
  return '';
}

function pintarAnalisis(e) {
  const c = $('#analisis'); if (!c) return; c.replaceChildren();
  if (!e.eventos.length) { c.append(el('p', { class: 'vacio' }, 'Aún no hay simulación. Ve al paso 2.')); return; }
  for (const id of ['clara', 'memo', 'max', 'justo']) {
    const a = AGENTES[id], cfg = e.config[id];
    const suyos = e.eventos.filter((ev) => ev.quien === id && ev.tipo !== 'seguimiento');
    const hizo = !cfg.encendido && id !== 'justo' ? ['No hizo nada en esta simulación porque está apagado.']
      : suyos.length ? suyos.map((ev) => (ev.decision ? DECISION[ev.decision] + ': ' : '') + ev.texto) : ['No tuvo nada que hacer en este pago.'];
    c.append(el('article', { class: 'an-card', style: '--color:' + a.color },
      el('div', { class: 'cab' }, el('div', { class: 'avatar' }, icono(id)), el('div', {}, el('h3', {}, a.nombre), el('div', { class: 'rol' }, a.rol))),
      el('div', { class: 'et' }, 'Cómo lo configuraste'), el('p', {}, textoConfig(id, cfg)),
      el('div', { class: 'et' }, 'Qué hizo'), el('ul', {}, hizo.map((t) => el('li', {}, t)))));
  }
  const pe = e.pendientes[e.pendientes.length - 1];
  const fin = !pe ? 'No hubo nada que aprobar.' : { esperando: 'Todavía no respondes: el equipo espera tu sí o tu no.', llego: 'Aprobaste. Belo te pidió confirmar en su app y la operación llegó.', rechazada: 'Rechazaste. No se movió nada.', en_app: 'Aprobaste. Falta tu aprobación en la app de Belo.', en_camino: 'Aprobaste. Va en camino.' }[pe.estado] || 'Terminó.';
  c.append(el('div', { class: 'an-fin' }, el('strong', {}, 'Tu decisión: '), fin));
}

// ---------- el celular: los mensajes salen uno por uno ----------
let mostrados = new Set(), encolados = new Set(), cola = [], reproduciendo = false, primera = true, escribiendo = null, simulando = false;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function paraCelular(e) {
  const vistos = new Set(e.eventos.filter((x) => x.tipo !== 'mensaje').map((x) => x.texto));
  return e.eventos.filter((ev) => {
    if (ev.tipo === 'mensaje') return ev.pendienteId ? !vistos.has(ev.texto) : true;
    return true;
  });
}

async function reproducir() {
  if (reproduciendo) return;
  reproduciendo = true;
  while (cola.length) {
    const ev = cola.shift();
    const q = ev.quien;
    if (q !== 'tu') {
      escribiendo = q in QUIEN ? q : 'belo';
      const nombre = (QUIEN[escribiendo] || QUIEN.belo).nombre.split(' ·')[0];
      $('#trabajando').textContent = 'Trabajando: ' + nombre;
      pintarChat(estado); pintarQuienes();
      await espera(q === 'belots' ? 1700 : 1300);
    }
    mostrados.add(ev.id); escribiendo = null;
    pintarChat(estado); pintarQuienes();
    await espera(450);
  }
  reproduciendo = false;
  revisarFin();
}

function revisarFin() {
  if (!simulando || reproduciendo) return;
  const pe = estado.pendientes[estado.pendientes.length - 1];
  if (pe && pe.estado === 'esperando') { $('#trabajando').textContent = 'Esperando tu aprobación en el celular'; return; }
  if (!pe || ['llego', 'rechazada', 'fallo', 'vencida', 'bloqueada'].includes(pe.estado)) {
    $('#trabajando').textContent = 'Listo';
    setTimeout(() => { simulando = false; $('#banda-sim').hidden = true; $('#btn-escena').disabled = false; }, 2500);
    $('#btn-ver-logica').hidden = false; marcarPaso(3);
  }
}

function pintarChat(e) {
  const b = $('#burbujas');
  const lista = paraCelular(e);
  if (primera) { lista.forEach((ev) => { mostrados.add(ev.id); encolados.add(ev.id); }); primera = false; }
  const nuevos = lista.filter((ev) => !encolados.has(ev.id));
  if (nuevos.length) { nuevos.forEach((ev) => encolados.add(ev.id)); cola.push(...nuevos); setTimeout(reproducir, 0); }
  const pendientes = Object.fromEntries(e.pendientes.map((p) => [p.id, p]));
  b.replaceChildren();
  if (simulando) b.append(el('div', { class: 'sistema' }, 'Simulación: plata ficticia. Así te llegaría a tu WhatsApp.'));
  for (const ev of lista) {
    if (!mostrados.has(ev.id)) continue;
    if (ev.quien === 'tu') {
      const t = ev.texto.startsWith('Escribiste: ') ? ev.texto.slice(13, -1) : ev.texto === 'Dijiste que sí.' ? 'Sí, dale' : ev.texto === 'Dijiste que no.' ? 'No' : ev.texto;
      b.append(el('div', { class: 'wa mia' }, t, el('time', {}, hora(ev.cuando))));
      continue;
    }
    const q = QUIEN[ev.quien] || QUIEN.belo;
    const de = ev.quien === 'justo' && ev.decision ? q.nombre + ' · ' + { aprobar: 'dio el visto bueno', ajustar: 'bajó el monto', vetar: 'lo frenó' }[ev.decision] : q.nombre;
    const pe = ev.pendienteId ? pendientes[ev.pendienteId] : null;
    const w = el('div', { class: 'wa' + (ev.tipo === 'mensaje' && pe ? ' final' : ''), style: '--color:' + q.color }, el('span', { class: 'de' }, de), ev.texto);
    if (pe && ev.tipo === 'mensaje' && pe.estado === 'esperando' && ev.texto.includes('¿Le doy?')) {
      w.append(el('div', { class: 'botones-wa' },
        el('button', { type: 'button', onclick: () => decidir(pe.id, 'si') }, icono('check'), 'Aprobar'),
        el('button', { type: 'button', class: 'no', onclick: () => decidir(pe.id, 'no') }, icono('x'), 'Rechazar')));
    }
    w.append(el('time', {}, hora(ev.cuando)));
    b.append(w);
  }
  if (escribiendo) {
    const q = QUIEN[escribiendo] || QUIEN.belo;
    b.append(el('div', { class: 'escribiendo', style: '--color:' + q.color }, el('b', {}, q.nombre.split(' ·')[0]), ' está escribiendo…'));
  }
  if (!b.children.length) b.append(el('div', { class: 'sistema' }, 'Toca "Simular" para ver cómo te escribe tu equipo.'));
  b.scrollTop = b.scrollHeight;
  revisarFin();
}

function pintarRendimientos(e) {
  const c = $('#tabla-rinde'); c.replaceChildren();
  if (!e.rendimientos.length) return;
  const pct = (n) => String(n).replace('.', ',') + ' %';
  const tb = el('tbody');
  e.rendimientos.forEach((r, i) => tb.append(el('tr', { class: i === 0 ? 'mejor' : '' },
    el('td', {}, NOMBRE_MONEDA[r.moneda] || r.nombre), el('td', {}, pct(r.rinde)), el('td', {}, r.devaluacion ? '−' + pct(r.devaluacion) : '—'),
    el('td', { class: r.neto < 0 ? 'neg' : '' }, pct(r.neto)))));
  c.append(el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Moneda'), el('th', {}, 'Rinde en Belo'), el('th', {}, 'Se devalúa (estimado)'), el('th', {}, 'Te queda'))), tb));
}

// ---------- acciones ----------
async function accion(ruta, ok) {
  try { await api(ruta, {}); if (ok) avisar(ok); } catch (e) { avisar(e.message); }
  cargar();
}
async function decidir(id, respuesta) {
  try { const r = await api('/api/decidir/' + id, { respuesta }); if (r.mensaje) avisar(r.mensaje); } catch (e) { avisar(e.message); }
  cargar();
}

$('#btn-escena').addEventListener('click', async (ev) => {
  ev.currentTarget.disabled = true;
  marcarPaso(2); simulando = true; cola = []; mostrados = new Set(); encolados = new Set(); escribiendo = null;
  $('#banda-sim').hidden = false; $('#btn-ver-logica').hidden = true;
  $('#trabajando').textContent = 'Arrancando…';
  $('.col-der').scrollIntoView({ behavior: 'smooth', block: 'start' });
  await accion('/api/escena');
});
async function reiniciarTodo() {
  simulando = false; cola = []; mostrados = new Set(); encolados = new Set(); escribiendo = null;
  pasoActual = 1; marcarPaso(1);
  $('#banda-sim').hidden = true; $('#btn-ver-logica').hidden = true;
  await accion('/api/simulado/reiniciar', 'Listo: todo volvió al inicio.');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
$('#btn-reiniciar').addEventListener('click', reiniciarTodo);
$('#btn-reiniciar-2').addEventListener('click', reiniciarTodo);
$('#form-chat').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const i = $('#txt-chat'); const texto = i.value.trim(); if (!texto) return;
  i.value = '';
  try { await api('/api/whatsapp/probar', { texto }); } catch (e) { avisar(e.message); }
  cargar();
});

document.querySelectorAll('.barra .segmentado button').forEach((b) => b.addEventListener('click', async () => {
  if (b.dataset.modo === 'simulado') return cambiarModo('simulado');
marcarPaso(1);
  if (!estado?.realDisponible) return avisar('Tu cuenta real no está conectada todavía.');
  if (!estado?.realConClave) return avisar('El acceso a tu cuenta real está cerrado en este servidor.');
  if (clave()) return cambiarModo('real');
  $('#err-clave').hidden = true; $('#txt-clave').value = '';
  $('#dlg-clave').showModal();
}));
$('#btn-cancelar-clave').addEventListener('click', () => $('#dlg-clave').close());
$('#form-clave').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const c = $('#txt-clave').value;
  const r = await fetch('/api/clave', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clave: c }) }).then((x) => x.json()).catch(() => ({}));
  if (!r.ok) { $('#err-clave').hidden = false; return; }
  localStorage.setItem('belots-clave', c);
  $('#dlg-clave').close();
  cambiarModo('real');
});

cambiarModo('simulado');
marcarPaso(1);
