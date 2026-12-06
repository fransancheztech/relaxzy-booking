"use client";

import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from "@mui/material";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import { useTranslations } from "next-intl";
import { useBusinessRuleWarningText } from "@/hooks/useBusinessRuleText";
import type { Finding } from "@/lib/businessRules/types";

type Props = {
  warnings: Finding[];
  onGoBack: () => void;
  onProceed: () => void;
  submitting?: boolean;
};

/**
 * The booking rules a save would break (src/lib/businessRules), before saving. Each warning says
 * what is broken, what the guideline allows, and the exact line that will be added to the booking's
 * notes if she goes ahead, so nothing is written without her seeing it first.
 */
export default function BusinessRuleWarningsDialog({ warnings, onGoBack, onProceed, submitting }: Props) {
  const t = useTranslations("BusinessRules");
  const warningText = useBusinessRuleWarningText();
  const hasNotes = warnings.some((w) => w.note);

  return (
    <Dialog open={warnings.length > 0} onClose={submitting ? undefined : onGoBack} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <WarningAmberIcon color="warning" />
        {t("warningsTitle", { count: warnings.length })}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 1.5 }}>{t("warningsIntro")}</Typography>
        {warnings.map((w) => (
          <Alert key={w.key} severity="warning" sx={{ mb: 1 }}>
            <Typography variant="body2">{warningText(w)}</Typography>
            {w.note && (
              <Box sx={{ mt: 0.75 }}>
                <Typography variant="caption" color="text.secondary">{t("warningsNote")}</Typography>
                <Typography variant="body2" sx={{ fontFamily: "monospace" }}>{w.note}</Typography>
              </Box>
            )}
          </Alert>
        ))}
        <Typography variant="body2" color="text.secondary">{t("warningsQuestion")}</Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onGoBack} disabled={submitting}>{t("warningsGoBack")}</Button>
        <Button variant="contained" color="warning" onClick={onProceed} disabled={submitting}>
          {hasNotes ? t("warningsProceedWithNotes") : t("warningsProceed")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
