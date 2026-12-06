"use client";

import { ReactElement } from "react";
import { Box, Tooltip } from "@mui/material";
import { useTranslations } from "next-intl";
import { formatBusinessDate } from "@/utils/businessTime";
import { formatPhone } from "@/utils/phone";
import { formatMoney } from "@/utils/formatMoney";
import { isNewSystemVoucher, voucherCoversFrom } from "@/lib/vouchers/terms";

export type VoucherInfo = {
  buyer_name?: string | null;
  buyer_surname?: string | null;
  buyer_phone?: string | null;
  buyer_email?: string | null;
  recipient_name?: string | null;
  recipient_surname?: string | null;
  recipient_phone?: string | null;
  recipient_email?: string | null;
  created_at?: string | null;
  expiration_date?: string | null;
  source?: string | null;
  external_reference?: string | null;
  notes?: string | null;
  /** What the voucher was bought for (a record only: it is worth its balance). */
  service_name?: string | null;
  duration_minutes?: number | null;
  balance?: string | null;
  /** A price list is known for the sale day: needed to say what the voucher covers. */
  sale_prices_known?: boolean;
};

function fullName(first?: string | null, last?: string | null): string {
  return [first, last].filter(Boolean).join(" ");
}

// Join a party's name + phone + email, dropping any that are absent.
function partyLine(
  first?: string | null,
  last?: string | null,
  phone?: string | null,
  email?: string | null,
): string {
  return [fullName(first, last), formatPhone(phone), email].filter(Boolean).join(" · ");
}

type Props = {
  info: VoucherInfo;
  children: ReactElement;
  placement?: "top" | "bottom" | "left" | "right";
};

// Wraps `children` in a hover tooltip listing the voucher's buyer, recipient, expiry,
// source, external reference and notes — the shared format used by the voucher finder
// and the Manage Payments dialog. Renders children untouched when there's nothing to show.
export default function VoucherInfoTooltip({ info, children, placement = "left" }: Props) {
  const tv = useTranslations("Vouchers");

  const buyer = partyLine(info.buyer_name, info.buyer_surname, info.buyer_phone, info.buyer_email);
  const recipient = partyLine(info.recipient_name, info.recipient_surname, info.recipient_phone, info.recipient_email);
  const created = info.created_at ? formatBusinessDate(info.created_at) : null;
  const expires = info.expiration_date ? formatBusinessDate(info.expiration_date) : null;
  const source = info.source
    ? tv(info.source === "online" ? "sourceOnline" : "sourcePhysical")
    : null;
  const externalRef = info.external_reference?.trim() || null;
  const notes = info.notes?.trim() || null;
  const purchasedFor =
    info.service_name && info.duration_minutes
      ? tv("purchasedForValue", { treatment: info.service_name, minutes: info.duration_minutes })
      : null;
  // What it covers, by the guide: massages whose list price on the sale day is at least the balance
  // plus the note's discount (and not shorter than the one it was bought for). Only for vouchers
  // sold from 01/11/2026 (older ones may still be split) and when that day's prices are known.
  const covers =
    info.balance != null && info.sale_prices_known && isNewSystemVoucher(info.created_at)
      ? tv("coversFrom", {
          price: formatMoney(voucherCoversFrom(Number(info.balance), info.notes)),
          longEnough: info.duration_minutes ? "yes" : "no",
          minutes: info.duration_minutes ?? 0,
          date: formatBusinessDate(info.created_at),
        })
      : null;

  const hasInfo = !!(buyer || recipient || created || expires || source || externalRef || notes || purchasedFor || covers);
  if (!hasInfo) return children;

  const content = (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25 }}>
      {buyer && <span>{tv("buyer")}: {buyer}</span>}
      {recipient && <span>{tv("recipient")}: {recipient}</span>}
      {created && <span>{tv("created")}: {created}</span>}
      {expires && <span>{tv("expires")}: {expires}</span>}
      {purchasedFor && <span>{tv("purchasedFor")}: {purchasedFor}</span>}
      {covers && <span>{covers}</span>}
      {source && <span>{tv("source")}: {source}</span>}
      {externalRef && <span>{tv("externalReference")}: {externalRef}</span>}
      {notes && <span>{tv("notes")}: {notes}</span>}
    </Box>
  );

  return (
    <Tooltip title={content} placement={placement} arrow>
      {children}
    </Tooltip>
  );
}
