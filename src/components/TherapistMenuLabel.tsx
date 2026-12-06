"use client";

import { Box, Typography } from "@mui/material";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import { useTranslations } from "next-intl";
import { formatHours } from "@/utils/formatHours";
import type { TherapistHint } from "@/lib/businessRules/types";

/**
 * A therapist in a booking form's dropdown, with her hours booked that day and a warning sign when
 * choosing her would break a rule (src/lib/businessRules): "busy" when she has another booking at
 * that time (the save would be refused), ⚠ when it would raise warnings.
 */
export default function TherapistMenuLabel({ name, hint }: { name: string; hint?: TherapistHint }) {
  const t = useTranslations("BusinessRules");
  if (!hint) return <>{name}</>;
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, width: "100%" }}>
      <span>{name}</span>
      <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: "auto" }}>
        {t("hintDayHours", { hours: hint.dayMinutes ? formatHours(hint.dayMinutes / 60) : "0h" })}
      </Typography>
      {hint.busy ? (
        <Typography component="span" variant="caption" color="error.main" sx={{ fontWeight: 600 }}>
          {t("hintBusy")}
        </Typography>
      ) : hint.warnings.length > 0 ? (
        <WarningAmberIcon fontSize="small" color="warning" titleAccess={t("hintWarnings", { count: hint.warnings.length })} />
      ) : null}
    </Box>
  );
}
