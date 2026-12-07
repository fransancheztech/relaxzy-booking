"use client";

import { useEffect, useState } from "react";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  TextField,
} from "@mui/material";
import SaveIcon from "@mui/icons-material/Save";
import CloseIcon from "@mui/icons-material/Close";
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { BusinessDatePicker } from "@/components/BusinessDatePickers";
import { businessIsoDate, isoDayToDate } from "@/utils/businessTime";
import { useSubmitGuard } from "@/hooks/useSubmitGuard";
import type { Promotion, PromotionAppliesTo } from "@/lib/promotions/promotions";
import { APPLIES_TO_COLOR } from "./PromotionsTimeline";

type Draft = {
  name: string;
  appliesTo: PromotionAppliesTo;
  startsOn: Date | null;
  endsOn: Date | null;
  detail: string;
  guidelineId: string;
};

const empty: Draft = { name: "", appliesTo: "bookings", startsOn: null, endsOn: null, detail: "", guidelineId: "" };

/** Add a promotion to the chronology, or edit one (src/lib/promotions/promotions.ts). */
export default function PromotionDialog({
  open,
  promotion,
  guidelines,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** The promotion to edit; null to add one. */
  promotion: Promotion | null;
  guidelines: { id: string; title: string }[];
  onClose: () => void;
  onSaved: (promotions: Promotion[]) => void;
}) {
  const t = useTranslations("Promotions");
  const tCommon = useTranslations("Common");
  const { submitting, guard } = useSubmitGuard();
  const [draft, setDraft] = useState<Draft>(empty);

  useEffect(() => {
    if (!open) return;
    setDraft(
      promotion
        ? {
            name: promotion.name,
            appliesTo: promotion.applies_to,
            startsOn: isoDayToDate(promotion.starts_on),
            endsOn: isoDayToDate(promotion.ends_on),
            detail: promotion.detail ?? "",
            guidelineId: promotion.guideline_id ?? "",
          }
        : empty,
    );
  }, [open, promotion]);

  const save = () =>
    guard(async () => {
      const res = await fetch(promotion ? `/api/promotions/${promotion.id}` : "/api/promotions", {
        method: promotion ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name,
          applies_to: draft.appliesTo,
          starts_on: businessIsoDate(draft.startsOn),
          ends_on: businessIsoDate(draft.endsOn),
          detail: draft.detail,
          guideline_id: draft.guidelineId || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const code = body?.error;
        toast.error(typeof code === "string" && t.has(`error.${code}`) ? t(`error.${code}`) : t("saveFailed"));
        return;
      }
      toast.success(t("saved"));
      onSaved(body.promotions ?? []);
      onClose();
    });

  return (
    <Dialog open={open} onClose={submitting ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{promotion ? t("editPromotion") : t("newPromotion")}</DialogTitle>
      <DialogContent>
        <Grid container spacing={2} sx={{ pt: 1 }}>
          <Grid size={12}>
            <TextField
              label={t("name")}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              required
              fullWidth
              size="small"
              autoFocus
            />
          </Grid>
          <Grid size={12}>
            <FormControl fullWidth size="small">
              <InputLabel>{t("appliesTo")}</InputLabel>
              <Select
                label={t("appliesTo")}
                value={draft.appliesTo}
                onChange={(e) => setDraft({ ...draft, appliesTo: e.target.value as PromotionAppliesTo })}
              >
                {(Object.keys(APPLIES_TO_COLOR) as PromotionAppliesTo[]).map((a) => (
                  <MenuItem key={a} value={a}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                      <Box sx={{ width: 10, height: 10, borderRadius: "2px", bgcolor: APPLIES_TO_COLOR[a] }} />
                      {t(`appliesToValue.${a}`)}
                    </Box>
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid size={6}>
            <BusinessDatePicker
              label={t("startsOn")}
              value={draft.startsOn}
              onChange={(d) => setDraft({ ...draft, startsOn: d })}
              slotProps={{ textField: { size: "small", fullWidth: true, required: true } }}
            />
          </Grid>
          <Grid size={6}>
            <BusinessDatePicker
              label={t("endsOn")}
              value={draft.endsOn}
              onChange={(d) => setDraft({ ...draft, endsOn: d })}
              minDate={draft.startsOn ?? undefined}
              slotProps={{
                textField: { size: "small", fullWidth: true, helperText: t("endsOnHelp") },
                field: { clearable: true },
              }}
            />
          </Grid>
          <Grid size={12}>
            <TextField
              label={t("detail")}
              value={draft.detail}
              onChange={(e) => setDraft({ ...draft, detail: e.target.value })}
              helperText={t("detailHelp")}
              fullWidth
              multiline
              minRows={3}
              size="small"
            />
          </Grid>
          <Grid size={12}>
            <FormControl fullWidth size="small">
              <InputLabel>{t("guideline")}</InputLabel>
              <Select
                label={t("guideline")}
                value={draft.guidelineId}
                onChange={(e) => setDraft({ ...draft, guidelineId: String(e.target.value) })}
              >
                <MenuItem value="">
                  <em>{t("guidelineNone")}</em>
                </MenuItem>
                {guidelines.map((g) => (
                  <MenuItem key={g.id} value={g.id}>{g.title}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button startIcon={<CloseIcon />} onClick={onClose} disabled={submitting}>
          {tCommon("cancel")}
        </Button>
        <Button
          startIcon={<SaveIcon />}
          color="success"
          onClick={save}
          disabled={submitting || !draft.name.trim() || !draft.startsOn}
        >
          {tCommon("save")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
