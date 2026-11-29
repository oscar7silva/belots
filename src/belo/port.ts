// Interfaz única hacia Belo. La implementan BeloReal (MCP real) y BeloSimulado.
// Las formas de respuesta siguen el `outputSchema` de cada herramienta del MCP de Belo.

export type Dec = string; // monto decimal como texto

export interface Saldo {
  currencyCode: string; name: string; type: string; decimals: number; available: Dec;
  earned: { total: Dec; today: Dec; month: Dec };
  yield?: { rate: string; extraYield?: string; totalYield?: string };
}
export interface DireccionDeposito { currencyCode: string; network: string; value: string }

export interface Debito { currency: string; amount: Dec }
export interface Recibo {
  counterparty: { name: string | null; bank: string | null; belotag: string | null; account: string | null; accountType: string | null } | null;
  debits: Debito[]; netAmount: Dec | null; netCurrency: string | null; fee: Dec | null; feeCurrency: string | null;
  taxes: Dec | null; taxCurrency: string | null;
  conversion: { pairCode: string | null; type: string | null; price: string; baseAmount: Dec | null; quoteAmount: Dec | null } | null;
  network: string | null; transactionHash: string | null; explorerUrl: string | null; bankReference: string | null;
}
export type EstadoTx = 'quoted' | 'awaiting_approval' | 'pending' | 'success' | 'failed' | string;
export interface Transaccion {
  id: string; type: string; status: EstadoTx; amount: Dec | null; currency: string | null;
  metadata: Record<string, unknown> | null; receipt?: Recibo | null;
  approval?: { status: string; expiresAt: string | null } | null;
  createdAt: string; updatedAt: string;
}
export interface Paginacion { total: number; limit: number; currentPage: number; nextPage: number | null; prevPage: number | null }

export interface DireccionContacto {
  addressType: string; address: string; network: string | null; country: string | null;
  fields: { key: string; label: string | null; value: string; displayValue: string | null }[];
}
export interface Contacto {
  id: string; name: string | null; nickname: string | null; belotag: string | null; isFavorite: boolean;
  tier: string; lastTransferAt: string | null;
  accounts: { currency: string | null; ownerName: string | null; addresses: DireccionContacto[] }[];
}
export interface Alcancia {
  id: string; currencyCode: string;
  details: { name: string; icon: string | null; cover: string | null; description: string | null; goalAmount: Dec | null };
  balance: Dec; isYieldActive: boolean; rate: string;
}
export interface AlcanciaDetalle extends Alcancia {
  earned: { total: Dec; today: Dec; yesterday: Dec; week: Dec; month: Dec; year: Dec };
}
export interface TasaCambio { base: string; quote: string; rate: string }
export interface Red { addressType: string; minAmount: Dec; maxAmount: Dec; fee: Dec; available: boolean }

export interface PreviewTransfer {
  id: string; status: string; address: string; addressType: string; currency: string;
  amount: Dec | null; fee: Dec | null; exchangeRate?: TasaCambio | null; expiresAt: string | null; debits?: Debito[];
}
export interface PreviewPix {
  id: string; status: string; address: string; currency: string; brlAmount: Dec; recipientName: string | null;
  amount: Dec | null; fee: Dec | null; exchangeRate?: TasaCambio | null; expiresAt: string | null; debits?: Debito[];
}
export interface PreviewSwap {
  id: string; status: string; pairCode: string; type: string; price: string | null;
  baseAmount: Dec | null; quoteAmount: Dec | null; expiresAt: string | null;
}
export interface Confirmacion { id: string; status: string; approvalExpiresAt?: string | null }

export interface BeloPort {
  readonly modo: 'simulado' | 'real';
  // Consultar
  getBalances(): Promise<{ data: Saldo[] }>;
  getDepositAddresses(a?: { currency?: string }): Promise<{ data: DireccionDeposito[] }>;
  listTransactions(a?: { page?: number; limit?: number; type?: string; from?: string; to?: string; currency?: string }): Promise<{ data: Transaccion[]; pagination: Paginacion }>;
  getTransaction(a: { transactionId: string }): Promise<Transaccion>;
  listContacts(a?: { addressType?: string; search?: string }): Promise<{ data: Contacto[] }>;
  getContact(a: { contactId: string }): Promise<Contacto>;
  listVaults(a?: { currencyCode?: string }): Promise<{ data: Alcancia[] }>;
  getVault(a: { vaultId: string }): Promise<AlcanciaDetalle>;
  findPixRecipient(a: { address: string }): Promise<{ data: { name: string | null; address: string; addressType: string }[] }>;
  getPixPayoutPrice(a?: { brlAmount?: string }): Promise<{ price: string; pairCode: string }>;
  getTransferNetworks(a: { currency: string }): Promise<{ currency: string; networks: Red[] }>;
  // Cotizar (no mueve plata)
  previewTransfer(a: { address: string; addressType: string; quoteAmount: string; currency: string; quoteCurrency?: string }): Promise<PreviewTransfer>;
  previewPixPayout(a: { address: string; amount: string }): Promise<PreviewPix>;
  previewSwap(a: { pairCode: string; quoteAmount: string; quoteCurrency: string; type: 'BUY' | 'SELL' }): Promise<PreviewSwap>;
  // Confirmar (mueve plata, siempre con la aprobación final en la app de Belo)
  confirmTransfer(a: { transactionId: string; waitForApproval?: boolean }): Promise<Confirmacion>;
  confirmPixPayout(a: { transactionId: string; waitForApproval?: boolean }): Promise<Confirmacion>;
  confirmSwap(a: { transactionId: string; waitForApproval?: boolean }): Promise<Confirmacion>;
  acceptPixPayoutTerms(a: { acceptedTerms: true; requestId?: string; waitForApproval?: boolean }): Promise<{ acceptedTerms: boolean }>;
}

/** Nombre de cada herramienta del MCP de Belo para cada método del puerto. */
export const HERRAMIENTAS: Record<keyof Omit<BeloPort, 'modo'>, string> = {
  getBalances: 'belo_get_balances',
  getDepositAddresses: 'belo_get_deposit_addresses',
  listTransactions: 'belo_list_transactions',
  getTransaction: 'belo_get_transaction',
  listContacts: 'belo_list_contacts',
  getContact: 'belo_get_contact',
  listVaults: 'belo_list_vaults',
  getVault: 'belo_get_vault',
  findPixRecipient: 'belo_find_pix_recipient',
  getPixPayoutPrice: 'belo_get_pix_payout_price',
  getTransferNetworks: 'belo_get_transfer_networks',
  previewTransfer: 'belo_preview_transfer',
  previewPixPayout: 'belo_preview_pix_payout',
  previewSwap: 'belo_preview_swap',
  confirmTransfer: 'belo_confirm_transfer',
  confirmPixPayout: 'belo_confirm_pix_payout',
  confirmSwap: 'belo_confirm_swap',
  acceptPixPayoutTerms: 'belo_accept_pix_payout_terms',
};

/** Herramientas que mueven plata o cambian permisos. */
export const HERRAMIENTAS_QUE_MUEVEN = new Set([
  'belo_confirm_transfer', 'belo_confirm_swap', 'belo_confirm_pix_payout', 'belo_accept_pix_payout_terms',
]);

export class ErrorBelo extends Error {
  constructor(public codigo: string, public paraHumano: string, public seMovioPlata = false) {
    super(paraHumano);
  }
}
