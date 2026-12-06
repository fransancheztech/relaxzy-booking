import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Autocomplete, Box, Chip, CircularProgress, TextField, Typography } from "@mui/material";
import { Control, Controller, FieldValues, Path } from "react-hook-form";
import { formatMoney } from "@/utils/formatMoney";
import { useTranslations } from "next-intl";
import { paymentErrorText } from "@/lib/payments/paymentErrors";
import VoucherInfoTooltip, { type VoucherInfo } from "@/components/VoucherInfoTooltip";
import { isVoucherTooEarly, voucherFirstUsableDay } from "@/lib/vouchers/firstUsableDay";
import { isVoucherExpired } from "@/lib/vouchers/expiry";
import { businessIsoDate, formatBusinessDate } from "@/utils/businessTime";
import { isNewSystemVoucher, voucherUseOutcome } from "@/lib/vouchers/terms";

type PriceList = { name: string; durations: { duration_minutes: number; price: number | null }[] }[];

// The price list of each day asked for, kept while the page is open (it only changes when a price
// is corrected, and the hint is informative).
const priceLists = new Map<string, Promise<PriceList>>();
const priceListOn = (day: string) => {
  if (!priceLists.has(day)) {
    priceLists.set(
      day,
      fetch(`/api/services?date=${day}`)
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => {
          priceLists.delete(day);
          return [];
        }),
    );
  }
  return priceLists.get(day)!;
};

type VoucherOption = VoucherInfo & {
  id: string;
  code: string;
  balance: string | null;
  created_at?: string | null;
};

function getClientName(v: VoucherOption): string {
  const first = v.recipient_name ?? v.buyer_name;
  const last = v.recipient_surname ?? v.buyer_surname;
  return [first, last].filter(Boolean).join(" ");
}

type Props<TFieldValues extends FieldValues> = {
  control: Control<TFieldValues>;
  voucherCodeName: Path<TFieldValues>;
  remainingAmount: number;
  onSetVoucherPayment: (value: string) => void;
  /**
   * The appointment the voucher would pay for. Vouchers can't be used until 7 days after they were
   * sold (see firstUsableDay) nor after they expire: those are flagged in the list and warned about
   * once picked.
   */
  appointmentDate?: Date | null;
  /**
   * The booking's treatment and length: once a voucher is picked, a line says what that massage cost
   * on the voucher's sale day (vouchers keep their old prices) and what is left to pay.
   */
  serviceName?: string | null;
  durationMinutes?: number | string | null;
};

function VoucherPickerField<TFieldValues extends FieldValues>({
  control,
  voucherCodeName,
  remainingAmount,
  onSetVoucherPayment,
  appointmentDate,
  serviceName,
  durationMinutes,
}: Props<TFieldValues>) {
  const t = useTranslations("BookingPayment");
  const tErr = useTranslations("BookingPayment.errors");
  const tv = useTranslations("Vouchers");
  const [options, setOptions] = useState<VoucherOption[]>([]);
  const [loading, setLoading] = useState(false);
  // The picked voucher, kept apart from the search results (which change as she types).
  const [picked, setPicked] = useState<VoucherOption | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchVouchers = useCallback((q: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/vouchers/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        setOptions(data.vouchers ?? []);
      } catch {
        setOptions([]);
      } finally {
        setLoading(false);
      }
    }, 300);
  }, []);

  useEffect(() => {
    fetchVouchers("");
  }, [fetchVouchers]);

  // The list price of the booking's treatment and length on the picked voucher's sale day.
  const minutes = Number(durationMinutes);
  const saleDay = picked?.created_at ? businessIsoDate(picked.created_at) : null;
  const tariffKey = saleDay && serviceName && minutes > 0 ? `${saleDay}|${serviceName}|${minutes}` : null;
  const [saleTariff, setSaleTariff] = useState<{ key: string; price: number | null } | null>(null);
  useEffect(() => {
    if (!tariffKey || !saleDay) return;
    let alive = true;
    priceListOn(saleDay).then((list) => {
      const price =
        list.find((s) => s.name === serviceName)?.durations.find((d) => d.duration_minutes === minutes)?.price ?? null;
      if (alive) setSaleTariff({ key: tariffKey, price });
    });
    return () => {
      alive = false;
    };
  }, [tariffKey, saleDay, serviceName, minutes]);

  return (
    <Controller
      name={voucherCodeName}
      control={control}
      render={({ field, fieldState }) => {
        const selectedOption =
          options.find((o) => o.code === field.value) ?? (picked?.code === field.value ? picked : null);
        const tooEarly =
          selectedOption && appointmentDate && isVoucherTooEarly(selectedOption.created_at, appointmentDate)
            ? selectedOption
            : null;
        const expired =
          selectedOption && appointmentDate && isVoucherExpired(selectedOption.expiration_date, appointmentDate)
            ? selectedOption
            : null;
        // What this voucher pays for this massage, at the prices of its sale day (voucher guide, section 7).
        const tariff =
          picked && picked.code === field.value && picked.balance != null && saleTariff?.key === tariffKey
            ? saleTariff?.price ?? null
            : null;
        const coverage = tariff !== null && picked ? voucherUseOutcome(Number(picked.balance), picked.notes, tariff) : null;

        return (
          <Box>
          <Autocomplete
            options={options}
            value={selectedOption}
            getOptionLabel={(o) => o.code}
            // Results are already filtered server-side (by code, name, phone, email,
            // notes, external ref). Disable MUI's local filter, which would otherwise
            // drop matches whose label (the code) doesn't contain the typed text.
            filterOptions={(x) => x}
            isOptionEqualToValue={(o, v) => o.code === v.code}
            loading={loading}
            clearOnBlur={false}
            // Keep the list anchored below the field: with the result cap removed the
            // popup can be tall, and Popper would otherwise flip it above the input.
            slotProps={{
              popper: {
                placement: "bottom-start",
                modifiers: [{ name: "flip", enabled: false }],
              },
            }}
            onInputChange={(_, value, reason) => {
              if (reason === "input") {
                fetchVouchers(value);
                field.onChange(value);
                if (!value) onSetVoucherPayment("0");
              } else if (reason === "clear") {
                fetchVouchers("");
                field.onChange("");
                setPicked(null);
                onSetVoucherPayment("0");
              }
            }}
            onChange={(_, selected) => {
              if (!selected) {
                field.onChange("");
                setPicked(null);
                onSetVoucherPayment("0");
              } else {
                field.onChange(selected.code);
                setPicked(selected);
                if (selected.balance != null) {
                  const auto = Math.min(Number(selected.balance), remainingAmount);
                  onSetVoucherPayment(auto > 0 ? String(auto) : "0");
                }
              }
            }}
            renderOption={(props, option) => {
              const name = getClientName(option);
              const balance = option.balance != null ? formatMoney(Number(option.balance)) : null;
              // The balance first; the treatment only as what it was bought for, never on its own.
              const purchasedFor =
                option.service_name && option.duration_minutes
                  ? tv("purchasedForInline", { treatment: option.service_name, minutes: option.duration_minutes })
                  : null;
              return (
                <VoucherInfoTooltip key={option.id} info={option}>
                  <Box component="li" {...props} key={option.id}>
                    <Box>
                      <Typography variant="body2" fontWeight={600}>
                        {option.code}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {[balance, purchasedFor, name].filter(Boolean).join(" · ")}
                      </Typography>
                    </Box>
                    {appointmentDate && isVoucherTooEarly(option.created_at, appointmentDate) && (
                      <Chip
                        size="small"
                        color="warning"
                        label={t("voucherUsableFrom", { date: formatBusinessDate(voucherFirstUsableDay(option.created_at)) })}
                        sx={{ ml: "auto", height: 20, fontSize: "0.68rem", fontWeight: 600 }}
                      />
                    )}
                    {appointmentDate && isVoucherExpired(option.expiration_date, appointmentDate) && (
                      <Chip
                        size="small"
                        color="warning"
                        label={t("voucherExpiredOn", { date: formatBusinessDate(option.expiration_date) })}
                        sx={{ ml: "auto", height: 20, fontSize: "0.68rem", fontWeight: 600 }}
                      />
                    )}
                  </Box>
                </VoucherInfoTooltip>
              );
            }}
            renderInput={(params) => (
              <TextField
                {...params}
                inputRef={field.ref}
                onBlur={field.onBlur}
                label={t("voucherCode")}
                size="small"
                fullWidth
                error={!!fieldState.error}
                helperText={paymentErrorText(fieldState.error?.message, (k) => tErr(k as never))}
                slotProps={{
                  input: {
                    ...params.InputProps,
                    endAdornment: (
                      <>
                        {loading && <CircularProgress size={16} />}
                        {params.InputProps.endAdornment}
                      </>
                    ),
                  },
                }}
              />
            )}
          />
          {tooEarly && (
            <Alert severity="warning" sx={{ mt: 1, py: 0, "& .MuiAlert-message": { fontSize: "0.78rem" } }}>
              {t("voucherTooEarly", {
                sold: formatBusinessDate(tooEarly.created_at),
                from: formatBusinessDate(voucherFirstUsableDay(tooEarly.created_at)),
                appointment: formatBusinessDate(appointmentDate),
              })}
            </Alert>
          )}
          {expired && (
            <Alert severity="warning" sx={{ mt: 1, py: 0, "& .MuiAlert-message": { fontSize: "0.78rem" } }}>
              {t("voucherUsedExpired", {
                expired: formatBusinessDate(expired.expiration_date),
                appointment: formatBusinessDate(appointmentDate),
              })}
            </Alert>
          )}
          {coverage && picked && tariff !== null && (
            <Alert severity="info" sx={{ mt: 1, py: 0, "& .MuiAlert-message": { fontSize: "0.78rem" } }}>
              {t("voucherTariff", {
                date: formatBusinessDate(picked.created_at),
                service: serviceName ?? "",
                minutes,
                tariff: formatMoney(tariff),
                discount: coverage.discount ? formatMoney(coverage.discount) : "none",
                price: formatMoney(coverage.bookingPrice),
              })}{" "}
              {coverage.difference > 0
                ? t("voucherPaysDifference", { amount: formatMoney(coverage.difference) })
                : coverage.difference === 0
                  ? t("voucherCoversWhole")
                  : isNewSystemVoucher(picked.created_at)
                    ? t("voucherTooCheap", { balance: formatMoney(Number(picked.balance)) })
                    : t("voucherLeftOver", { amount: formatMoney(-coverage.difference) })}
            </Alert>
          )}
          </Box>
        );
      }}
    />
  );
}

export default VoucherPickerField;
