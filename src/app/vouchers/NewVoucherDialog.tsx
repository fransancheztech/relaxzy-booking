"use client";

import { zodResolver } from '@hookform/resolvers/zod';
import { Button, DialogActions, DialogContent, DialogContentText, Dialog, DialogTitle } from '@mui/material'
import { FormProvider, useForm } from 'react-hook-form'
import { VoucherSchemaInput, VoucherSchemaType } from '@/schemas/voucher.schema'
import { VoucherSchema } from '@/schemas/voucher.schema'
import handleSubmitCreateVoucher from '@/handlers/handleSubmitCreateVoucher';
import AddCircleIcon from "@mui/icons-material/AddCircle";
import CloseIcon from "@mui/icons-material/Close";
import NewVoucherFormFields from './NewVoucherFormFields';
import ClientConflictDialog from '@/app/bookings/ClientConflictDialog';
import { useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { useSubmitGuard } from "@/hooks/useSubmitGuard";
import { useEffect, useRef, useState } from "react";
import type { ClientConflict, ClientResolution } from "@/types/clientConflict";
import { addBusinessDays } from "@/utils/businessTime";

/**
 * A voucher is missing contact info only when there is no phone or email saved
 * anywhere on it — neither on the buyer nor on the recipient. A single contact on
 * either party is enough to reach the voucher, so that case does not warn.
 */
function isContactMissing(data: VoucherSchemaType): boolean {
    const hasAnyContact = !!(
        data.buyer_phone?.trim() ||
        data.buyer_email?.trim() ||
        data.recipient_phone?.trim() ||
        data.recipient_email?.trim()
    );
    return !hasAnyContact;
}

type Props = {
    open: boolean;
    onClose: () => void;
};

const NewVoucherDialog = ({ open, onClose }: Props) => {
    const t = useTranslations("Vouchers");
    const tCommon = useTranslations("Common");
    const defaultValues: VoucherSchemaInput = {
        buyer_picked_id: "",
        recipient_picked_id: "",
        recipient_name: "",
        recipient_surname: "",
        recipient_phone: "",
        recipient_email: "",
        buyer_name: "",
        buyer_surname: "",
        buyer_phone: "",
        buyer_email: "",
        initial_balance: "",
        // Deliberately empty: the receptionist picks Cash or Card (the form requires it).
        payment_method: undefined as unknown as VoucherSchemaInput["payment_method"],
        notes: "",
        source: "physical",
        external_reference: "",
        service_id: "",
        duration_minutes: undefined,
        // Default expiry: exactly 180 days from the (sale) created_at date. Recomputed
        // reactively in the form when created_at changes, unless the receptionist overrides it.
        expiration_date: addBusinessDays(new Date(), 180)!,
        created_at: new Date(),
    };

    const methods = useForm<VoucherSchemaInput, any, VoucherSchemaType>({
        resolver: zodResolver(VoucherSchema),
        defaultValues,
    });

    // Re-seed the sale date every time the dialog opens. `useForm` captures defaultValues only
    // once, at mount — i.e. when the Vouchers page was navigated to — so without this a browser
    // left open past midnight defaults "Created at" to yesterday, which silently produces the
    // wrong voucher code prefix (V-ddmmyy-N) and a 180-day expiry counted from the wrong day.
    useEffect(() => {
        if (!open) return;
        methods.reset(defaultValues);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const { submitting, guard } = useSubmitGuard();

    const [confirmOpen, setConfirmOpen] = useState(false);
    const pendingDataRef = useRef<VoucherSchemaType | null>(null);

    // Pending submission held while the receptionist resolves a name conflict.
    const [conflicts, setConflicts] = useState<ClientConflict[]>([]);
    const [pendingData, setPendingData] = useState<VoucherSchemaType | null>(null);

    const submit = async (
      data: VoucherSchemaType,
      clientResolutions?: Record<string, ClientResolution>,
    ) => {
      const result = await handleSubmitCreateVoucher(data, clientResolutions);
      if (result.status === "ok") {
        setConflicts([]);
        setPendingData(null);
        methods.reset();
        onClose();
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
            ? t("contactTakenEmail", { name: result.name })
            : result.field === "phone"
              ? t("contactTakenPhone", { name: result.name })
              : t("contactTaken")
          : t("contactTaken");
        toast.error(msg);
        return;
      }
      // "error" — already surfaced by the handler.
    };

    const createVoucher = (data: VoucherSchemaType) => guard(() => submit(data));

    const onResolveConflict = (resolutions: Record<string, ClientResolution>) =>
      guard(() => (pendingData ? submit(pendingData, resolutions) : Promise.resolve()));

    const onSubmit = (data: VoucherSchemaType) => {
        // Contact info isn't enforced, but warn before creating a voucher without it.
        if (isContactMissing(data)) {
            pendingDataRef.current = data;
            setConfirmOpen(true);
            return;
        }
        return createVoucher(data);
    };

    const handleConfirmProceed = () => {
        setConfirmOpen(false);
        const data = pendingDataRef.current;
        pendingDataRef.current = null;
        if (data) createVoucher(data);
    };

    const handleConfirmCancel = () => {
        setConfirmOpen(false);
        pendingDataRef.current = null;
    };

    const onCancel = () => {
        methods.reset(defaultValues);
        onClose();
      };

    return (
        <Dialog
            open={open}
            onClose={onCancel}
            maxWidth="md"
            fullWidth
            sx={{
                "& .MuiDialog-container": {
                    alignItems: "flex-start", // 👈 aligns dialog to top instead of center
                },
                "& .MuiDialog-paper": {
                    marginTop: "2rem", // 👈 add some spacing from top
                },
            }}
        >
            <DialogTitle>{t("newVoucher")}</DialogTitle>
            <FormProvider {...methods}>
                <form onSubmit={methods.handleSubmit(onSubmit)} noValidate>
                    <DialogContent>
                        <NewVoucherFormFields />
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={onCancel} startIcon={<CloseIcon />} disabled={submitting}>
                            {tCommon("cancel")}
                        </Button>
                        <Button type="submit" color="success" startIcon={<AddCircleIcon />} disabled={submitting}>
                            {t("createVoucher")}
                        </Button>
                    </DialogActions>
                </form>
            </FormProvider>

            <Dialog open={confirmOpen} onClose={handleConfirmCancel} maxWidth="xs" fullWidth>
                <DialogTitle>{t("noContactConfirmTitle")}</DialogTitle>
                <DialogContent>
                    <DialogContentText>{t("noContactConfirmMessage")}</DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={handleConfirmCancel} disabled={submitting}>
                        {tCommon("cancel")}
                    </Button>
                    <Button
                        onClick={handleConfirmProceed}
                        color="warning"
                        variant="contained"
                        disabled={submitting}
                    >
                        {t("noContactConfirmProceed")}
                    </Button>
                </DialogActions>
            </Dialog>

            <ClientConflictDialog
                open={conflicts.length > 0}
                conflicts={conflicts}
                submitting={submitting}
                onCancel={() => setConflicts([])}
                onResolve={onResolveConflict}
            />
        </Dialog>
    )
}

export default NewVoucherDialog