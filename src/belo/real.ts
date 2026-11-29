// Belo real (MCP con OAuth). Por defecto SOLO consulta y cotiza.
// Confirmar exige dos llaves a la vez:
//   1) la variable BELO_REAL_PERMITIR_CONFIRMAR=1 en el servidor, y
//   2) que el humano haya aprobado ESA cotización (autorizar(transactionId)).
// Y aun así Belo pide la aprobación final en su app (doble candado).
import { ClienteMcp } from './mcp.js';
import { BeloPort, ErrorBelo, HERRAMIENTAS } from './port.js';

type Args = Record<string, unknown>;

export class BeloReal implements BeloPort {
  readonly modo = 'real' as const;
  private aprobadas = new Set<string>();
  constructor(
    private mcp = new ClienteMcp(),
    private permitirConfirmar = process.env.BELO_REAL_PERMITIR_CONFIRMAR === '1',
  ) {}

  /** El humano aprobó esta cotización concreta (desde WhatsApp o el panel). */
  autorizar(transactionId: string) { this.aprobadas.add(transactionId); }
  puedeConfirmar() { return this.permitirConfirmar; }

  private leer<T>(m: keyof typeof HERRAMIENTAS, a: Args = {}): Promise<T> {
    return this.mcp.llamar<T>(HERRAMIENTAS[m], limpiar(a));
  }

  private async confirmar<T>(m: 'confirmTransfer' | 'confirmSwap' | 'confirmPixPayout', a: { transactionId: string; waitForApproval?: boolean }): Promise<T> {
    if (!this.permitirConfirmar) {
      throw new ErrorBelo('confirmar_bloqueado',
        'En la cuenta real Belots solo consulta y cotiza por ahora. No se movió plata.');
    }
    if (!this.aprobadas.has(a.transactionId)) {
      throw new ErrorBelo('sin_aprobacion_humana', 'Esta operación no tiene tu sí. No se movió plata.');
    }
    this.aprobadas.delete(a.transactionId);
    return this.mcp.llamar<T>(HERRAMIENTAS[m], limpiar(a));
  }

  getBalances() { return this.leer<any>('getBalances'); }
  getDepositAddresses(a: Args = {}) { return this.leer<any>('getDepositAddresses', a); }
  listTransactions(a: Args = {}) { return this.leer<any>('listTransactions', a); }
  getTransaction(a: { transactionId: string }) { return this.leer<any>('getTransaction', a); }
  listContacts(a: Args = {}) { return this.leer<any>('listContacts', a); }
  getContact(a: { contactId: string }) { return this.leer<any>('getContact', a); }
  listVaults(a: Args = {}) { return this.leer<any>('listVaults', a); }
  getVault(a: { vaultId: string }) { return this.leer<any>('getVault', a); }
  findPixRecipient(a: { address: string }) { return this.leer<any>('findPixRecipient', a); }
  getPixPayoutPrice(a: Args = {}) { return this.leer<any>('getPixPayoutPrice', a); }
  getTransferNetworks(a: { currency: string }) { return this.leer<any>('getTransferNetworks', a); }
  previewTransfer(a: any) { return this.leer<any>('previewTransfer', a); }
  previewPixPayout(a: any) { return this.leer<any>('previewPixPayout', a); }
  previewSwap(a: any) { return this.leer<any>('previewSwap', a); }
  confirmTransfer(a: any) { return this.confirmar<any>('confirmTransfer', a); }
  confirmPixPayout(a: any) { return this.confirmar<any>('confirmPixPayout', a); }
  confirmSwap(a: any) { return this.confirmar<any>('confirmSwap', a); }
  async acceptPixPayoutTerms(): Promise<{ acceptedTerms: boolean }> {
    // Aceptar términos es una decisión legal de la persona: Belots nunca lo hace.
    throw new ErrorBelo('no_permitido', 'Aceptar los términos de Pix lo haces tú directamente en Belo. No se movió plata.');
  }
}

function limpiar(a: Args): Args {
  return Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && v !== ''));
}
