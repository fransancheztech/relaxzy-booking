"use client";

import { useState } from "react";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import EditIcon from "@mui/icons-material/Edit";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { BusinessDatePicker } from "@/components/BusinessDatePickers";
import { businessIsoDate, formatIsoDay, isoDayToDate } from "@/utils/businessTime";
import { formatMoney } from "@/utils/formatMoney";
import { normalizeMoneyInput } from "@/utils/normalizeMoney";
import { usePriceErrorText } from "@/hooks/usePriceErrorText";

export type PricePeriod = {
  id: string;
  serviceDurationId: string;
  minutes: number;
  price: number;
  validFrom: string;
  validTo: string | null;
  notes: string | null;
};

type Editing = { id: string; price: string; validFrom: Date | null };

/**
 * Every price a treatment has had, by duration (src/lib/services/prices.ts). An admin can correct a
 * change recorded with the wrong price or day (its day must stay between the changes around it);
 * everyone else sees it read-only. Each "to" is the day before the next change, worked out when the
 * history is loaded, so correcting a change's day moves the previous price's end with it.
 */
export default function ServicePriceHistory({
  serviceId,
  history,
  onChanged,
  canEdit,
}: {
  serviceId: string;
  history: PricePeriod[];
  onChanged: () => void;
  /** Admins only (user, 2026-12-06). */
  canEdit: boolean;
}) {
  const t = useTranslations("Services");
  const tCommon = useTranslations("Common");
  const priceErrorText = usePriceErrorText();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/services/${serviceId}/prices/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          price: Number(editing.price.replace(",", ".")),
          valid_from: businessIsoDate(editing.validFrom) ?? undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(priceErrorText(body) || body?.error || t("priceCorrectFailed"));
        return;
      }
      toast.success(t("priceCorrected"));
      setEditing(null);
      onChanged();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Accordion disableGutters variant="outlined" sx={{ mt: 1 }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Typography variant="subtitle2">{t("priceHistory")}</Typography>
      </AccordionSummary>
      <AccordionDetails sx={{ pt: 0 }}>
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
          {canEdit ? t("priceHistoryHelp") : t("priceHistoryReadOnly")}
        </Typography>
        {history.length === 0 ? (
          <Typography variant="body2" color="text.secondary">{t("noPriceHistory")}</Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>{tCommon("minutes")}</TableCell>
                <TableCell>{t("price")}</TableCell>
                <TableCell>{t("priceFrom")}</TableCell>
                <TableCell>{t("priceTo")}</TableCell>
                {canEdit && <TableCell />}
              </TableRow>
            </TableHead>
            <TableBody>
              {history.map((p) =>
                editing?.id === p.id ? (
                  <TableRow key={p.id}>
                    <TableCell colSpan={5}>
                      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1 }}>
                        <Typography variant="body2" sx={{ minWidth: 48 }}>{p.minutes} min</Typography>
                        <TextField
                          size="small"
                          label={t("price")}
                          value={editing.price}
                          onChange={(e) => setEditing({ ...editing, price: normalizeMoneyInput(e.target.value) })}
                          slotProps={{ htmlInput: { inputMode: "decimal" } }}
                          sx={{ width: 100 }}
                        />
                        <Box sx={{ width: 170 }}>
                          <BusinessDatePicker
                            label={t("priceFrom")}
                            value={editing.validFrom}
                            onChange={(d) => setEditing({ ...editing, validFrom: d })}
                            disableFuture
                            slotProps={{ textField: { size: "small", fullWidth: true } }}
                          />
                        </Box>
                        <Box sx={{ whiteSpace: "nowrap" }}>
                          <IconButton size="small" color="success" onClick={save} disabled={saving} aria-label={tCommon("save")}>
                            <CheckIcon fontSize="small" />
                          </IconButton>
                          <IconButton size="small" onClick={() => setEditing(null)} disabled={saving} aria-label={tCommon("cancel")}>
                            <CloseIcon fontSize="small" />
                          </IconButton>
                        </Box>
                      </Box>
                    </TableCell>
                  </TableRow>
                ) : (
                  <TableRow key={p.id}>
                    <TableCell>{p.minutes}</TableCell>
                    <TableCell>{formatMoney(p.price)}</TableCell>
                    <TableCell>{formatIsoDay(p.validFrom)}</TableCell>
                    <TableCell>{p.validTo ? formatIsoDay(p.validTo) : t("priceCurrent")}</TableCell>
                    {canEdit && (
                      <TableCell>
                        <Tooltip title={t("correctPrice")}>
                          <span>
                            <IconButton
                              size="small"
                              disabled={!!editing}
                              onClick={() => setEditing({ id: p.id, price: String(p.price), validFrom: isoDayToDate(p.validFrom) })}
                            >
                              <EditIcon fontSize="small" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      </TableCell>
                    )}
                  </TableRow>
                ),
              )}
            </TableBody>
          </Table>
        )}
      </AccordionDetails>
    </Accordion>
  );
}
