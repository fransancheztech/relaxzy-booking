import { NOTES, euros } from "../config";
import { businessDay } from "../calc/day";
import type { Finding, Rule, RuleContext, VoucherUse } from "../types";
import { formatBusinessDate } from "@/utils/businessTime";
import { voucherFirstUsableDay } from "@/lib/vouchers/firstUsableDay";
import { isVoucherExpired } from "@/lib/vouchers/expiry";
import { isNewSystemVoucher, isExcludedService, noteDiscount } from "@/lib/vouchers/terms";

// What the voucher guide says about using a voucher on a booking (GUÍA DE BONOS Y TARJETAS REGALO,
// section 7). All of them warn; the receptionist decides and the booking gets a note.

type Out = Omit<Finding, "level" | "code">;

const usesOf = (ctx: RuleContext) => ctx.voucherUses ?? [];

const minutesOf = (u: VoucherUse) => Math.round((u.booking.end.getTime() - u.booking.start.getTime()) / 60_000);

/** 3.1 No voucher can be used on Deep Tissue (all vouchers). */
export const voucherDeepTissue: Rule = {
  id: "voucherDeepTissue",
  code: "VOUCHER_DEEP_TISSUE",
  evaluate: (ctx) =>
    usesOf(ctx)
      .filter((u) => isExcludedService(u.booking.serviceName))
      .map((u): Out => ({
        ruleId: "voucherDeepTissue",
        key: `voucherDeepTissue:${u.voucher.code}`,
        bookingKey: u.bookingKey,
        variant: null,
        params: { code: u.voucher.code, service: u.booking.serviceName },
        note: NOTES.voucherDeepTissue(u.voucher.code),
      })),
};

/**
 * 3.2 Used whole, on one massage of the same or a higher price, and not on a shorter one than it
 * was bought for (vouchers sold from 01/11/2026). Compared with the price typed in the booking,
 * never with a price list.
 */
export const voucherUseWhole: Rule = {
  id: "voucherUseWhole",
  code: "VOUCHER_USE_WHOLE",
  evaluate: (ctx) => {
    const out: Out[] = [];
    for (const u of usesOf(ctx)) {
      if (!isNewSystemVoucher(u.voucher.soldAt)) continue;
      const { balance, durationMinutes, code } = u.voucher;
      const price = u.booking.price;
      const minutes = minutesOf(u);
      const variant =
        price !== null && price < balance
          ? "cheaper"
          : u.amount < balance
            ? "partial"
            : durationMinutes && minutes < durationMinutes
              ? "shorter"
              : null;
      if (!variant) continue;
      out.push({
        ruleId: "voucherUseWhole",
        key: `voucherUseWhole:${code}:${variant}`,
        bookingKey: u.bookingKey,
        variant,
        params: {
          code,
          balance: euros(balance),
          amount: euros(u.amount),
          price: price !== null ? euros(price) : "",
          minutes,
          bought: u.voucher.serviceName && durationMinutes ? `${u.voucher.serviceName} ${durationMinutes} min` : "",
        },
        note: NOTES.voucherNotWhole(code),
      });
    }
    return out;
  },
};

/** 3.3 Not combinable: one voucher per booking (when any of the vouchers was sold from 01/11/2026). */
export const voucherNotCombinable: Rule = {
  id: "voucherNotCombinable",
  code: "VOUCHER_NOT_COMBINABLE",
  evaluate: (ctx) => {
    const out: Out[] = [];
    for (const u of usesOf(ctx)) {
      const others = u.otherVouchers.filter((o) => o.code !== u.voucher.code);
      if (!others.length) continue;
      if (!isNewSystemVoucher(u.voucher.soldAt) && !others.some((o) => isNewSystemVoucher(o.soldAt))) continue;
      out.push({
        ruleId: "voucherNotCombinable",
        key: `voucherNotCombinable:${u.voucher.code}:${others.map((o) => o.code).sort().join(",")}`,
        bookingKey: u.bookingKey,
        variant: null,
        params: { code: u.voucher.code, others: others.map((o) => o.code).join(", ") },
        note: NOTES.voucherSecond(u.voucher.code),
      });
    }
    return out;
  },
};

/**
 * 3.4 The massage's day must be within the voucher's dates: from its first usable day (7 days after
 * the sale, vouchers sold from 01/11/2026) to its expiry day included (all vouchers).
 */
export const voucherDates: Rule = {
  id: "voucherDates",
  code: "VOUCHER_DATES",
  evaluate: (ctx) => {
    const out: Out[] = [];
    for (const u of usesOf(ctx)) {
      const { code, soldAt, expiration } = u.voucher;
      const appointment = formatBusinessDate(u.booking.start);
      const firstDay = voucherFirstUsableDay(soldAt);
      if (isNewSystemVoucher(soldAt) && firstDay && u.booking.start < firstDay) {
        out.push({
          ruleId: "voucherDates",
          key: `voucherDates:${code}:early:${businessDay(u.booking.start)}`,
          bookingKey: u.bookingKey,
          variant: "early",
          params: { code, sold: formatBusinessDate(soldAt), from: formatBusinessDate(firstDay), appointment },
          note: NOTES.voucherEarly(code),
        });
      }
      if (isVoucherExpired(expiration, u.booking.start)) {
        out.push({
          ruleId: "voucherDates",
          key: `voucherDates:${code}:expired:${businessDay(u.booking.start)}`,
          bookingKey: u.bookingKey,
          variant: "expired",
          params: { code, expired: formatBusinessDate(expiration), appointment },
          note: NOTES.voucherExpired(code),
        });
      }
    }
    return out;
  },
};

/**
 * 3.8 Old prices are respected: a voucher sold before a price change pays for the treatment at the
 * price it had on the sale day (minus the discount in its note). Skipped when either price is unknown.
 */
export const voucherOldPrice: Rule = {
  id: "voucherOldPrice",
  code: "VOUCHER_OLD_PRICE",
  evaluate: (ctx) => {
    const out: Out[] = [];
    for (const u of usesOf(ctx)) {
      const sale = u.tariffOnSaleDay;
      const now = u.tariffOnBookingDay;
      const price = u.booking.price;
      if (sale === null || now === null || price === null || sale === now) continue;
      const discount = noteDiscount(u.voucher.notes);
      const expected = discount ? sale - discount : sale;
      const matches = (x: number) => Math.abs(x - price) < 0.005;
      if (matches(sale) || matches(expected)) continue;
      out.push({
        ruleId: "voucherOldPrice",
        key: `voucherOldPrice:${u.voucher.code}:${price}`,
        bookingKey: u.bookingKey,
        variant: discount ? "withDiscount" : null,
        params: {
          code: u.voucher.code,
          sold: formatBusinessDate(u.voucher.soldAt),
          service: u.booking.serviceName,
          minutes: minutesOf(u),
          tariff: euros(sale),
          discount: discount ? euros(discount) : "",
          expected: euros(expected),
          price: euros(price),
        },
        note: NOTES.voucherOldPrice(expected),
      });
    }
    return out;
  },
};

/**
 * A voucher used on a booking that already has another discount: the voucher guide says "la reserva
 * en la que se usa el bono no puede tener ninguna otra promoción ni descuento", and the promotions
 * guidelines exclude redeeming gift cards. Bookings record no promotion (discounts live in the notes),
 * so the sign is the price: lower than its treatment and length cost in Services on the voucher's sale
 * day (vouchers keep their old prices) minus the discount in the voucher's own note, which is allowed.
 * All vouchers. Quiet when it can't judge: the sale day's price is unknown (a voucher older than the
 * price history), or the voucher's note mentions a promotion or discount with no amount it can read
 * ("Promoción parejas", "efectivo, se puede descontar 5€"). Left to the old-prices rule (3.8) when the
 * price list changed between the sale and the booking, so one problem never warns twice.
 * Replayed on the 84 voucher uses since 01/05/2026 (2026-12-07): it warns on 2.
 */
/** A voucher note that speaks of a promotion or discount (its amount may not be readable). */
const MENTIONS_DISCOUNT = /promo|descuent|descont|dto|efectivo/i;

export const voucherOnDiscountedBooking: Rule = {
  id: "voucherOnDiscountedBooking",
  code: "VOUCHER_ON_DISCOUNTED_BOOKING",
  evaluate: (ctx) => {
    const out: Out[] = [];
    for (const u of usesOf(ctx)) {
      const price = u.booking.price;
      const sale = u.tariffOnSaleDay;
      const now = u.tariffOnBookingDay;
      if (price === null || sale === null) continue;
      if (now !== null && sale !== now) continue;
      const discount = noteDiscount(u.voucher.notes);
      if (discount === null && MENTIONS_DISCOUNT.test(u.voucher.notes ?? "")) continue;
      const standard = sale;
      const expected = standard - (discount ?? 0);
      if (price >= expected - 0.005) continue;
      out.push({
        ruleId: "voucherOnDiscountedBooking",
        key: `voucherOnDiscountedBooking:${u.voucher.code}:${price}`,
        bookingKey: u.bookingKey,
        variant: discount ? "withDiscount" : null,
        params: {
          code: u.voucher.code,
          service: u.booking.serviceName,
          minutes: minutesOf(u),
          date: formatBusinessDate(u.voucher.soldAt),
          standard: euros(standard),
          discount: discount ? euros(discount) : "",
          expected: euros(expected),
          price: euros(price),
        },
        note: NOTES.voucherOnDiscountedBooking(u.voucher.code, price, expected),
      });
    }
    return out;
  },
};
