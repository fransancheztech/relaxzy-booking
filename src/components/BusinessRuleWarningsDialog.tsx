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
  /** What is being saved, and where the notes go: a booking (default) or a voucher. */
  target?: "booking" | "voucher";
};

/**
 * The rules a save would break (src/lib/businessRules), before saving. Each warning says what is
 * broken, what the guideline allows, and the exact line that will be added to the booking's (or the
 * voucher's) notes if she goes ahead, so nothing is written without her seeing it first.
 */
export default function BusinessRuleWarningsDialog({ warnings, onGoBack, onProceed, submitting, target = "booking" }: Props) {
  const t = useTranslations("BusinessRules");
  const warningText = useBusinessRuleWarningText();
  const hasNotes = warnings.some((w) => w.note);
  // Which guideline the warnings come from: the booking rules, the voucher guide, or both.
  const fromVoucherGuide = warnings.some((w) => w.ruleId.startsWith("voucher"));
  const fromBookingRules = warnings.some((w) => !w.ruleId.startsWith("voucher"));
  const guides = fromVoucherGuide && fromBookingRules ? "both" : fromVoucherGuide ? "vouchers" : "bookings";

  return (
    <Dialog open={warnings.length > 0} onClose={submitting ? undefined : onGoBack} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <WarningAmberIcon color="warning" />
        {t("warningsTitle", { count: warnings.length, target })}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 1.5 }}>{t("warningsIntro", { guides })}</Typography>
        {warnings.map((w) => (
          <Alert key={w.key} severity="warning" sx={{ mb: 1 }}>
            <Typography variant="body2">{warningText(w)}</Typography>
            {w.note && (
              <Box sx={{ mt: 0.75 }}>
                <Typography variant="caption" color="text.secondary">{t("warningsNote", { target })}</Typography>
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
