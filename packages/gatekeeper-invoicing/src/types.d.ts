/** A party to a commercial document. */
export interface InvoiceParty {
  name: string;
  address: string;
  /** Company registration number (SIRET in France). */
  taxId?: string;
  /** Intra-community VAT number. */
  vatNumber?: string;
  deliveryAddress?: string;
  email?: string;
}

/** One line of a commercial document. Amounts are euro cents. */
export interface InvoiceLine {
  description: string;
  quantity: number;
  unitPriceExclVatCents: number;
  /** VAT rate in tenths of a percent: `200` is 20 %, `55` is 5.5 %, `0` is exempt. */
  vat: number;
  unit?: string;
  /** Line discount in basis points (`1000` is 10 %). */
  discountBp?: number;
}

/** A quote, invoice, deposit invoice or credit note. Dates are ISO `YYYY-MM-DD`. */
export interface InvoiceDocument {
  number: string;
  type: "quote" | "invoice" | "deposit" | "credit_note";
  date: string;
  issuer: InvoiceParty;
  customer: InvoiceParty;
  lines: InvoiceLine[];
  serviceDate?: string;
  dueDate?: string;
  paymentTerms?: string;
  latePenalties?: string;
  earlyDiscount?: string;
  /** VAT exemption (franchise en base): every line is taxed at 0 and the legal notice is printed. */
  vatExempt?: boolean;
  notes?: string;
  /** Language of the printed document. */
  locale?: "en" | "fr";
}

/** Totals in euro cents, with the VAT broken down by rate. */
export interface InvoiceTotals {
  totalExclVatCents: number;
  totalVatCents: number;
  totalInclVatCents: number;
  byRate: { rate: number; baseExclVatCents: number; vatCents: number }[];
}

/**
 * Commercial documents and EN 16931 e-invoicing. Everything is computed locally from the data
 * passed in: nothing is sent anywhere.
 */
export interface InvoicingSession {
  /** Computes the totals of a document with the legal rounding rules. */
  totals(document: InvoiceDocument): Promise<InvoiceTotals>;
  /** Renders the document as a PDF. */
  renderPdf(document: InvoiceDocument): Promise<Uint8Array>;
  /**
   * Renders an invoice, deposit invoice or credit note as Factur-X: a PDF/A-3b with its EN 16931
   * CII XML embedded. Quotes are refused.
   */
  facturX(document: InvoiceDocument): Promise<Uint8Array>;
  /** The EN 16931 CII XML of an invoice, deposit invoice or credit note. */
  ciiXml(document: InvoiceDocument): Promise<string>;
  /** The Factur-X XML embedded in a PDF, or `null` when it holds none. */
  extractXml(pdf: Uint8Array): Promise<string | null>;
  /** PDF/A-3b conformance problems of a PDF; an empty list means conformant. */
  verifyPdfA(pdf: Uint8Array): Promise<string[]>;
}
