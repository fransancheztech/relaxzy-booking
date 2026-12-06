import { NOTES, VOUCHER_RULES } from "../config";
import type { Finding, Rule } from "../types";
import { formatBusinessDate } from "@/utils/businessTime";
import { voucherFirstUsableDay } from "@/lib/vouchers/firstUsableDay";
import { isExcludedService, isNewSystemVoucher } from "@/lib/vouchers/terms";

// What the voucher guide asks of a voucher being sold (GUÍA DE BONOS Y TARJETAS REGALO, sections 1,
// 3 and 4). All of them warn. The notes, when there is one, go to the voucher's own notes.

type Out = Omit<Finding, "level" | "code">;

/** The key the voucher's own notes are returned under (settleFindings). */
export const VOUCHER_NOTE_KEY = "voucher";

/**
 * 3.5 The minimum data: someone's full name (name and surname), and a way to reach them. The guide
 * asks for a phone; a phone or an email anywhere on the voucher is accepted, as the voucher form did
 * before (one contact is enough to find the voucher later).
 */
export const voucherMinimumData: Rule = {
  id: "voucherMinimumData",
  code: "VOUCHER_MINIMUM_DATA",
  evaluate: (ctx) => {
    const sale = ctx.voucherSale;
    if (!sale) return [];
    const missing: Out[] = [];
    const finding = (variant: string): Out => ({
      ruleId: "voucherMinimumData",
      key: `voucherMinimumData:${variant}`,
      bookingKey: VOUCHER_NOTE_KEY,
      variant,
      params: {},
      note: null,
    });
    if (!sale.hasFullName) missing.push(finding("noFullName"));
    if (!sale.hasContact) missing.push(finding("noContact"));
    return missing;
  },
};

/** 3.6 The note says from when it can be used (vouchers sold from 01/11/2026). */
export const voucherSaleNote: Rule = {
  id: "voucherSaleNote",
  code: "VOUCHER_SALE_NOTE",
  evaluate: (ctx) => {
    const sale = ctx.voucherSale;
    if (!sale || !isNewSystemVoucher(sale.soldAt)) return [];
    if ((sale.notes ?? "").toLowerCase().includes(VOUCHER_RULES.saleNoteMarker)) return [];
    return [{
      ruleId: "voucherSaleNote",
      key: "voucherSaleNote",
      bookingKey: VOUCHER_NOTE_KEY,
      variant: null,
      params: { from: formatBusinessDate(voucherFirstUsableDay(sale.soldAt)) },
      note: null,
    }];
  },
};

/** 3.7 No voucher is sold for Deep Tissue. */
export const voucherSaleDeepTissue: Rule = {
  id: "voucherSaleDeepTissue",
  code: "VOUCHER_SALE_DEEP_TISSUE",
  evaluate: (ctx) => {
    const sale = ctx.voucherSale;
    if (!sale || !isExcludedService(sale.serviceName)) return [];
    return [{
      ruleId: "voucherSaleDeepTissue",
      key: "voucherSaleDeepTissue",
      bookingKey: VOUCHER_NOTE_KEY,
      variant: null,
      params: { service: sale.serviceName },
      note: NOTES.voucherSaleDeepTissue(),
    }];
  },
};
