"use client";

import { zodResolver } from '@hookform/resolvers/zod';
import { Button, DialogActions, DialogContent, Dialog, DialogTitle } from '@mui/material'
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
import { useEffect, useState } from "react";
import type { ClientConflict, ClientResolution } from "@/types/clientConflict";
import { addBusinessDays } from "@/utils/businessTime";
import BusinessRuleWarningsDialog from "@/components/BusinessRuleWarningsDialog";
import type { Finding } from "@/lib/businessRules/types";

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

    // The voucher guide's warnings (src/lib/businessRules: minimum data, the "canjeable desde" note,
    // Deep Tissue), held until she confirms; the keys she accepted go with every later attempt of the
    // same save (e.g. after resolving a name conflict).
    const [ruleWarnings, setRuleWarnings] = useState<Finding[]>([]);
    const [pendingRules, setPendingRules] = useState<{ data: VoucherSchemaType; resolutions?: Record<string, ClientResolution> } | null>(null);
    const [acceptedWarnings, setAcceptedWarnings] = useState<string[]>([]);

    // Pending submission held while the receptionist resolves a name conflict.
    const [conflicts, setConflicts] = useState<ClientConflict[]>([]);
    const [pendingData, setPendingData] = useState<VoucherSchemaType | null>(null);

    const submit = async (
      data: VoucherSchemaType,
      clientResolutions?: Record<string, ClientResolution>,
      accepted: string[] = acceptedWarnings,
    ) => {
      const result = await handleSubmitCreateVoucher(data, clientResolutions, accepted);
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

    const onResolveConflict = (resolutions: Record<string, ClientResolution>) =>
      guard(() => (pendingData ? submit(pendingData, resolutions) : Promise.resolve()));

    // A new save starts with no warnings accepted.
    const onSubmit = (data: VoucherSchemaType) =>
      guard(() => {
        setAcceptedWarnings([]);
        return submit(data, undefined, []);
      });

    // She read the warnings and goes ahead: save again with their keys (their notes go to the voucher).
    const onAcceptWarnings = () => {
      const keys = ruleWarnings.map((w) => w.key);
      const pending = pendingRules;
      setAcceptedWarnings(keys);
      setRuleWarnings([]);
      setPendingRules(null);
      return guard(() => (pending ? submit(pending.data, pending.resolutions, keys) : Promise.resolve()));
    };

    const onCancel = () => {
        setRuleWarnings([]);
        setPendingRules(null);
        setAcceptedWarnings([]);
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

            <BusinessRuleWarningsDialog
                warnings={ruleWarnings}
                target="voucher"
                submitting={submitting}
                onGoBack={() => { setRuleWarnings([]); setPendingRules(null); }}
                onProceed={onAcceptWarnings}
            />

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