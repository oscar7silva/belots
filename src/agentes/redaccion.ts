// Redacción de los mensajes al humano.
// Siempre hay una plantilla bien escrita. Si existe ANTHROPIC_API_KEY, Claude puede
// reescribirla con un tono más natural, pero NUNCA decide nada: si la versión de Claude
// cambia, quita o agrega un número, se descarta y se usa la plantilla.
import Anthropic from '@anthropic-ai/sdk';

const MODELO = 'claude-sonnet-5-5';
let cliente: Anthropic | null = null;
const conIA = () => Boolean(process.env.ANTHROPIC_API_KEY) && process.env.BELOTS_SIN_IA !== '1';

export function usaIA() { return conIA(); }

const SISTEMA = `Eres la voz de Belots, un equipo de cuatro asistentes (Clara la contadora, Max el inversionista, Memo el pagador y Justo el revisor) que le escribe por WhatsApp a una persona freelancer en Latinoamérica.
Reescribe el mensaje que te paso para que suene cálido, claro y corto, en español latino neutro, tuteando.
Reglas estrictas:
- Conserva EXACTAMENTE todos los números, montos, porcentajes y monedas, sin redondear ni cambiar su formato.
- No agregues información, montos, consejos ni promesas que no estén en el mensaje.
- No uses emojis, ni nombres de herramientas, ni palabras técnicas (API, token, código de error, transacción).
- Si el mensaje termina con una pregunta de sí o no, mantenla al final.
- Responde solo con el mensaje reescrito.`;

/** Números que aparecen en un texto ("$1.234,50", "17,3 %", "R$ 562"). */
export function numerosDe(t: string): string[] {
  return (t.match(/\d[\d.,]*/g) ?? []).map((n) => n.replace(/[.,]$/, '')).sort();
}

export async function redactar(plantilla: string): Promise<{ texto: string; conIA: boolean }> {
  if (!conIA()) return { texto: plantilla, conIA: false };
  try {
    cliente ??= new Anthropic();
    const r = await cliente.messages.create({
      model: MODELO,
      max_tokens: 1024,
      output_config: { effort: 'low' },
      system: SISTEMA,
      messages: [{ role: 'user', content: plantilla }],
    } as any, { timeout: 15_000 });
    if (r.stop_reason !== 'end_turn') return { texto: plantilla, conIA: false };
    const texto = r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
    const mismos = JSON.stringify(numerosDe(texto)) === JSON.stringify(numerosDe(plantilla));
    if (!texto || !mismos || texto.length > plantilla.length * 2) return { texto: plantilla, conIA: false };
    return { texto, conIA: true };
  } catch {
    return { texto: plantilla, conIA: false };
  }
}
