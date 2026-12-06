import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Autocomplete, Box, Chip, CircularProgress, TextField, Typography } from "@mui/material";
import { Control, Controller, FieldValues, Path } from "react-hook-form";
import { formatMoney } from "@/utils/formatMoney";
import { useTranslations } from "next-intl";
import { paymentErrorText } from "@/lib/payments/paymentErrors";
import VoucherInfoTooltip, { type VoucherInfo } from "@/components/VoucherInfoTooltip";
import { isVoucherTooEarly, voucherFirstUsableDay } from "@/lib/vouchers/firstUsableDay";
import { isVoucherExpired } from "@/lib/vouchers/expiry";
import { formatBusinessDate } from "@/utils/businessTime";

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
};

function VoucherPickerField<TFieldValues extends FieldValues>({
  control,
  voucherCodeName,
  remainingAmount,
  onSetVoucherPayment,
  appointmentDate,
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
          </Box>
        );
      }}
    />
  );
}

export default VoucherPickerField;
