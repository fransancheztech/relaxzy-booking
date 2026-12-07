"use client";

import { useCallback, useEffect, useState } from "react";
import { Box, Button, IconButton, InputAdornment, TextField, Tooltip, Typography } from "@mui/material";
import AddCircleIcon from "@mui/icons-material/AddCircle";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { BusinessDatePicker } from "@/components/BusinessDatePickers";
import { businessIsoDate, formatIsoDay, isoDayToDate } from "@/utils/businessTime";
import { formatMoney } from "@/utils/formatMoney";
import { normalizeMoneyInput } from "@/utils/normalizeMoney";
import type { PayTerm } from "@/lib/therapists/payTerms";

type Draft = { id: string | null; validFrom: Date | null; salary: string; standard: string; extra: string; notes: string };

const AMOUNTS = [
  { key: "salary", label: "payTermSalary" },
  { key: "standard", label: "payTermStandard" },
  { key: "extra", label: "payTermExtra" },
] as const;

/**
 * A therapist's pay terms (src/lib/therapists/payTerms.ts), in the therapist edit form: monthly net
 * salary, standard commission per hour and commission per extra hour, each arrangement from its date
 * until the next one. Admins only (the parent renders it only for them, and the routes refuse
 * everyone else). Saves on its own, apart from the form's "Save" button.
 */
export default function TherapistPayTermsSection({ therapistId }: { therapistId: string }) {
  const t = useTranslations("Therapists");
  const tCommon = useTranslations("Common");
  const [terms, setTerms] = useState<PayTerm[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const errorText = (body: unknown) => {
    const code = (body as { error?: unknown } | null)?.error;
    return typeof code === "string" && t.has(`payTermError.${code}`) ? t(`payTermError.${code}`) : t("payTermSaveFailed");
  };

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/therapists/${therapistId}/pay-terms`);
      const body = await res.json().catch(() => null);
      if (res.ok) setTerms(body.payTerms ?? []);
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
      setTerms(body.payTerms ?? []);
      return true;
    } catch {
      toast.error(t("payTermSaveFailed"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    const payload = {
      valid_from: businessIsoDate(draft.validFrom),
      monthly_net_salary: draft.salary || 0,
      standard_hourly_commission: draft.standard || 0,
      extra_hourly_commission: draft.extra || 0,
      notes: draft.notes,
    };
    const ok = draft.id
      ? await send(`/api/therapists/${therapistId}/pay-terms/${draft.id}`, "PATCH", payload)
      : await send(`/api/therapists/${therapistId}/pay-terms`, "POST", payload);
    if (ok) {
      toast.success(t("payTermSaved"));
      setDraft(null);
    }
  };

  const remove = async (id: string) => {
    const ok = await send(`/api/therapists/${therapistId}/pay-terms/${id}`, "DELETE");
    if (ok) toast.success(t("payTermDeleted"));
    setConfirmDelete(null);
  };

  const editor = draft && (
    <Box
      sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1, p: 1, border: 1, borderColor: "divider", borderRadius: 1 }}
      // Enter in these fields must not submit the therapist form around them.
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
      }}
    >
      <Box sx={{ width: 160 }}>
        <BusinessDatePicker
          label={t("payTermFrom")}
          value={draft.validFrom}
          onChange={(d) => setDraft({ ...draft, validFrom: d })}
          slotProps={{ textField: { size: "small", fullWidth: true, required: true } }}
        />
      </Box>
      {AMOUNTS.map(({ key, label }) => (
        <TextField
          key={key}
          size="small"
          label={t(label)}
          value={draft[key]}
          onChange={(e) => setDraft({ ...draft, [key]: normalizeMoneyInput(e.target.value) })}
          sx={{ width: 150 }}
          slotProps={{
            htmlInput: { inputMode: "decimal" },
            input: { endAdornment: <InputAdornment position="end">€</InputAdornment> },
          }}
        />
      ))}
      <TextField
        size="small"
        label={tCommon("notes")}
        value={draft.notes}
        onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
        sx={{ flex: 1, minWidth: 160 }}
      />
      <Box sx={{ whiteSpace: "nowrap" }}>
        <IconButton size="small" color="success" onClick={save} disabled={busy || !draft.validFrom} aria-label={tCommon("save")}>
          <CheckIcon fontSize="small" />
        </IconButton>
        <IconButton size="small" onClick={() => setDraft(null)} disabled={busy} aria-label={tCommon("cancel")}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ width: "100%" }}>
        {t("payTermEditorHelp")}
      </Typography>
    </Box>
  );

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.5, mb: 0.5 }}>
        <Typography variant="body2" color="text.secondary">{t("payTerms")}</Typography>
        <Typography variant="caption" color="text.disabled">{t("payTermsHelp")}</Typography>
      </Box>

      {loaded && terms.length === 0 && !draft && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t("payTermNoneYet")}</Typography>
      )}

      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
        {terms.map((p) =>
          draft?.id === p.id ? (
            <Box key={p.id}>{editor}</Box>
          ) : (
            <Box key={p.id} sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
              <Typography variant="body2" sx={{ minWidth: 190 }}>
                {p.valid_to
                  ? t("payTermRange", { start: formatIsoDay(p.valid_from), end: formatIsoDay(p.valid_to) })
                  : t("payTermCurrent", { start: formatIsoDay(p.valid_from) })}
              </Typography>
              <Typography variant="body2" fontWeight={600}>
                {t("payTermSummary", {
                  salary: formatMoney(p.monthly_net_salary),
                  standard: formatMoney(p.standard_hourly_commission),
                  extra: formatMoney(p.extra_hourly_commission),
                })}
              </Typography>
              {p.notes && (
                <Typography variant="caption" color="text.secondary" sx={{ fontStyle: "italic" }}>· {p.notes}</Typography>
              )}
              <Box sx={{ ml: "auto", whiteSpace: "nowrap" }}>
                {confirmDelete === p.id ? (
                  <>
                    <Typography variant="caption" sx={{ mr: 0.5 }}>{t("payTermDeleteConfirm")}</Typography>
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
                            setDraft({
                              id: p.id,
                              validFrom: isoDayToDate(p.valid_from),
                              salary: String(p.monthly_net_salary),
                              standard: String(p.standard_hourly_commission),
                              extra: String(p.extra_hourly_commission),
                              notes: p.notes ?? "",
                            })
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

      <Button
        size="small"
        startIcon={<AddCircleIcon />}
        disabled={busy || !!draft}
        onClick={() => {
          // A new arrangement starts from the current one's amounts: usually only one of them changes.
          const last = terms.at(-1);
          setDraft({
            id: null,
            validFrom: null,
            salary: last ? String(last.monthly_net_salary) : "",
            standard: last ? String(last.standard_hourly_commission) : "",
            extra: last ? String(last.extra_hourly_commission) : "",
            notes: "",
          });
        }}
        sx={{ mt: 0.75 }}
      >
        {t("payTermAdd")}
      </Button>
    </Box>
  );
}
