# Belots

**Tu equipo de agentes para la plata entre países.** Belo + bots.

Cuatro agentes trabajan para una persona freelancer que cobra en dólares y vive entre países. Por dentro son cuatro; por fuera es **un solo mensaje**. Ninguno puede proponer y aprobar a la vez, y la última palabra siempre es tuya, en la app de Belo.

> Hackathon 30X · reto **Banca agéntica** (Belo).

- **Demo en vivo:** https://belots.hubonesolution.cloud
- **Video pitch (2:21):** https://belots.hubonesolution.cloud/pitch

---

## El problema

Quien cobra en dólares desde Latinoamérica vive haciendo cuentas a mano: cuánto apartar para impuestos, en qué moneda dejar el ahorro, cuándo mandarle a la familia, cómo pagar el arriendo en otro país, y si ese envío de verdad llegó. Una IA podría hacerlo, pero nadie quiere darle a una IA las llaves de su plata.

**Belots separa los poderes:** unos agentes proponen, otro revisa con reglas fijas en código, y tú decides.

## El equipo

| Agente | Qué hace | Lo que nunca hace |
|---|---|---|
| **Clara**, la Contadora | Detecta cada pago que entra, aparta el % de impuestos en dólares y te manda un resumen simple: cuánto ganaste, cuánto pagaste en comisiones, cuánto tienes apartado. | Tocar la plata apartada para impuestos. |
| **Max**, el Inversionista | Compara cuánto rinde cada moneda en Belo (dólares 10 %, reales 17,3 %, pesos colombianos 14,23 %, pesos argentinos 19 %, pesos mexicanos 4,5 %) contra cuánto se devalúa, y propone dónde dejar el ahorro. Es optimista a propósito. | Invertir la plata de impuestos ni la de pagos fijos. |
| **Memo**, el Pagador | Se acuerda de tus pagos fijos (lo de tu familia, el arriendo), revisa que alcance, prepara el envío y lo sigue hasta que llega. Si se traba, te arma el reclamo para soporte. | Pagarle a alguien que no está en tus contactos sin preguntarte. |
| **Vigo**, el Revisor Fiscal | Revisa todo lo que proponen los otros tres antes de que te llegue. Aprueba, ajusta o frena, y explica por qué. | Mover plata. Y no se apaga. |

Cada agente tiene un interruptor, dos modos (**Ensayo**: dice qué haría sin tocar nada; **Prepara y me pregunta**: deja lista la operación y te pide el sí) y máximo tres ajustes simples. **No existe un modo "hazlo solo".**

## El ciclo

1. **Algo pasa:** te entra un pago, se acerca un pago fijo.
2. **Proponen:** Clara, Max o Memo arman una propuesta, con la cotización real de Belo.
3. **Vigo revisa** con tus reglas, en código: aprueba, ajusta o frena.
4. **Te llega un solo mensaje** por WhatsApp, en simple: qué se quiere hacer, por qué, y qué frenó Vigo.
5. **Dices sí** → Belots confirma en Belo → **apruebas con la notificación de la app de Belo** (doble candado).
6. **Memo lo sigue** hasta que llega y te avisa.

### La escena de la demo

Te entran **$500** de un cliente. Clara aparta **$150** para impuestos. Max quiere pasar **$200 a reales** porque rinden 17,3 %. Vigo lo frena: **$50 de esos $200 son de impuestos** (de ese pago, $150 son impuestos y $200 están reservados para tus pagos fijos del mes), y tu regla dice **máximo 20 % de tu ahorro en monedas que se devalúan**. Te llega:

> Max quería pasar $200 a reales (rinden 17,3 %). Lo frené porque $50 de esos $200 son de impuestos y se pasaba de tu límite: máximo 20 % de tu ahorro en monedas que se devalúan ($100). Te propongo $100.
> Detalle de Belo: salen $100 de tus dólares, recibes R$ 565, a 5,65 por dólar, sin comisión.
> ¿Le doy? Responde SÍ o NO.

Dices que sí → Belo te pide aprobarlo en su app → Memo: *"Llegó: el cambio a reales (R$ 565) quedó listo."*

## Las reglas de Vigo

Viven en [`src/reglas/justo.ts`](src/reglas/justo.ts): código puro, sin IA, sin red, con pruebas ([`test/justo.test.ts`](test/justo.test.ts)).

| Regla | Qué hace |
|---|---|
| **Plata de impuestos** | Nunca se usa. Si una propuesta la toca, Vigo la baja a lo que está libre; si no queda nada libre, la frena. Lo mismo con la reserva de pagos fijos (salvo para pagar ese mismo pago fijo). |
| **Monedas que se devalúan** | Tope según tu perfil: Tranquilo 0 %, Normal 20 %, Atrevido 40 % de tu ahorro, contando lo que ya tienes ahí. |
| **Monto alto** | Desde $50 (configurable), siempre te pregunta antes. |
| **Contacto nuevo** | Siempre te pregunta (configurable). |
| **Duplicado** | Mismo monto al mismo contacto en menos de 24 h: lo bloquea. |
| **Saldo insuficiente** | Lo bloquea. |

Resultado: **aprobar**, **ajustar** (con el monto propuesto) o **vetar**, con la razón en español simple. Si Vigo cambió el monto, siempre te pregunta.

## Arquitectura

```mermaid
flowchart TB
    subgraph Belo["Belo"]
      MCP["Servidor MCP de Belo<br/>(OAuth, 18 herramientas)"]
      APP["App de Belo<br/>(tu aprobación final)"]
    end
    subgraph Belots["Belots (Node 20 · TypeScript)"]
      PORT["Conector Belo · src/belo<br/>BeloReal / BeloSimulado"]
      AG["Clara · Max · Memo<br/>src/agentes — proponen"]
      JU["Vigo · src/reglas<br/>código puro — aprueba / ajusta / veta"]
      EQ["El ciclo · src/equipo.ts"]
      RED["Redacción<br/>plantillas (+ Claude opcional)"]
      WA["WhatsApp · src/whatsapp<br/>Evolution API"]
      WEB["Panel web · web/<br/>tarjetas + la reunión"]
    end
    TU(("Tú"))
    MCP <--> PORT
    PORT --> AG --> EQ
    EQ --> JU --> EQ
    EQ --> RED --> WA --> TU
    TU -- "sí / no" --> WA --> EQ
    TU <--> WEB <--> EQ
    EQ -- "confirma solo con tu sí" --> PORT
    MCP -. "notificación" .-> APP
    APP -. "apruebas" .-> TU
```

- **Conector Belo** ([`src/belo`](src/belo)): una sola interfaz, `BeloPort`, con todas las herramientas del MCP de Belo (saldos, movimientos, contactos, alcancías, redes, cotizar y confirmar transferencias, cambios y Pix). Dos implementaciones:
  - `BeloReal`: cliente MCP (Streamable HTTP) con OAuth y renovación automática del token.
  - `BeloSimulado`: mismas herramientas y **la misma forma de respuesta** que el real, con $1.000 USDT ficticios, rendimientos reales, contactos de ejemplo (mamá en Colombia, arriendo en Argentina por CVU, un cliente en EE.UU.) y estados que avanzan `awaiting_approval → pending → success`. Los precios salen de la API pública de Belo.
- **Montos como texto** de punta a punta ([`src/dinero.ts`](src/dinero.ts)): las cuentas se hacen con enteros, nunca con decimales flotantes.
- **La IA nunca decide plata.** Toda decisión de dinero es determinista. Si hay `ANTHROPIC_API_KEY`, Claude (`claude-sonnet-5-5`) solo reescribe el mensaje para que suene más natural; si cambia, quita o agrega un solo número, se descarta y se usa la plantilla.

## Cómo correrlo

Requisitos: Node 20.

```bash
npm install
npm test          # 33 pruebas: reglas de Vigo, montos, la escena completa, bloqueo de confirmaciones
npm run dev       # http://localhost:3000
```

Con Docker:

```bash
cp .env.ejemplo .env     # completa lo que necesites
docker compose up -d --build
```

En el panel toca **Simular la escena** y aprueba desde la tarjeta del mensaje o escribiendo "sí" en el chat de la derecha.

### Conectar tu cuenta real de Belo

```bash
node scripts/belo-oauth.mjs start            # abre la URL, autoriza
node scripts/belo-oauth.mjs finish "<url>"   # guarda el token en .secrets/belo-token.json
```

Pon una `PANEL_CLAVE` en `.env`: el panel pedirá esa clave para mostrar tu cuenta real.

## Modo demo vs. cuenta real

| | Demo (simulado) | Tu cuenta real |
|---|---|---|
| Plata | $1.000 ficticios | La tuya |
| Agentes | Arrancan en "Prepara y me pregunta" para ver el ciclo completo | Arrancan en **Ensayo** |
| Consultar y cotizar | Sí | Sí |
| Confirmar | Sí (simulado) | Bloqueado por defecto. Con `BELO_REAL_PERMITIR_CONFIRMAR=1`, solo la cotización exacta a la que dijiste sí, una vez, y aun así Belo te pide aprobarla en su app |
| Acceso en el panel | Público | Con clave |

Los dos modos corren por separado: quien visita la demo nunca ve tu cuenta real.

## Seguridad

- **Doble candado:** tu sí (WhatsApp o panel) + la aprobación en la app de Belo. Belots nunca aprueba por ti.
- **Separación de poderes:** quien propone (Clara, Max, Memo) no aprueba; quien revisa (Vigo) no mueve plata; quien decide eres tú.
- **Reglas en código, no en la IA:** un mensaje o una respuesta de un modelo no puede saltarse a Vigo.
- **Una aprobación vale para una sola cotización:** si el precio vence, se cotiza de nuevo y se vuelve a preguntar.
- **En la cuenta real siempre se pregunta antes de confirmar**, sea cual sea el monto.
- **Aceptar términos de Pix** nunca lo hace Belots: lo haces tú en Belo.
- **Sin secretos en el repositorio:** el token de Belo, la clave del panel y las llaves de WhatsApp viven en `.secrets/` y `.env`, fuera de git. El token se guarda con permisos `600`.
- **WhatsApp en modo registro por defecto** (`WHATSAPP_DRY_RUN=1`): no envía nada hasta que lo actives. El webhook de entrada exige un token y solo acepta mensajes del dueño de la cuenta.
- **Mensajes sin jerga:** nunca se muestran nombres de herramientas, códigos de error ni detalles internos. Cuando algo falla, el mensaje dice si se movió plata, la causa en simple y qué hacer.

## Estructura

```
src/
  belo/        conector: interfaz, cliente MCP real, simulado, precios
  reglas/      Vigo (código puro)
  agentes/     Clara, Max, Memo, configuración y redacción
  whatsapp/    Evolution API (envío y webhook)
  equipo.ts    el ciclo completo
  servidor.ts  panel + API + webhook
web/           panel (HTML, CSS y JS sin librerías)
test/          pruebas con node:test
docs/          guion del pitch
```

## Equipo

Hecho por Leonardo Silva para el Hackathon 30X, con Claude como compañero de código.
