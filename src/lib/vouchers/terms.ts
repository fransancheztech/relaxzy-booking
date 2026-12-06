import { VOUCHER_RULES } from "@/lib/businessRules/config";
import { businessIsoDate } from "@/utils/businessTime";

// The voucher guide's terms (GUÍA DE BONOS Y TARJETAS REGALO), shared by the business rules
// (src/lib/businessRules/rules/voucherUse.ts) and the forms. Free of server-only imports.

/** Sold from 01/11/2026: the 7-day, use-whole and non-combinable rules apply to it. */
export const isNewSystemVoucher = (soldAt: Date | string | null | undefined) =>
  (businessIsoDate(soldAt) ?? "") >= VOUCHER_RULES.newSystemSince;

/** Treatments no voucher can be sold for or used on (Deep Tissue). */
export const isExcludedService = (name: string | null | undefined) =>
  !!name && (VOUCHER_RULES.excludedServices as readonly string[]).includes(name);

/**
 * The discount a voucher's note records, e.g. "Promo -7,50 € · canjeable desde 15/11/2026" or
 * "5 € descontados por pago en efectivo". Null when the note names none.
 */
export function noteDiscount(notes: string | null | undefined): number | null {
  if (!notes) return null;
  const num = "(\\d+(?:[.,]\\d{1,2})?)";
  const patterns = [
    new RegExp(`-\\s*${num}\\s*€`),
    new RegExp(`${num}\\s*€\\s*(?:de\\s+)?(?:descuento|descontad|dto)`, "i"),
    new RegExp(`(?:descuento|dto\\.?)\\s*(?:de\\s+)?${num}\\s*€`, "i"),
  ];
  for (const re of patterns) {
    const m = notes.match(re);
    if (m) return Number(m[1].replace(",", "."));
  }
  return null;
}

/**
 * What a voucher pays for, by the guide: the booking's price is the list price of the voucher's
 * sale day minus the note's discount, and must be at least the balance. So it covers massages whose
 * list price that day is at least balance + discount (and, when recorded, not shorter than the one
 * it was bought for).
 */
export function voucherCoversFrom(balance: number, notes: string | null | undefined): number {
  return balance + (noteDiscount(notes) ?? 0);
}

/**
 * Using a voucher on a massage whose list price on the voucher's sale day was `tariff`: the price the
 * booking should have, and what is left to pay (positive) or left on the voucher (negative).
 */
export function voucherUseOutcome(balance: number, notes: string | null | undefined, tariff: number) {
  const discount = noteDiscount(notes);
  const bookingPrice = tariff - (discount ?? 0);
  return { discount, bookingPrice, difference: Math.round((bookingPrice - balance) * 100) / 100 };
}
