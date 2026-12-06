"use client";

import handleSubmitUpdateBooking from "@/handlers/handleSubmitUpdateBooking";
import {
  BookingUpdateSchema,
  BookingUpdateSchemaType,
} from "@/schemas/booking.schema";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Button,
  CircularProgress,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from "@mui/material";
import { FormProvider, useForm } from "react-hook-form";
import UpdateBookingFormFields from "./UpdateBookingFormFields";
import SaveIcon from "@mui/icons-material/Save";
import DeleteIcon from "@mui/icons-material/Delete";
import CloseIcon from "@mui/icons-material/Close";
import { useEffect, useState } from "react";
import DialogDeletion from "@/app/bookings/ConfirmDeleteBookingDialog";
import ClientConflictDialog from "./ClientConflictDialog";
import handleDeleteBooking from "@/handlers/handleDeleteBooking";
import { DateTime } from "luxon";
import PayBookingDialog from "./PayBookingDialogForm";
import ManagePaymentsDialog from "@/components/ManagePaymentsDialog";
import { useTranslations } from "next-intl";
import { useBusinessRuleText } from "@/hooks/useBusinessRuleText";
import BusinessRuleWarningsDialog from "@/components/BusinessRuleWarningsDialog";
import type { Finding } from "@/lib/businessRules/types";
import { toast } from "react-toastify";
import { formatMoney } from "@/utils/formatMoney";
import { useRole } from "@/hooks/useRole";
import { useSubmitGuard } from "@/hooks/useSubmitGuard";
import type { ClientConflict, ClientResolution } from "@/types/clientConflict";

type Props = {
  open: boolean;
  onClose: () => void;
  bookingId: string;
  // Hard, role-independent read-only. Used when the booking is opened from a context that
  // must never allow edits (e.g. a client's history), so nobody — not even admins — can
  // modify a booking from there. Booking edits stay in their own workflows.
  readOnly?: boolean;
};

export const defaultValuesUpdateBookingForm: Partial<BookingUpdateSchemaType> =
  {
    client_picked_id: "",
    client_name: "",
    client_surname: "",
    client_phone: "",
    client_email: "",
    start_time: null,
    duration: undefined,
    service_name: "",
    therapist_id: "",
    therapist_requested: false,
    notes: "",
    price: undefined,
    status: "",
  };

const UpdateBookingDialogForm = ({ open, onClose, bookingId, readOnly = false }: Props) => {
  const t = useTranslations("BookingForm");
  const tCommon = useTranslations("Common");
  // Messages for saves the business rules refuse (src/lib/businessRules).
  const ruleText = useBusinessRuleText();
  const { isTherapist } = useRole();
  // View-only when the role is therapist OR the caller forced read-only.
  const viewOnly = isTherapist || readOnly;

  const [isConfirmDeleteDialogOpen, setIsConfirmDeleteDialogOpen] =
    useState(false);
  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false);
  const [isManagePaymentsDialogOpen, setIsManagePaymentsDialogOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const { submitting, guard } = useSubmitGuard();
  const [paymentSummary, setPaymentSummary] = useState({
    totalPrice: 0,
    paidCash: 0,
    paidCard: 0,
    paidVoucher: 0,
    totalPaid: 0,
    remainingBalance: 0,
  });
  const [loadedClient, setLoadedClient] = useState<{ id: string; notes: string | null } | null>(null);
  const [bookingGroupId, setBookingGroupId] = useState<string | null>(null);

  const methods = useForm<BookingUpdateSchemaType>({
    resolver: zodResolver(BookingUpdateSchema),
    defaultValues: defaultValuesUpdateBookingForm,
  });

  const price = methods.watch("price");

  const reloadPaymentsSummary = async () => {
    if (!bookingId) return;

    setLoading(true);
    try {
      const res = await fetch(`/api/bookings/${bookingId}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Failed to fetch booking");

      const booking = await res.json();

      const totalPrice = Number(booking.price ?? 0);
      const paidCash = Number(booking.paidCash ?? 0);
      const paidCard = Number(booking.paidCard ?? 0);
      const paidVoucher = Number(booking.paidVoucher ?? 0);
      const totalPaid = paidCash + paidCard + paidVoucher;
      const remainingBalance = totalPrice - totalPaid;

      setPaymentSummary({
        totalPrice,
        paidCash,
        paidCard,
        paidVoucher,
        totalPaid,
        remainingBalance,
      });
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !bookingId) return;

    const loadBooking = async () => {
      try {
        methods.reset(defaultValuesUpdateBookingForm);
        setLoading(true);
        const res = await fetch(`/api/bookings/${bookingId}`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Failed to load booking");
        const data = await res.json();

        const start = data.start_time
          ? DateTime.fromISO(data.start_time)
          : null;

        const end = data.end_time ? DateTime.fromISO(data.end_time) : null;

        methods.reset({
          // The booking's current client: re-saving (or adding a phone/email she lacked) keeps
          // the booking on it instead of creating a duplicate.
          client_picked_id: data.client?.id ?? "",
          client_name: data.client?.name ?? "",
          client_surname: data.client?.surname ?? "",
          client_email: data.client?.email ?? "",
          client_phone: data.client?.phone ?? "",
          start_time: data.start_time ? new Date(data.start_time) : null,
          duration: start && end ? end.diff(start, "minutes").minutes : 0,
          service_name: data.services_names?.name ?? "",
          therapist_id: data.therapist?.id ?? "",
          therapist_requested: !!data.therapist_requested,
          notes: data.notes ?? "",
          price: data.price ?? undefined,
          status: data.status,
        });
        setLoadedClient(data.client?.id ? { id: data.client.id, notes: data.client.notes ?? null } : null);
        setBookingGroupId(data.booking_group_id ?? null);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    loadBooking();
  }, [open, bookingId]);

  useEffect(() => {
    if (isPaymentDialogOpen) return;
    reloadPaymentsSummary();
  }, [isPaymentDialogOpen, bookingId]);

  // Re-read the booking's group after add/remove so the group section reflects it.
  const refreshGroupId = async () => {
    if (!bookingId) return;
    try {
      const res = await fetch(`/api/bookings/${bookingId}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setBookingGroupId(data.booking_group_id ?? null);
    } catch (err) {
      console.error(err);
    }
  };

  // Refresh this tab's calendar and bookings list. Payment writes don't touch the bookings table,
  // so the SSE stream doesn't fire for them; and for booking saves/deletes the tab that made the
  // change shouldn't depend on the stream either — it refreshes itself straight away.
  const broadcastBookingChange = () => {
    window.dispatchEvent(new CustomEvent("refreshCalendarData"));
    window.dispatchEvent(new CustomEvent("refreshBookingsData"));
  };

  // Pending submission held while the receptionist resolves a name conflict.
  const [conflicts, setConflicts] = useState<ClientConflict[]>([]);
  const [pendingData, setPendingData] = useState<BookingUpdateSchemaType | null>(null);

  // Business-rule warnings (src/lib/businessRules) held until she confirms; the keys she accepted
  // go with every later attempt of the same save (e.g. after resolving a name conflict).
  const [ruleWarnings, setRuleWarnings] = useState<Finding[]>([]);
  const [pendingRules, setPendingRules] = useState<{ data: BookingUpdateSchemaType; resolution?: ClientResolution } | null>(null);
  const [acceptedWarnings, setAcceptedWarnings] = useState<string[]>([]);

  const submit = async (
    data: BookingUpdateSchemaType,
    clientResolution?: ClientResolution,
    accepted: string[] = acceptedWarnings,
  ) => {
    if (!bookingId) return;

    const normalizedData = {
      ...data,
      client_email: data.client_email?.trim() || undefined,
    };

    const result = await handleSubmitUpdateBooking(
      { ...normalizedData, id: bookingId },
      clientResolution,
      ruleText,
      accepted,
    );

    if (result.status === "ok") {
      setConflicts([]);
      setPendingData(null);
      setAcceptedWarnings([]);
      methods.reset();
      reloadPaymentsSummary();
      broadcastBookingChange();
      onClose();
      return;
    }
    if (result.status === "warnings") {
      setPendingRules({ data, resolution: clientResolution });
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

  const onSubmit = (data: BookingUpdateSchemaType) => {
    if (viewOnly) return; // never persist from a read-only context
    // A new save starts with no warnings accepted.
    setAcceptedWarnings([]);
    return guard(() => submit(data, undefined, []));
  };

  // She read the warnings and goes ahead: save again with their keys, so their notes are added.
  const onAcceptWarnings = () => {
    const keys = ruleWarnings.map((w) => w.key);
    const pending = pendingRules;
    setAcceptedWarnings(keys);
    setRuleWarnings([]);
    setPendingRules(null);
    return guard(() => (pending ? submit(pending.data, pending.resolution, keys) : Promise.resolve()));
  };

  // Edit only ever resolves the primary client.
  const onResolveConflict = (resolutions: Record<string, ClientResolution>) =>
    guard(() => (pendingData ? submit(pendingData, resolutions["primary"]) : Promise.resolve()));

  const onCancel = () => {
    setConflicts([]);
    setPendingData(null);
    setRuleWarnings([]);
    setPendingRules(null);
    setAcceptedWarnings([]);
    methods.reset();
    onClose();
  };

  const handleDelete = async () => {
    const result = await handleDeleteBooking(bookingId);

    if (result.status !== "ok") {
      // Previously this closed the booking dialog regardless of the outcome, so a blocked
      // deletion looked like it had worked until the red toast appeared. Keep the booking open
      // so the receptionist can act on the reason without reopening it.
      // Deleting checks the SAVED status. If she changed the status in the form but didn't save,
      // "change its status first" would read as wrong — she just did. Say what's missing instead.
      // (The server says it's completed; if the form shows another status, that change isn't saved.)
      const unsavedStatusChange = methods.getValues("status") !== "completed";
      toast.error(
        result.status === "completed"
          ? unsavedStatusChange ? t("deleteBlockedCompletedUnsaved") : t("deleteBlockedCompleted")
          : result.status === "has_payments"
            ? t("deleteBlockedPayments", { amount: formatMoney(result.amount) })
            : result.status === "has_voucher_uses"
              ? t("deleteBlockedVoucher", { amount: formatMoney(result.amount) })
              : t("deleteError"),
      );
      setIsConfirmDeleteDialogOpen(false);
      return;
    }

    toast.success(t("deleteSuccess"));
    methods.reset();
    setIsConfirmDeleteDialogOpen(false);
    broadcastBookingChange();
    onClose();
  };

  const onPaymentSuccess = () => {
    reloadPaymentsSummary();
    broadcastBookingChange();
  };

  const onPaymentChanged = () => {
    reloadPaymentsSummary();
    broadcastBookingChange();
  };

  return (
    <>
      <Dialog open={open} onClose={onCancel} maxWidth="md" fullWidth>
        <DialogTitle>{t("updateBooking")}</DialogTitle>
        <FormProvider {...methods}>
          <form onSubmit={methods.handleSubmit(onSubmit)} noValidate>
            <DialogContent
              sx={{
                overflowY: "hidden",
                opacity: loading ? 0.5 : 1,
                pointerEvents: loading ? "none" : "auto",
                ...(viewOnly && {
                  "& .MuiInputBase-input.Mui-disabled": { WebkitTextFillColor: "rgba(0,0,0,0.87)" },
                  "& .MuiSelect-select.Mui-disabled": { WebkitTextFillColor: "rgba(0,0,0,0.87)" },
                  "& .MuiInputLabel-root.Mui-disabled": { color: "rgba(0,0,0,0.6)" },
                }),
              }}
            >
              <UpdateBookingFormFields
                bookingId={bookingId}
                setIsPaymentDialogOpen={setIsPaymentDialogOpen}
                setIsManagePaymentsDialogOpen={setIsManagePaymentsDialogOpen}
                paymentSummary={paymentSummary}
                readOnly={viewOnly}
                loadedClient={loadedClient}
                bookingGroupId={bookingGroupId}
                onGroupChanged={refreshGroupId}
              />
            </DialogContent>
            <DialogActions
              sx={{ display: "flex", justifyContent: "space-between" }}
            >
              {!viewOnly && (
                <Button
                  startIcon={<DeleteIcon />}
                  color="error"
                  variant="outlined"
                  onClick={() => setIsConfirmDeleteDialogOpen(true)}
                  disabled={submitting}
                >
                  {tCommon("delete")}
                </Button>
              )}
              <Container sx={{ display: "flex", justifyContent: "flex-end" }}>
                <Button startIcon={<CloseIcon />} onClick={onCancel} disabled={submitting}>
                  {tCommon("cancel")}
                </Button>
                {!viewOnly && (
                  <Button startIcon={<SaveIcon />} color="success" type="submit" disabled={submitting}>
                    {tCommon("saveChanges")}
                  </Button>
                )}
              </Container>
            </DialogActions>
          </form>
        </FormProvider>
        {loading && (
          <div
            style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
            }}
          >
            <CircularProgress />
          </div>
        )}
      </Dialog>
      <PayBookingDialog
        open={isPaymentDialogOpen}
        onClose={() => setIsPaymentDialogOpen(false)}
        bookingId={bookingId}
        price={price ?? 0}
        paidCash={paymentSummary.paidCash}
        paidCard={paymentSummary.paidCard}
        paidVoucher={paymentSummary.paidVoucher}
        onPaymentSuccess={onPaymentSuccess}
        appointmentDate={methods.watch("start_time")}
        serviceName={methods.watch("service_name")}
        durationMinutes={methods.watch("duration")}
      />

      <ManagePaymentsDialog
        open={isManagePaymentsDialogOpen}
        onClose={() => setIsManagePaymentsDialogOpen(false)}
        bookingId={bookingId}
        onPaymentChanged={onPaymentChanged}
      />

      <DialogDeletion
        confirmDeleteOpen={isConfirmDeleteDialogOpen}
        setConfirmDeleteOpen={setIsConfirmDeleteDialogOpen}
        handleDelete={handleDelete}
        clientName={[methods.watch("client_name"), methods.watch("client_surname")].filter(Boolean).join(" ")}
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
    </>
  );
};

export default UpdateBookingDialogForm;
