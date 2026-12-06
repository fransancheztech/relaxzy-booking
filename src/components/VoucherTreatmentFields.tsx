"use client";

import { useEffect, useState } from "react";
import { FormControl, FormHelperText, Grid, InputLabel, MenuItem, Select, Typography } from "@mui/material";
import { useTranslations } from "next-intl";
import { businessIsoDate, formatBusinessDate } from "@/utils/businessTime";
import { formatMoney } from "@/utils/formatMoney";
import { isExcludedService } from "@/lib/vouchers/terms";

type CatalogService = {
  id: string;
  name: string;
  durations: { duration_minutes: number; price: number | null }[];
};

export type VoucherTreatment = { serviceId: string | null; durationMinutes: number | null };

type Props = VoucherTreatment & {
  onChange: (next: VoucherTreatment) => void;
  /** The voucher's sale date: the tariff shown is that day's (vouchers keep their old prices). */
  saleDate: Date | null | undefined;
  /** Name of the saved treatment, in case it's no longer offered. */
  savedServiceName?: string | null;
  errors?: { service?: string; duration?: string };
};

/**
 * What a voucher was bought for: treatment and duration, optional and always together
 * (plans/2026-12-06-booking-rule-guardrails.md, section 4). Only a record: the voucher is worth its
 * balance. Deep Tissue isn't offered: no voucher is sold for it (voucher guide, section 1). Renders
 * Grid items, for a parent Grid container.
 */
export default function VoucherTreatmentFields({
  serviceId,
  durationMinutes,
  onChange,
  saleDate,
  savedServiceName,
  errors,
}: Props) {
  const t = useTranslations("Vouchers");
  const day = businessIsoDate(saleDate ?? new Date());
  const [services, setServices] = useState<CatalogService[]>([]);

  // The price list of the sale day.
  useEffect(() => {
    if (!day) return;
    const controller = new AbortController();
    fetch(`/api/services?date=${day}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((data: CatalogService[]) => setServices(Array.isArray(data) ? data : []))
      .catch(() => {});
    return () => controller.abort();
  }, [day]);

  const service = services.find((s) => s.id === serviceId);
  // The treatments a voucher can be bought for; a saved one that isn't (any more) still shows.
  const offered = services.filter((s) => !isExcludedService(s.name));
  const savedNotOffered = !!serviceId && services.length > 0 && !offered.some((s) => s.id === serviceId);
  const durations = service?.durations.map((d) => d.duration_minutes) ?? [];
  // A saved value that is no longer offered still shows, so the select never goes blank.
  if (durationMinutes && !durations.includes(durationMinutes)) durations.push(durationMinutes);
  const tariff = service?.durations.find((d) => d.duration_minutes === durationMinutes)?.price ?? null;

  const pickService = (id: string) => {
    if (!id) return onChange({ serviceId: null, durationMinutes: null });
    const next = services.find((s) => s.id === id);
    const offered = next?.durations.map((d) => d.duration_minutes) ?? [];
    onChange({
      serviceId: id,
      // Keep the duration when the new treatment offers it; with a single duration, pick it.
      durationMinutes: durationMinutes && offered.includes(durationMinutes) ? durationMinutes : offered.length === 1 ? offered[0] : null,
    });
  };

  return (
    <>
      <Grid size={4}>
        <FormControl fullWidth size="small" error={!!errors?.service}>
          <InputLabel>{t("treatment")}</InputLabel>
          <Select
            label={t("treatment")}
            value={serviceId ?? ""}
            onChange={(e) => pickService(String(e.target.value))}
          >
            <MenuItem value="">
              <em>{t("notSpecified")}</em>
            </MenuItem>
            {offered.map((s) => (
              <MenuItem key={s.id} value={s.id}>{s.name}</MenuItem>
            ))}
            {savedNotOffered && (
              <MenuItem value={serviceId!}>{service?.name ?? savedServiceName ?? "?"}</MenuItem>
            )}
          </Select>
          {errors?.service && <FormHelperText>{errors.service}</FormHelperText>}
        </FormControl>
      </Grid>
      <Grid size={4}>
        <FormControl fullWidth size="small" error={!!errors?.duration} disabled={!serviceId}>
          <InputLabel>{t("duration")}</InputLabel>
          <Select
            label={t("duration")}
            value={durationMinutes ?? ""}
            onChange={(e) => {
              const v = String(e.target.value);
              onChange({ serviceId: serviceId ?? null, durationMinutes: v === "" ? null : Number(v) });
            }}
          >
            <MenuItem value="">
              <em>{t("notSpecified")}</em>
            </MenuItem>
            {durations.map((m) => (
              <MenuItem key={m} value={m}>{m} min</MenuItem>
            ))}
          </Select>
          {errors?.duration && <FormHelperText>{errors.duration}</FormHelperText>}
        </FormControl>
      </Grid>
      <Grid size={4} sx={{ display: "flex", alignItems: "center" }}>
        {tariff !== null && (
          <Typography variant="caption" color="text.secondary">
            {t("tariffPrice", { date: formatBusinessDate(saleDate ?? new Date()), price: formatMoney(tariff) })}
          </Typography>
        )}
      </Grid>
      <Grid size={12}>
        <Typography variant="caption" color="text.secondary">{t("purchasedForHelp")}</Typography>
      </Grid>
    </>
  );
}
