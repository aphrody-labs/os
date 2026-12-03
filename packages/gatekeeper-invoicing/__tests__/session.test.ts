import { env, RpcTarget } from "cloudflare:workers";
import { expect, it } from "vitest";
import { InvoicingSessionImpl } from "../src/worker.js";

/** The session never queues anything; the gatekeeper contract still hands it a queue stub. */
class Queue extends RpcTarget {}

const invoice = {
  number: "F-2026-0001",
  type: "invoice" as const,
  date: "2026-12-03",
  issuer: { name: "Aphrody", address: "1 rue de Paris, 75001 Paris", taxId: "73282932000074", vatNumber: "FR44732829320" },
  customer: { name: "Client", address: "2 avenue de Lyon, 69001 Lyon" },
  lines: [
    { description: "Conseil", quantity: 2, unitPriceExclVatCents: 50_000, vat: 200 },
    { description: "Livre", quantity: 1, unitPriceExclVatCents: 2_000, vat: 55 },
  ],
  locale: "fr" as const,
};

it("computes totals, renders Factur-X and reads its XML back", async () => {
  const gatekeeper = env.INVOICING_GATEKEEPER.getByName("session");
  using session = await gatekeeper.startSession(new Queue() as never);

  const totals = await session.totals(invoice);
  expect(totals.totalExclVatCents).toBe(102_000);
  expect(totals.totalVatCents).toBe(20_110);
  expect(totals.totalInclVatCents).toBe(122_110);

  const pdf = await session.facturX(invoice);
  expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
  expect(await session.verifyPdfA(pdf)).toEqual([]);
  const xml = await session.extractXml(pdf);
  expect(xml).toContain("F-2026-0001");
  expect(await session.ciiXml(invoice)).toContain("urn:cen.eu:en16931:2017");
});

it("refuses Factur-X for a quote", async () => {
  const session = new InvoicingSessionImpl();
  await expect(session.facturX({ ...invoice, type: "quote" })).rejects.toThrow("quotes cannot be converted");
});
