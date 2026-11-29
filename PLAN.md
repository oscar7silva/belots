# Belots — tu equipo de agentes para la plata entre países

**Hackathon 30X · reto Banca agéntica (Belo)** · Entrega: domingo 29 nov 2026, 12:00 (Colombia)

> Belots = Belo + bots. Cuatro agentes que trabajan para un freelancer que cobra en dólares y vive entre países. Por dentro son cuatro; por fuera es **un solo chat**. Ninguno puede proponer y aprobar a la vez, y la última palabra siempre es tuya, en la app de Belo.

---

## El equipo

### Clara — la Contadora
- **Objetivo:** que nunca te falte para impuestos y que sepas en qué se fue tu plata.
- **Carácter:** ordenada, prudente, habla claro ("cuentas claras").
- **Hace:** detecta cada pago que te entra, aparta el % de impuestos en dólares (USDT) y cada mes te dice en simple cuánto ganaste, cuánto pagaste en comisiones y cuánto tienes apartado.
- **Usa de Belo:** movimientos, detalle de cada movimiento, saldos.
- **Nunca:** toca la plata apartada para impuestos.

### Max — el Inversionista
- **Objetivo:** que tu ahorro rinda lo máximo posible sin pasarse de tus límites.
- **Carácter:** ambicioso y optimista; por eso es el que más vigila Justo.
- **Hace:** compara cuánto rinde cada moneda en Belo (USDT 10 %, pesos colombianos 14 %, reales 17 %…) contra cuánto se devalúa, y te propone dónde dejar el ahorro.
- **Usa de Belo:** saldos con rendimiento, alcancías (solo ver), precios, cotizar y hacer conversiones.
- **Nunca:** invierte la plata de impuestos ni la de pagos fijos.

### Memo — el Pagador
- **Objetivo:** que no se te olvide ningún pago y que cada envío llegue.
- **Carácter:** puntual y desconfiado; no da nada por hecho hasta verlo llegar.
- **Hace:** se acuerda de lo fijo (lo de tu familia, el arriendo, lo que te debe un cliente), revisa que alcance, convierte si hace falta, prepara el envío y lo sigue hasta que llega. Si se traba o sale doble, te arma el reclamo para soporte.
- **Usa de Belo:** contactos, redes de envío, cotizar y enviar (belotag, cripto, CVU Argentina, Pix Brasil), seguimiento de cada envío.
- **Nunca:** paga a alguien que no está en tus contactos sin preguntarte.

### Justo — el Revisor Fiscal
- **Objetivo:** que ninguna IA mueva tu plata por fuera de tus reglas.
- **Carácter:** serio, imparcial, no se deja convencer. **No mueve plata nunca.**
- **Hace:** revisa todo lo que proponen los otros tres antes de que te llegue: ¿se pasa del límite?, ¿toca la plata de impuestos?, ¿es un contacto nuevo?, ¿está duplicado?, ¿hay apuro sospechoso? Tiene **veto**.
- **Clave:** sus reglas viven en código, no en la IA. Es el "segundo par de ojos" que exigen los bancos, aplicado a la IA.

---

## Tú decides quién trabaja y cómo

Cada agente tiene su tarjeta con **un interruptor** (prendido / apagado) y **máximo 3 preguntas simples**. Nada de formularios largos. Justo es el único que no se apaga: es el que te cuida.

| Agente | Al prenderlo te pregunta |
|---|---|
| **Clara** | ¿Qué % de cada pago aparto para impuestos? (30 %) · ¿Cada cuánto te mando el resumen? (mensual) |
| **Max** | ¿Qué % de cada pago va a ahorro? (20 %) · ¿Qué tan arriesgado? (Tranquilo / Normal / Atrevido) |
| **Memo** | ¿Qué pagos fijos tienes? (a quién, cuánto, qué día) · ¿Me avisas un día antes? (sí) |
| **Justo** | ¿Desde qué monto siempre te pregunto? ($50) · ¿Contactos nuevos siempre preguntan? (sí) |

**Cada agente arranca en "Ensayo":** dice qué haría, sin tocar nada. Cuando tú quieras, lo pasas a **"Prepara y me pregunta"**. Nunca hay un modo "hazlo solo": el sí final siempre es tuyo, en Belo.

Se configura de dos formas: en el panel web (tarjetas) o por WhatsApp ("prende a Max", "Clara, aparta 25 %").

## Cómo trabajan (el ciclo)

1. **Algo pasa:** te entra un pago, se acerca un pago fijo, cambia un rendimiento.
2. **Proponen:** Clara, Max o Memo arman una propuesta (con cotización real de Belo).
3. **Justo revisa:** la aprueba, la ajusta o la frena, y explica por qué.
4. **Te llega un solo mensaje** por WhatsApp, en simple: qué se quiere hacer, por qué, qué frenó Justo.
5. **Dices sí** → se confirma en Belo → **apruebas con la notificación de la app de Belo** (doble candado).
6. **Memo lo sigue** hasta que llega y te avisa.

**Confianza que se gana:** cada agente arranca en **modo ensayo** (dice qué haría, sin tocar nada). Tú decides cuándo lo dejas preparar operaciones reales.

**La escena de la demo (los agentes chocan):**
Te entran $500 de un cliente. Clara aparta $150 para impuestos. Max quiere pasar $200 a reales porque rinden 17 %. Justo lo frena: $50 de esos $200 son de impuestos, y tu regla dice máximo 20 % en monedas que se devalúan. A ti te llega: *"Max quería mover $200 a reales. Lo frené porque tocaba plata de impuestos y se pasaba de tu límite. Te propongo $100. ¿Le doy?"*

---

## Arquitectura

```
Belo (MCP real, OAuth)  ◄──►  Conector Belo (src/belo)
                                   │
        Clara · Max · Memo  (src/agentes, Claude)  ── proponen
                                   │
                 Justo  (src/reglas, código puro)  ── aprueba / ajusta / veta
                                   │
         WhatsApp HubOne (src/whatsapp)  ◄──►  tú dices sí / no
                                   │
     Confirmar en Belo → aprobación en la app de Belo → seguimiento
                                   │
        Panel web (web/): la "reunión" del equipo + historial
```

- **Stack:** TypeScript / Node 20 en el VPS.
- **Modo demo** (para el jurado): Belo no tiene plata de prueba para cuentas personales (el servidor dice que mueve plata real), así que hacemos un **Belo simulado** con las mismas 13 herramientas y las mismas respuestas, con $1.000 USDT ficticios. Un interruptor cambia entre simulado y real.
- **Modo real** (para el video): cuenta de Belo de Leonardo con ~$10 USDT.

---

## Plan de trabajo (16 h hasta el cierre)

| Hora (Col) | Qué |
|---|---|
| Sáb 19:30–21:00 | Conector Belo en TypeScript + reglas de Justo (código y pruebas) |
| 21:00–23:00 | Clara, Max y Memo + el ciclo propuesta → revisión → mensaje |
| 23:00–00:30 | WhatsApp (al número del dueño de la cuenta) |
| 00:30–02:30 | Panel web con modo demo en `belots.hubonesolution.cloud` |
| Dom 07:00–08:30 | Operación real (fondear ~$10 USDT) + grabar pitch 1–2 min |
| 08:30–10:00 | Repo público en GitHub + README + diagrama |
| 10:00 | **Entregar** en hackradar (2 h de margen) |

## Pendiente de Leonardo
- Fondear Belo con ~$10 USDT para la operación real.
- Crear el repo público en GitHub (o darme acceso con `gh`).
- Re-aprobar la conexión con Belo cuando cambiemos el nombre a "Belots".

## Variables (reglas por defecto, editables)
- Impuestos: 30 % de cada ingreso, apartado en USDT.
- Ahorro: 20 % de cada ingreso.
- Máximo 20 % del ahorro en monedas que se devalúan.
- Nada mayor a $50 sin tu sí explícito.
- Contacto nuevo → siempre pregunta.
- Mismo monto al mismo contacto en menos de 24 h → alerta de duplicado.
