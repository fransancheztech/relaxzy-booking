"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import NextLink from "next/link";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Link,
  Paper,
  Tooltip,
  Typography,
} from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "react-toastify";
import { useLayout } from "../context/LayoutContext";
import { useRole } from "@/hooks/useRole";
import { businessTodayIso, formatIsoDay } from "@/utils/businessTime";
import type { GuidelineOption, PriceChangeDay, Promotion } from "@/lib/promotions/promotions";
import PromotionsTimeline, { APPLIES_TO_COLOR, promotionDays } from "./PromotionsTimeline";
import PromotionDialog from "./PromotionDialog";

type Status = "active" | "upcoming" | "ended";
const statusOf = (p: Promotion, today: string): Status =>
  p.starts_on > today ? "upcoming" : p.ends_on && p.ends_on < today ? "ended" : "active";
const STATUS_COLOR: Record<Status, "success" | "info" | "default"> = { active: "success", upcoming: "info", ended: "default" };

/**
 * Promotions: a live chronology of past, present and future promotions and their dates
 * (plans/2026-12-06-promotions.md). Admins keep it; receptionists consult it, read-only (user,
 * 2026-12-07). Information only: discounts are worked out by hand and written in the bookings' and
 * vouchers' notes, as the guidelines say.
 */
export default function PromotionsPage() {
  const t = useTranslations("Promotions");
  const tCommon = useTranslations("Common");
  const locale = useLocale();
  const { setButtonLabel, setOnButtonClick } = useLayout();
  // Only admins add, change or delete promotions (the routes refuse anyone else).
  const { isAdmin } = useRole();

  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [priceChanges, setPriceChanges] = useState<PriceChangeDay[]>([]);
  const [guidelineOptions, setGuidelineOptions] = useState<GuidelineOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [editing, setEditing] = useState<{ promotion: Promotion | null } | null>(null);
  const [toDelete, setToDelete] = useState<Promotion | null>(null);
  const [deleting, setDeleting] = useState(false);
  const today = businessTodayIso();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/promotions");
      if (!res.ok) throw new Error(String(res.status));
      const body = await res.json();
      setPromotions(body.promotions ?? []);
      setPriceChanges(body.priceChanges ?? []);
      setGuidelineOptions(body.guidelines ?? []);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!isAdmin) return;
    setButtonLabel(t("newPromotion"));
    setOnButtonClick(() => () => setEditing({ promotion: null }));
    return () => {
      setButtonLabel("");
      setOnButtonClick(null);
    };
  }, [isAdmin, setButtonLabel, setOnButtonClick, t]);

  // Each guideline's title in the app's language (falling back to any version it has).
  const guidelines = useMemo(
    () =>
      guidelineOptions
        .map((g) => ({ id: g.id, title: g.titles[locale] ?? g.titles.es ?? g.titles.en ?? Object.values(g.titles)[0] ?? "" }))
        .filter((g) => g.title)
        .sort((a, b) => a.title.localeCompare(b.title)),
    [guidelineOptions, locale],
  );
  const guidelineTitle = (id: string | null) => (id ? guidelines.find((g) => g.id === id)?.title ?? null : null);

  // The list: the newest first, so current and upcoming ones are at the top.
  const list = useMemo(() => [...promotions].sort((a, b) => b.starts_on.localeCompare(a.starts_on)), [promotions]);

  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/promotions/${toDelete.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error);
      setPromotions(body.promotions ?? []);
      toast.success(t("deleted"));
      setToDelete(null);
    } catch {
      toast.error(t("deleteFailed"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <main className="p-4">
      <Container sx={{ py: 2, display: "flex", flexDirection: "column", gap: 2 }} disableGutters>
        <Typography variant="body2" color="text.secondary">{t("intro")}</Typography>

        {loadError && <Alert severity="error">{t("loadFailed")}</Alert>}
        {loading && promotions.length === 0 && (
          <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}><CircularProgress /></Box>
        )}

        {promotions.length > 0 && (
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 1 }}>{t("timelineTitle")}</Typography>
            <PromotionsTimeline promotions={promotions} priceChanges={priceChanges} today={today} />
          </Paper>
        )}

        {!loading && !loadError && promotions.length === 0 && (
          <Typography variant="body2" color="text.secondary">{t("empty")}</Typography>
        )}

        {list.length > 0 && (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
            <Typography variant="subtitle1" fontWeight={600}>{t("listTitle")}</Typography>
            {list.map((p) => {
              const status = statusOf(p, today);
              const guideline = guidelineTitle(p.guideline_id);
              return (
                <Paper key={p.id} variant="outlined" sx={{ p: 1.5 }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                    <Box sx={{ width: 12, height: 12, borderRadius: "2px", bgcolor: APPLIES_TO_COLOR[p.applies_to], flexShrink: 0 }} />
                    <Typography fontWeight={600}>{p.name}</Typography>
                    <Chip size="small" color={STATUS_COLOR[status]} label={t(`status.${status}`)} />
                    <Chip size="small" variant="outlined" label={t(`appliesToValue.${p.applies_to}`)} />
                    {isAdmin && (
                      <Box sx={{ ml: "auto", whiteSpace: "nowrap" }}>
                        <Tooltip title={tCommon("edit")}>
                          <IconButton size="small" onClick={() => setEditing({ promotion: p })}>
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title={tCommon("delete")}>
                          <IconButton size="small" onClick={() => setToDelete(p)}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Box>
                    )}
                  </Box>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {p.ends_on
                      ? `${t("range", { start: formatIsoDay(p.starts_on), end: formatIsoDay(p.ends_on) })} · ${t("days", { count: promotionDays(p, today) })}`
                      : t("openEnded", { start: formatIsoDay(p.starts_on) })}
                  </Typography>
                  {p.detail && (
                    <Typography variant="body2" sx={{ mt: 0.75, whiteSpace: "pre-line" }}>{p.detail}</Typography>
                  )}
                  {guideline && (
                    <Link
                      component={NextLink}
                      href={`/guidelines/${p.guideline_id}`}
                      variant="body2"
                      sx={{ mt: 0.75, display: "inline-flex", alignItems: "center", gap: 0.5 }}
                    >
                      <MenuBookIcon sx={{ fontSize: 16 }} />
                      {guideline}
                    </Link>
                  )}
                </Paper>
              );
            })}
          </Box>
        )}
      </Container>

      <PromotionDialog
        open={!!editing}
        promotion={editing?.promotion ?? null}
        guidelines={guidelines}
        onClose={() => setEditing(null)}
        onSaved={setPromotions}
      />

      <Dialog open={!!toDelete} onClose={deleting ? undefined : () => setToDelete(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{t("deleteTitle")}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t("deleteMessage", { name: toDelete?.name ?? "" })}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setToDelete(null)} disabled={deleting}>{tCommon("cancel")}</Button>
          <Button color="error" variant="contained" startIcon={<DeleteIcon />} onClick={confirmDelete} disabled={deleting}>
            {tCommon("delete")}
          </Button>
        </DialogActions>
      </Dialog>
    </main>
  );
}
