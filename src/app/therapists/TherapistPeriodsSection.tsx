"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Box,
  Button,
  Chip,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AddCircleIcon from "@mui/icons-material/AddCircle";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { BusinessDatePicker } from "@/components/BusinessDatePickers";
import { businessIsoDate, businessTodayIso, formatIsoDay, isoDayToDate } from "@/utils/businessTime";
import type { TherapistPeriod, TherapistPeriodKind } from "@/lib/therapists/periods";

// Only two kinds: whether those days were under contract or not. A trial or occasional help is an
// off-contract period with a note (user, 2026-12-06).
const KINDS: TherapistPeriodKind[] = ["contract", "off_contract"];
const KIND_COLOR: Record<TherapistPeriodKind, "primary" | "warning"> = {
  contract: "primary",
  off_contract: "warning",
};

type Draft = { id: string | null; kind: TherapistPeriodKind; startsOn: Date | null; endsOn: Date | null; notes: string };

/** Days from start to end, both included; an open period counts up to today. */
const daysOf = (p: TherapistPeriod) => {
  const end = p.ends_on ?? businessTodayIso();
  if (end < p.starts_on) return 0;
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${p.starts_on}T00:00:00Z`)) / 86_400_000) + 1;
};

/**
 * A therapist's work periods (src/lib/therapists/periods.ts), in the therapist edit form: under
 * contract or off contract. Admins only (the parent renders it only for them, and the
 * routes refuse everyone else). Information only: it never blocks or warns anything in bookings.
 * Saves on its own, apart from the form's "Save" button.
 */
export default function TherapistPeriodsSection({ therapistId }: { therapistId: string }) {
  const t = useTranslations("Therapists");
  const tCommon = useTranslations("Common");
  const [periods, setPeriods] = useState<TherapistPeriod[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const errorText = (body: unknown) => {
    const code = (body as { error?: unknown } | null)?.error;
    return typeof code === "string" && t.has(`periodError.${code}`) ? t(`periodError.${code}`) : t("periodSaveFailed");
  };

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/therapists/${therapistId}/periods`);
      const body = await res.json().catch(() => null);
      if (res.ok) setPeriods(body.periods ?? []);
    } finally {
      setLoaded(true);
    }
  }, [therapistId]);

  useEffect(() => {
    setDraft(null);
    setConfirmDelete(null);
    load();
  }, [load]);

  const send = async (url: string, method: string, payload?: unknown) => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(errorText(body));
        return false;
      }
      setPeriods(body.periods ?? []);
      return true;
    } catch {
      toast.error(t("periodSaveFailed"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    const payload = {
      kind: draft.kind,
      starts_on: businessIsoDate(draft.startsOn),
      ends_on: businessIsoDate(draft.endsOn),
      notes: draft.notes,
    };
    const ok = draft.id
      ? await send(`/api/therapists/${therapistId}/periods/${draft.id}`, "PATCH", payload)
      : await send(`/api/therapists/${therapistId}/periods`, "POST", payload);
    if (ok) {
      toast.success(t("periodSaved"));
      setDraft(null);
    }
  };

  const remove = async (id: string) => {
    const ok = await send(`/api/therapists/${therapistId}/periods/${id}`, "DELETE");
    if (ok) toast.success(t("periodDeleted"));
    setConfirmDelete(null);
  };

  // Days per kind: the contract's legal days apart from the other days worked.
  const totals = KINDS.map((k) => ({ kind: k, days: periods.filter((p) => p.kind === k).reduce((n, p) => n + daysOf(p), 0) }))
    .filter((x) => x.days > 0);

  const editor = draft && (
    <Box
      sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, p: 1, border: 1, borderColor: "divider", borderRadius: 1 }}
      // Enter in these fields must not submit the therapist form around them.
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
      }}
    >
      <FormControl size="small" sx={{ width: 170 }}>
        <InputLabel>{t("periodKindLabel")}</InputLabel>
        <Select
          label={t("periodKindLabel")}
          value={draft.kind}
          onChange={(e) => setDraft({ ...draft, kind: e.target.value as TherapistPeriodKind })}
        >
          {KINDS.map((k) => (
            <MenuItem key={k} value={k}>{t(`periodKind.${k}`)}</MenuItem>
          ))}
        </Select>
      </FormControl>
      <Box sx={{ width: 160 }}>
        <BusinessDatePicker
          label={t("periodStart")}
          value={draft.startsOn}
          onChange={(d) => setDraft({ ...draft, startsOn: d })}
          slotProps={{ textField: { size: "small", fullWidth: true, required: true } }}
        />
      </Box>
      <Box sx={{ width: 160 }}>
        <BusinessDatePicker
          label={t("periodEnd")}
          value={draft.endsOn}
          onChange={(d) => setDraft({ ...draft, endsOn: d })}
          minDate={draft.startsOn ?? undefined}
          slotProps={{ textField: { size: "small", fullWidth: true }, field: { clearable: true } }}
        />
      </Box>
      <TextField
        size="small"
        label={tCommon("notes")}
        value={draft.notes}
        onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
        sx={{ flex: 1, minWidth: 160 }}
      />
      <Box sx={{ whiteSpace: "nowrap" }}>
        <IconButton size="small" color="success" onClick={save} disabled={busy || !draft.startsOn} aria-label={tCommon("save")}>
          <CheckIcon fontSize="small" />
        </IconButton>
        <IconButton size="small" onClick={() => setDraft(null)} disabled={busy} aria-label={tCommon("cancel")}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ width: "100%" }}>
        {t("periodEndHelp")}
      </Typography>
    </Box>
  );

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.5, mb: 0.5 }}>
        <Typography variant="body2" color="text.secondary">{t("periods")}</Typography>
        <Typography variant="caption" color="text.disabled">{t("periodsHelp")}</Typography>
      </Box>

      {loaded && periods.length === 0 && !draft && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t("periodNoneYet")}</Typography>
      )}

      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
        {periods.map((p) =>
          draft?.id === p.id ? (
            <Box key={p.id}>{editor}</Box>
          ) : (
            <Box key={p.id} sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
              <Chip size="small" color={KIND_COLOR[p.kind]} label={t(`periodKind.${p.kind}`)} sx={{ minWidth: 120 }} />
              <Typography variant="body2">
                {p.ends_on === null
                  ? t("periodOpen", { start: formatIsoDay(p.starts_on) })
                  : p.ends_on === p.starts_on
                    ? formatIsoDay(p.starts_on)
                    : t("periodRange", { start: formatIsoDay(p.starts_on), end: formatIsoDay(p.ends_on) })}
              </Typography>
              <Typography variant="caption" color="text.secondary">{t("periodDays", { count: daysOf(p) })}</Typography>
              {p.notes && (
                <Typography variant="caption" color="text.secondary" sx={{ fontStyle: "italic" }}>· {p.notes}</Typography>
              )}
              <Box sx={{ ml: "auto", whiteSpace: "nowrap" }}>
                {confirmDelete === p.id ? (
                  <>
                    <Typography variant="caption" sx={{ mr: 0.5 }}>{t("periodDeleteConfirm")}</Typography>
                    <Button size="small" color="error" onClick={() => remove(p.id)} disabled={busy}>{tCommon("delete")}</Button>
                    <Button size="small" onClick={() => setConfirmDelete(null)} disabled={busy}>{tCommon("cancel")}</Button>
                  </>
                ) : (
                  <>
                    <Tooltip title={tCommon("edit")}>
                      <span>
                        <IconButton
                          size="small"
                          disabled={busy || !!draft}
                          onClick={() =>
                            setDraft({ id: p.id, kind: p.kind, startsOn: isoDayToDate(p.starts_on), endsOn: isoDayToDate(p.ends_on), notes: p.notes ?? "" })
                          }
                        >
                          <EditIcon fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title={tCommon("delete")}>
                      <span>
                        <IconButton size="small" disabled={busy || !!draft} onClick={() => setConfirmDelete(p.id)}>
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                  </>
                )}
              </Box>
            </Box>
          ),
        )}
        {draft && !draft.id && editor}
      </Box>

      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.75, flexWrap: "wrap" }}>
        <Button
          size="small"
          startIcon={<AddCircleIcon />}
          disabled={busy || !!draft}
          onClick={() => setDraft({ id: null, kind: "contract", startsOn: null, endsOn: null, notes: "" })}
        >
          {t("periodAdd")}
        </Button>
        {totals.length > 0 && (
          <Typography variant="caption" color="text.secondary">
            {totals.map((x) => `${t(`periodKind.${x.kind}`)}: ${t("periodDays", { count: x.days })}`).join(" · ")}
          </Typography>
        )}
      </Box>
    </Box>
  );
}
