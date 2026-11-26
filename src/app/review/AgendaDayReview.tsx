"use client";

import {
  Box,
  Button,
  Chip,
  Collapse,
  Paper,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import ZoomInIcon from "@mui/icons-material/ZoomIn";
import ZoomOutIcon from "@mui/icons-material/ZoomOut";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { formatMoney } from "@/utils/formatMoney";
import type {
  AgendaDayDetails,
  AgendaDayProposal,
  AgendaRowMatch,
  AgendaRowOutcome,
  AgendaSheetRow,
  AgendaSystemBooking,
  AgendaSystemOutcome,
  ReviewAction,
  ReviewItem,
} from "@/lib/review/types";
import type { DecidePayload } from "./ReviewItemCard";
import { ymd } from "./VoucherParts";

type Props = { item: ReviewItem; busy: boolean; onDecide: (action: ReviewAction, payload: DecidePayload) => void };

const ROW_DEFAULT: Record<AgendaRowMatch["kind"], AgendaRowOutcome> = { matched: "ok", missing: "add", sale: "ignore", skipped: "ignore" };
const ROW_CHOICES: Record<AgendaRowMatch["kind"], AgendaRowOutcome[]> = {
  matched: ["ok", "wrong", "ignore"],
  missing: ["add", "ignore"],
  sale: [],
  skipped: [],
};

const weekday = (date: string, locale = "es-ES") =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(locale, { weekday: "long", timeZone: "UTC" });

const money = (n: number | null | undefined) => (n == null ? "—" : `${formatMoney(n)}€`);

/** The scan of the sheet, fitted to the column, with a zoom and a link to the full image. */
function Scan({ file }: { file: string }) {
  const t = useTranslations("Review");
  const [zoom, setZoom] = useState(false);
  const [failed, setFailed] = useState(false);
  const src = `/api/review/agenda-scan?file=${encodeURIComponent(file)}`;
  if (failed) {
    return (
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography variant="body2" color="text.secondary">{t("scanUnavailable", { file })}</Typography>
      </Paper>
    );
  }
  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>{file}</Typography>
        <Button size="small" startIcon={zoom ? <ZoomOutIcon fontSize="small" /> : <ZoomInIcon fontSize="small" />} onClick={() => setZoom((z) => !z)}>
          {zoom ? t("scanFit") : t("scanZoom")}
        </Button>
        <Button size="small" startIcon={<OpenInNewIcon fontSize="small" />} href={src} target="_blank" rel="noopener">
          {t("scanOpen")}
        </Button>
      </Box>
      <Box sx={{ maxHeight: "85vh", overflow: "auto", border: 1, borderColor: "divider", borderRadius: 1, bgcolor: "grey.100" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a local, admin-only image streamed by our own route */}
        <img
          src={src}
          alt={file}
          onError={() => setFailed(true)}
          style={{ display: "block", width: zoom ? "200%" : "100%", maxWidth: "none" }}
        />
      </Box>
    </Box>
  );
}

function SystemLine({ b }: { b: AgendaSystemBooking }) {
  const t = useTranslations("Review");
  const tips = b.tips.length ? ` · ${t("tipShort")} ${b.tips.map((x) => money(x.amount)).join(" + ")}` : "";
  const paid = [b.card ? `${t("payment.card")} ${money(b.card)}` : null, b.cash ? `${t("payment.cash")} ${money(b.cash)}` : null]
    .filter(Boolean).join(" + ") || t("notPaid");
  return (
    <Typography variant="body2" component="div">
      {b.time ?? "—"} · <b>{b.client}</b>{b.service ? ` · ${b.service}` : ""} · {paid}{tips}
      {" · "}{t("therapistShort")}: {b.therapist ?? "—"}
      {b.notes && (
        <Typography component="span" variant="caption" color="text.secondary"> · «{b.notes}»</Typography>
      )}
    </Typography>
  );
}

function SheetRowLine({ r }: { r: AgendaSheetRow }) {
  const t = useTranslations("Review");
  const length = r.durations?.length ? r.durations.join("/") : r.duration ?? "—";
  const service = [r.service ?? r.service_raw ?? "—", ...r.extras].join(" + ");
  const paid = r.payment === "mixed" && r.split
    ? `${t("payment.card")} ${money(r.split.card)} + ${t("payment.cash")} ${money(r.split.cash)}`
    : `${money(r.price)} ${t(`payment.${r.payment}`)}`;
  return (
    <Box sx={{ display: "flex", alignItems: "baseline", gap: 0.75, flexWrap: "wrap" }}>
      <Typography variant="body2" fontWeight={700} sx={{ minWidth: 44 }}>{r.time ?? "—"}</Typography>
      <Typography variant="body2" fontWeight={600}>{r.name ?? "—"}</Typography>
      {r.phone && <Typography variant="caption" color="text.secondary">{r.phone}</Typography>}
      <Typography variant="body2">· {service} {r.people > 1 ? `${r.people}×` : ""}{length}′ · {paid}</Typography>
      {r.tip && <Typography variant="body2">· {t("tipShort")} {money(r.tip.amount)} {t(`payment.${r.tip.method === "card" ? "card" : r.tip.method === "cash" ? "cash" : "unknown"}`)}</Typography>}
      <Typography variant="body2">· {t("therapistShort")}: {r.letters.length ? r.letters.map((l, k) => `${l}${r.therapists[k] ? ` (${r.therapists[k]})` : ""}`).join(", ") : "—"}</Typography>
      {r.voucher && <Chip size="small" color="secondary" variant="outlined" label={t(r.voucher === "sold" ? "voucherSold" : "voucherRedeemed")} />}
      {r.voucher_raw && <Typography variant="caption" color="text.secondary">«{r.voucher_raw}»</Typography>}
      {r.status !== "normal" && <Chip size="small" label={t(r.status === "erased" ? "statusErased" : "statusCrossed")} />}
      {r.confidence === "low" && <Chip size="small" color="warning" variant="outlined" label={t("lowConfidence")} />}
    </Box>
  );
}

/** A list of transcription notes, folded away until asked for. */
function Notes({ label, notes }: { label: string; notes: string[] }) {
  const [open, setOpen] = useState(false);
  if (!notes.length) return null;
  return (
    <Box>
      <Button size="small" onClick={() => setOpen((o) => !o)} sx={{ px: 0.5, minWidth: 0, textTransform: "none" }}>
        {label} ({notes.length}) {open ? "▲" : "▼"}
      </Button>
      <Collapse in={open}>
        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
          {notes.map((n, k) => <Typography key={k} component="li" variant="caption" color="text.secondary">{n}</Typography>)}
        </Box>
      </Collapse>
    </Box>
  );
}

/** One transcribed sheet next to the system's bookings of that day, row by row. */
const AgendaDayReview = ({ item, busy, onDecide }: Props) => {
  const t = useTranslations("Review");
  const d = item.details as AgendaDayDetails;
  const p = item.proposal as AgendaDayProposal | null;
  const bookingsById = useMemo(() => new Map((p?.system ?? []).map((b) => [b.id, b])), [p]);
  const matches = useMemo(() => new Map((p?.rows ?? []).map((m) => [m.i, m])), [p]);

  const [rowOutcomes, setRowOutcomes] = useState<Record<number, AgendaRowOutcome>>(() =>
    Object.fromEntries((p?.rows ?? []).map((m) => [m.i, ROW_DEFAULT[m.kind]])));
  const [systemOutcomes, setSystemOutcomes] = useState<Record<string, AgendaSystemOutcome>>(() =>
    Object.fromEntries((p?.system_only ?? []).map((id) => [id, "keep" as const])));
  const [note, setNote] = useState(item.note ?? "");

  const c = d.checks;
  const checkMark = (ok: boolean | null | undefined) => (ok == null ? "–" : ok ? "✓" : "✗");

  const submit = () => onDecide("apply", {
    values: {
      rows: (p?.rows ?? []).map((m) => ({ i: m.i, outcome: rowOutcomes[m.i] ?? ROW_DEFAULT[m.kind] })),
      system: (p?.system_only ?? []).map((id) => ({ booking_id: id, outcome: systemOutcomes[id] ?? "keep" })),
    },
    note,
  });

  return (
    <Paper variant="outlined" sx={{ p: 2, display: "flex", flexDirection: "column", gap: 2 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        <Typography variant="subtitle1" fontWeight={700} sx={{ mr: 1, textTransform: "capitalize" }}>
          {weekday(d.date)} {ymd(d.date)}
        </Typography>
        {d.key !== d.date && <Chip size="small" variant="outlined" label={t("secondPage")} />}
        {(p?.reasons ?? []).map((r) => <Chip key={r} size="small" color="warning" variant="outlined" label={t(`reason.${r}`)} />)}
        {item.status === "deferred" && <Chip size="small" color="warning" label={t("deferredChip")} />}
      </Box>

      <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", alignItems: "flex-start" }}>
        <Box sx={{ flex: "1 1 420px", minWidth: 0, position: { md: "sticky" }, top: { md: 72 } }}>
          <Scan file={d.scan} />
        </Box>

        <Box sx={{ flex: "1 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 1.5 }}>
          <Box>
            <Typography variant="body2">
              {t("dayCardLine", { paper: money(d.summary.card_total), rows: money(c?.card?.sum), system: money(p?.totals.system_card), mark: checkMark(c?.card?.ok) })}
            </Typography>
            <Typography variant="body2">
              {t("dayCashLine", { paper: money(d.summary.cash_total), rows: money(c?.cash?.sum), system: money(p?.totals.system_cash), mark: checkMark(c?.cash?.ok) })}
            </Typography>
            {c?.hours.length ? (
              <Typography variant="body2">
                {t("hoursLine")}: {c.hours.map((h) => `${h.person} ${h.rows}/${h.summary} ${checkMark(h.ok)}`).join(" · ")}
              </Typography>
            ) : null}
            {d.summary.staff.length ? (
              <Typography variant="caption" color="text.secondary" component="div">
                {t("staffLine")}: {d.summary.staff.map((s) => s.raw ?? s.letter).filter(Boolean).join(" · ")}
              </Typography>
            ) : null}
          </Box>

          <Typography variant="subtitle2">{t("rowsTitle")}</Typography>
          {!d.rows.length && <Typography variant="body2" color="text.secondary">{t("noRows")}</Typography>}
          <Stack spacing={1}>
            {d.rows.map((r) => {
              const m = matches.get(r.i);
              const kind = m?.kind ?? "skipped";
              const choices = ROW_CHOICES[kind];
              return (
                <Paper key={r.i} variant="outlined" sx={{ p: 1, bgcolor: kind === "missing" ? "rgba(237, 108, 2, 0.06)" : undefined, opacity: kind === "skipped" ? 0.7 : 1 }}>
                  <SheetRowLine r={r} />
                  <Box sx={{ pl: 1.5, mt: 0.5, borderLeft: 2, borderColor: kind === "matched" ? "success.light" : kind === "missing" ? "warning.main" : "divider" }}>
                    {kind === "matched"
                      ? m!.booking_ids.map((id) => { const b = bookingsById.get(id); return b ? <SystemLine key={id} b={b} /> : null; })
                      : <Typography variant="body2" color="text.secondary">{t(`rowKind.${kind}`)}</Typography>}
                    {(m?.diffs.length || m?.assign.length) ? (
                      <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", mt: 0.5 }}>
                        {m.diffs.map((x) => <Chip key={x} size="small" color="warning" label={t(`diff.${x}`)} />)}
                        {m.assign.map((a) => <Chip key={a.booking_id} size="small" color="info" variant="outlined" label={t("assignTherapist", { name: a.name })} />)}
                      </Box>
                    ) : null}
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.5, flexWrap: "wrap" }}>
                    {choices.length > 0 && (
                      <ToggleButtonGroup
                        size="small"
                        exclusive
                        value={rowOutcomes[r.i] ?? ROW_DEFAULT[kind]}
                        onChange={(_, v: AgendaRowOutcome | null) => { if (v) setRowOutcomes((o) => ({ ...o, [r.i]: v })); }}
                        sx={{ "& .MuiToggleButton-root": { py: 0, px: 1, fontSize: "0.7rem" } }}
                      >
                        {choices.map((x) => <ToggleButton key={x} value={x}>{t(`rowOutcome.${x}`)}</ToggleButton>)}
                      </ToggleButtonGroup>
                    )}
                    <Notes label={t("rowFlags")} notes={r.flags} />
                  </Box>
                </Paper>
              );
            })}
          </Stack>

          {(p?.system_only.length ?? 0) > 0 && (
            <>
              <Typography variant="subtitle2">{t("systemOnlyTitle")}</Typography>
              <Stack spacing={1}>
                {p!.system_only.map((id) => {
                  const b = bookingsById.get(id);
                  if (!b) return null;
                  return (
                    <Paper key={id} variant="outlined" sx={{ p: 1 }}>
                      <SystemLine b={b} />
                      <ToggleButtonGroup
                        size="small"
                        exclusive
                        value={systemOutcomes[id] ?? "keep"}
                        onChange={(_, v: AgendaSystemOutcome | null) => { if (v) setSystemOutcomes((o) => ({ ...o, [id]: v })); }}
                        sx={{ mt: 0.5, "& .MuiToggleButton-root": { py: 0, px: 1, fontSize: "0.7rem" } }}
                      >
                        <ToggleButton value="keep">{t("systemOutcome.keep")}</ToggleButton>
                        <ToggleButton value="delete">{t("systemOutcome.delete")}</ToggleButton>
                      </ToggleButtonGroup>
                    </Paper>
                  );
                })}
              </Stack>
            </>
          )}

          <Notes label={t("sheetFlags")} notes={d.flags} />

          <TextField
            size="small"
            multiline
            label={t("note")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Button variant="contained" disabled={busy || !p} onClick={submit}>{t("confirm")}</Button>
            {item.status !== "deferred" && (
              <Button disabled={busy} onClick={() => onDecide("later", { note })}>{t("later")}</Button>
            )}
          </Stack>
        </Box>
      </Box>
    </Paper>
  );
};

export default AgendaDayReview;
