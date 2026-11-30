"use client";

import { Alert, Box, Button, Chip, Paper, Stack, TextField, Typography } from "@mui/material";
import { useState } from "react";
import { useTranslations } from "next-intl";
import ReactMarkdown from "react-markdown";
import type { AgendaQuestionDetails, ReviewAction, ReviewItem } from "@/lib/review/types";
import type { DecidePayload } from "./ReviewItemCard";

type Props = { item: ReviewItem; busy: boolean; onDecide: (action: ReviewAction, payload: DecidePayload) => void };

/** One question about the paper agendas, with the evidence gathered so far and a suggested answer. */
const AgendaQuestionReview = ({ item, busy, onDecide }: Props) => {
  const t = useTranslations("Review");
  const q = item.details as AgendaQuestionDetails;
  const [answer, setAnswer] = useState("");
  const [note, setNote] = useState(item.note ?? "");
  const empty = !answer.trim();

  return (
    <Paper variant="outlined" sx={{ p: 2, display: "flex", flexDirection: "column", gap: 2 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        <Typography variant="subtitle1" fontWeight={700} sx={{ mr: 1 }}>
          {t("questionNumber", { n: q.n })} · {q.title}
        </Typography>
        {q.section && <Chip size="small" variant="outlined" label={q.section} />}
        {item.status === "deferred" && <Chip size="small" color="warning" label={t("deferredChip")} />}
      </Box>

      {/* The italic "Update (…)" paragraphs are later findings, as important as the question itself:
          only a line on the left sets them apart, never a fainter colour. */}
      <Box sx={{ typography: "body2", "& p": { my: 0.75 }, "& p:has(> em:first-child)": { pl: 1.5, borderLeft: 3, borderColor: "info.light" } }}>
        <ReactMarkdown>{q.text}</ReactMarkdown>
      </Box>

      {q.suggestion && (
        <Alert
          severity="info"
          action={
            <Button color="inherit" size="small" disabled={busy} onClick={() => setAnswer(q.suggestion ?? "")}>
              {t("useSuggestion")}
            </Button>
          }
        >
          <Typography variant="body2" fontWeight={600}>{t("suggestedAnswer")}</Typography>
          <Typography variant="body2">{q.suggestion}</Typography>
        </Alert>
      )}

      <TextField
        size="small"
        multiline
        minRows={2}
        label={t("yourAnswer")}
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        slotProps={{ htmlInput: { maxLength: 4000 } }}
      />
      <TextField
        size="small"
        multiline
        label={t("note")}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        slotProps={{ htmlInput: { maxLength: 500 } }}
      />

      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <Button
          variant="contained"
          disabled={busy || empty}
          onClick={() => onDecide("apply", { values: { answer: answer.trim(), used_suggestion: answer.trim() === q.suggestion }, note })}
        >
          {t("saveAnswer")}
        </Button>
        {item.status !== "deferred" && (
          <Button disabled={busy} onClick={() => onDecide("later", { note })}>{t("later")}</Button>
        )}
      </Stack>
    </Paper>
  );
};

export default AgendaQuestionReview;
