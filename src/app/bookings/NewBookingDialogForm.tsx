"use client";

import { BookingSchema, BookingSchemaType } from "@/schemas/booking.schema";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Tooltip,
} from "@mui/material";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { FormProvider, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import handleSubmitCreateBooking from "@/handlers/handleSubmitCreateBooking";
import NewBookingFormFields from "./NewBookingFormFields";
import ClientConflictDialog from "./ClientConflictDialog";
import AddCircleIcon from "@mui/icons-material/AddCircle";
import CloseIcon from "@mui/icons-material/Close";
import { roundToNearestMinutes } from "date-fns";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useBusinessRuleText } from "@/hooks/useBusinessRuleText";
import BusinessRuleWarningsDialog from "@/components/BusinessRuleWarningsDialog";
import type { Finding } from "@/lib/businessRules/types";
import { toast } from "react-toastify";
import { useSubmitGuard } from "@/hooks/useSubmitGuard";
import type { ClientConflict, ClientResolution } from "@/types/clientConflict";
import { paymentErrorText } from "@/lib/payments/paymentErrors";
import VoucherUseConfirmDialog from "@/components/VoucherUseConfirmDialog";
import { findVoucherUseWarnings, type VoucherUseWarning } from "@/lib/vouchers/useWarnings";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Start time to open with (see src/lib/bookings/defaultStart.ts); now rounded to 5 minutes if absent. */
  defaultStart?: Date;
  /** Therapist to preselect, e.g. the column of the calendar slot that was clicked. */
  defaultTherapistId?: string;
};

const NewBookingDialogForm = ({ open, onClose, defaultStart, defaultTherapistId }: Props) => {
  const t = useTranslations("BookingForm");
  const tCommon = useTranslations("Common");
  // Messages for saves the business rules refuse (src/lib/businessRules).
  const ruleText = useBusinessRuleText();
  const tPayErr = useTranslations("BookingPayment.errors");

  // The booking is already created by the time a payment fails, so this surfaces the
  // route's error code in the receptionist's language rather than swallowing it.
  const reportPaymentError = (code: string | undefined) =>
    toast.error(
      paymentErrorText(code, (k) => tPayErr(k as never)) ?? tPayErr("PAYMENT_FAILED"),
    );

  const defaultValues = {
    client_picked_id: "",
    client_name: "",
    client_surname: "",
    client_phone: "",
    client_email: "",
    start_time: defaultStart ?? roundToNearestMinutes(new Date(), { nearestTo: 5 }),
    duration: undefined,
    service_name: "",
    therapist_id: defaultTherapistId ?? "",
    therapist_requested: false,
    notes: "",
    price: undefined,
    companions: [],
  };

  const methods = useForm<BookingSchemaType>({
    resolver: zodResolver(BookingSchema),
    defaultValues,
  });

  const { submitting, guard } = useSubmitGuard();

  // Pending submission held while the receptionist resolves a name conflict.
  const [conflicts, setConflicts] = useState<ClientConflict[]>([]);
  const [pendingData, setPendingData] = useState<BookingSchemaType | null>(null);

  // Business-rule warnings (src/lib/businessRules) held until she confirms; the keys she accepted
  // go with every later attempt of the same save (e.g. after resolving a name conflict).
  const [ruleWarnings, setRuleWarnings] = useState<Finding[]>([]);
  const [pendingRules, setPendingRules] = useState<{ data: BookingSchemaType; resolutions?: Record<string, ClientResolution> } | null>(null);
  const [acceptedWarnings, setAcceptedWarnings] = useState<string[]>([]);

  const submit = async (
    data: BookingSchemaType,
    clientResolutions?: Record<string, ClientResolution>,
    accepted: string[] = acceptedWarnings,
  ) => {
    const normalizedData = {
      ...data,
      client_email: data.client_email?.trim() || undefined,
    };
    const result = await handleSubmitCreateBooking(
      normalizedData,
      clientResolutions,
      reportPaymentError,
      ruleText,
      accepted,
    );

    if (result.status === "ok") {
      setConflicts([]);
      setPendingData(null);
      setAcceptedWarnings([]);
      methods.reset();
      onClose();
      return;
    }
    if (result.status === "warnings") {
      setPendingRules({ data, resolutions: clientResolutions });
      setRuleWarnings(result.warnings);
      return;
    }
    if (result.status === "conflict") {
      setPendingData(data);
      setConflicts(result.conflicts);
      return;
    }
    if (result.status === "contact_taken") {
      // Name the field and the owner so she can fix the actual value, not guess which one.
      const msg = result.name
        ? result.field === "email"
          ? t("conflictContactTakenEmail", { name: result.name })
          : result.field === "phone"
            ? t("conflictContactTakenPhone", { name: result.name })
            : t("conflictContactTaken")
        : t("conflictContactTaken");
      toast.error(msg);
      return;
    }
    // "error" — already surfaced by the handler; keep the form open.
  };

  // A voucher used before its first permitted day (7-day rule) or after its expiry: hold the booking until she confirms.
  const [voucherWarnings, setVoucherWarnings] = useState<VoucherUseWarning[]>([]);
  const [pendingVoucherUse, setPendingVoucherUse] = useState<BookingSchemaType | null>(null);

  const onSubmit = (data: BookingSchemaType) =>
    guard(async () => {
      const appointment = data.start_time ?? null;
      const entries = [
        ...(Number(data.voucherPayment ?? 0) > 0 ? [{ code: data.voucherCode, appointment }] : []),
        ...(data.companions ?? [])
          .filter((c) => Number(c.voucherPayment ?? 0) > 0)
          .map((c) => ({ code: c.voucherCode, appointment })),
      ];
      if (entries.length > 0) {
        const warnings = await findVoucherUseWarnings(entries);
        if (warnings.length > 0) {
          setPendingVoucherUse(data);
          setVoucherWarnings(warnings);
          return;
        }
      }
      // A new save starts with no warnings accepted.
      setAcceptedWarnings([]);
      await submit(data, undefined, []);
    });

  // She read the warnings and goes ahead: save again with their keys, so their notes are added.
  const onAcceptWarnings = () => {
    const keys = ruleWarnings.map((w) => w.key);
    const pending = pendingRules;
    setAcceptedWarnings(keys);
    setRuleWarnings([]);
    setPendingRules(null);
    return guard(() => (pending ? submit(pending.data, pending.resolutions, keys) : Promise.resolve()));
  };

  const confirmVoucherUse = () =>
    guard(async () => {
      const data = pendingVoucherUse;
      setVoucherWarnings([]);
      setPendingVoucherUse(null);
      setAcceptedWarnings([]);
      if (data) await submit(data, undefined, []);
    });

  const onResolveConflict = (resolutions: Record<string, ClientResolution>) =>
    guard(() => pendingData ? submit(pendingData, resolutions) : Promise.resolve());

  const onCancel = () => {
    setConflicts([]);
    setPendingData(null);
    setRuleWarnings([]);
    setPendingRules(null);
    setAcceptedWarnings([]);
    methods.reset(defaultValues);
    onClose();
  };

  useEffect(() => {
    methods.reset(defaultValues);
  }, [open]);

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      maxWidth="md"
      fullWidth
      sx={{
        "& .MuiDialog-container": {
          alignItems: "flex-start",
        },
        "& .MuiDialog-paper": {
          marginTop: "2rem",
        },
      }}
    >
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        {t("addBooking")}
        <Tooltip title={t("tooltipInfo")} arrow placement="right">
          <IconButton size="small" sx={{ color: "info.main" }}>
            <InfoOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </DialogTitle>
      <FormProvider {...methods}>
        <form onSubmit={methods.handleSubmit(onSubmit)} noValidate>
          <DialogContent>
            <NewBookingFormFields key={String(open)} />
          </DialogContent>
          <DialogActions>
            <Button onClick={onCancel} startIcon={<CloseIcon />} disabled={submitting}>
              {tCommon("cancel")}
            </Button>
            <Button type="submit" color="success" startIcon={<AddCircleIcon />} disabled={submitting}>
              {t("addBooking")}
            </Button>
          </DialogActions>
        </form>
      </FormProvider>

      <VoucherUseConfirmDialog
        warnings={voucherWarnings}
        submitting={submitting}
        onGoBack={() => { setVoucherWarnings([]); setPendingVoucherUse(null); }}
        onProceed={confirmVoucherUse}
      />

      <ClientConflictDialog
        open={conflicts.length > 0}
        conflicts={conflicts}
        submitting={submitting}
        onCancel={() => setConflicts([])}
        onResolve={onResolveConflict}
      />

      <BusinessRuleWarningsDialog
        warnings={ruleWarnings}
        submitting={submitting}
        onGoBack={() => { setRuleWarnings([]); setPendingRules(null); }}
        onProceed={onAcceptWarnings}
      />
    </Dialog>
  );
};

export default NewBookingDialogForm;
