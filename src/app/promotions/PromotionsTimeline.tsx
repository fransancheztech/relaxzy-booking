"use client";

import { Box, Tooltip, Typography } from "@mui/material";
import { useLocale, useTranslations } from "next-intl";
import { formatIsoDay } from "@/utils/businessTime";
import type { PriceChangeDay, Promotion, PromotionAppliesTo } from "@/lib/promotions/promotions";

// Categorical slots 1–3 of the reference palette (dataviz skill, validated for light mode, all pairs).
// Colour says what a promotion applies to; the row label and the list below carry the names, so the
// colour is never the only cue.
export const APPLIES_TO_COLOR: Record<PromotionAppliesTo, string> = {
  bookings: "#257de0",
  vouchers: "#f47230",
  both: "#00b894",
};

const ROW = 32;
const BAR = 16;
const HEADER = 22;
const AXIS = 24;
const DAY_MS = 86_400_000;

const dayNum = (d: string) => Date.parse(`${d}T00:00:00Z`) / DAY_MS;
const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const addMonths = (d: string, n: number) => {
  const dt = new Date(`${monthStart(d)}T00:00:00Z`);
  dt.setUTCMonth(dt.getUTCMonth() + n);
  return dt.toISOString().slice(0, 10);
};

/** Days in a promotion, both ends included (an open one counts up to today). */
export const promotionDays = (p: Promotion, today: string) =>
  Math.max(0, dayNum(p.ends_on ?? today) - dayNum(p.starts_on) + 1);

/**
 * The promotions over time, like the chart of the CRONOLOGÍA DE PRECIOS Y PROMOCIONES guideline: a bar
 * per promotion (oldest on top), today's line, and a line on each day the price list changed (read
 * from the price history). Each bar and line shows its details on hover and keyboard focus; the list
 * below the chart is its table view.
 */
export default function PromotionsTimeline({
  promotions,
  priceChanges,
  today,
}: {
  promotions: Promotion[];
  priceChanges: PriceChangeDay[];
  today: string;
}) {
  const t = useTranslations("Promotions");
  const locale = useLocale();
  if (promotions.length === 0) return null;

  // From the month of the first event to a month past the last one (or today).
  const firstDay = [...promotions.map((p) => p.starts_on), ...priceChanges.map((c) => c.day)].sort()[0];
  const lastDay = [today, ...promotions.map((p) => p.ends_on ?? p.starts_on), ...priceChanges.map((c) => c.day)].sort().at(-1)!;
  const from = monthStart(firstDay);
  const to = addMonths(lastDay, 2);
  const span = dayNum(to) - dayNum(from);
  const pct = (d: string) => ((dayNum(d) - dayNum(from)) / span) * 100;

  const months: string[] = [];
  for (let m = from; m < to; m = addMonths(m, 1)) months.push(m);
  const every = months.length > 18 ? 3 : 1;
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "short", year: "2-digit", timeZone: "UTC" });

  const plotHeight = HEADER + promotions.length * ROW + AXIS;
  const appliesLabel = (a: PromotionAppliesTo) => t(`appliesToValue.${a}`);

  const range = (p: Promotion) =>
    p.ends_on
      ? t("range", { start: formatIsoDay(p.starts_on), end: formatIsoDay(p.ends_on) })
      : t("openEnded", { start: formatIsoDay(p.starts_on) });

  return (
    <Box>
      {/* Legend: what the colours mean, and the two kinds of line. */}
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2, mb: 1.5, alignItems: "center" }}>
        {(Object.keys(APPLIES_TO_COLOR) as PromotionAppliesTo[]).map((a) => (
          <Box key={a} sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
            <Box sx={{ width: 12, height: 12, borderRadius: "2px", bgcolor: APPLIES_TO_COLOR[a] }} />
            <Typography variant="caption" color="text.secondary">{appliesLabel(a)}</Typography>
          </Box>
        ))}
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
          <Box sx={{ width: 2, height: 12, bgcolor: "text.primary" }} />
          <Typography variant="caption" color="text.secondary">{t("today")}</Typography>
        </Box>
        {priceChanges.length > 0 && (
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
            <Box sx={{ width: 2, height: 12, bgcolor: "text.secondary" }} />
            <Typography variant="caption" color="text.secondary">{t("priceChange")}</Typography>
          </Box>
        )}
      </Box>

      <Box sx={{ display: "grid", gridTemplateColumns: "minmax(140px, 300px) 1fr", columnGap: 1.5 }}>
        {/* Row labels: the promotion names. */}
        <Box sx={{ pt: `${HEADER}px` }}>
          {promotions.map((p) => (
            <Box key={p.id} sx={{ height: ROW, display: "flex", alignItems: "center" }}>
              <Typography variant="body2" noWrap title={p.name}>{p.name}</Typography>
            </Box>
          ))}
        </Box>

        {/* The plot. */}
        <Box sx={{ position: "relative", height: plotHeight }}>
          {/* Month gridlines and their labels. */}
          {months.map((m, i) => (
            <Box key={m}>
              <Box
                sx={{
                  position: "absolute", top: HEADER, bottom: AXIS, left: `${pct(m)}%`, width: "1px",
                  bgcolor: i % every === 0 ? "divider" : "transparent",
                }}
              />
              {i % every === 0 && (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ position: "absolute", bottom: 2, left: `${pct(m)}%`, transform: "translateX(2px)", whiteSpace: "nowrap" }}
                >
                  {monthLabel.format(new Date(`${m}T00:00:00Z`))}
                </Typography>
              )}
            </Box>
          ))}

          {/* Days the price list changed. */}
          {priceChanges.map((c) => (
            <Tooltip
              key={c.day}
              arrow
              title={
                <Box>
                  <Typography variant="body2" fontWeight={600}>{t("priceChangeOn", { date: formatIsoDay(c.day) })}</Typography>
                  {c.changes.slice(0, 10).map((x) => (
                    <Typography key={`${x.service}-${x.minutes}`} variant="caption" component="div">
                      {x.service} {x.minutes} min: {x.from} € → {x.to} €
                    </Typography>
                  ))}
                  {c.changes.length > 10 && (
                    <Typography variant="caption" component="div">{t("andMore", { count: c.changes.length - 10 })}</Typography>
                  )}
                </Box>
              }
            >
              <Box
                tabIndex={0}
                aria-label={t("priceChangeOn", { date: formatIsoDay(c.day) })}
                sx={{ position: "absolute", top: 0, bottom: AXIS, left: `calc(${pct(c.day)}% - 6px)`, width: 13, cursor: "help", outline: "none" }}
              >
                <Box sx={{ position: "absolute", top: HEADER - 6, bottom: 0, left: 6, width: "1px", bgcolor: "text.secondary" }} />
                <Typography variant="caption" color="text.secondary" sx={{ position: "absolute", top: 0, left: 0, lineHeight: 1 }}>€</Typography>
              </Box>
            </Tooltip>
          ))}

          {/* Today. */}
          <Box sx={{ position: "absolute", top: HEADER - 6, bottom: AXIS, left: `${pct(today)}%`, width: "1px", bgcolor: "text.primary" }} />
          <Typography
            variant="caption"
            sx={{ position: "absolute", top: 0, left: `${pct(today)}%`, transform: "translateX(-50%)", lineHeight: 1, fontWeight: 600 }}
          >
            {t("today")}
          </Typography>

          {/* One bar per promotion. */}
          {promotions.map((p, i) => {
            const left = pct(p.starts_on);
            // The bar covers its last day too; an open one runs to the edge, square-ended.
            const right = p.ends_on ? pct(new Date((dayNum(p.ends_on) + 1) * DAY_MS).toISOString().slice(0, 10)) : 100;
            return (
              <Tooltip
                key={p.id}
                arrow
                title={
                  <Box>
                    <Typography variant="body2" fontWeight={600}>{range(p)}</Typography>
                    <Typography variant="caption" component="div">{p.name}</Typography>
                    <Typography variant="caption" component="div">
                      {appliesLabel(p.applies_to)}
                      {p.ends_on ? ` · ${t("days", { count: promotionDays(p, today) })}` : ""}
                    </Typography>
                  </Box>
                }
              >
                <Box
                  tabIndex={0}
                  aria-label={`${p.name}: ${range(p)}`}
                  sx={{
                    position: "absolute",
                    top: HEADER + i * ROW + 2,
                    height: ROW - 4,
                    left: `${left}%`,
                    width: `max(${right - left}%, 6px)`,
                    display: "flex",
                    alignItems: "center",
                    cursor: "default",
                    outline: "none",
                    "&:hover > div, &:focus-visible > div": { filter: "brightness(1.12)", boxShadow: "0 0 0 2px rgba(0,0,0,0.18)" },
                  }}
                >
                  <Box
                    sx={{
                      width: "100%",
                      height: BAR,
                      bgcolor: APPLIES_TO_COLOR[p.applies_to],
                      borderRadius: p.ends_on ? "4px" : "4px 0 0 4px",
                    }}
                  />
                </Box>
              </Tooltip>
            );
          })}
        </Box>
      </Box>
    </Box>
  );
}
