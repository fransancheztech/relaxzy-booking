import { z } from "zod";
import type { AgendaQuestionDecision, AgendaQuestionDetails } from "@/lib/review/types";
import type { Candidate, ReviewCheck } from "./types";

export const QUESTION_KIND = "agenda_question";
const MAX_ANSWER = 4000;

const QuestionSchema = z.object({
  n: z.number().int().positive(),
  section: z.string().nullable(),
  title: z.string(),
  text: z.string(),
  suggestion: z.string().nullable(),
});

/** q01, q02...: zero-padded so the items sort by number. */
const questionKey = (n: number) => `q${String(n).padStart(2, "0")}`;

/**
 * The owner's questions about the paper agendas (preguntas.json, built from preguntas.md and
 * uploaded on the page). Answering one only records the answer: the transcriptions are corrected
 * from the answers outside the app, before the agenda days are imported again.
 */
export const agendaQuestion: ReviewCheck = {
  source: "preguntas.json",

  importItems(raw) {
    const parsed = z.array(QuestionSchema).safeParse(raw);
    if (!parsed.success) return { error: "This doesn't look like preguntas.json." };
    const candidates: Candidate[] = parsed.data.map((q) => ({
      item_key: questionKey(q.n),
      details: q satisfies AgendaQuestionDetails,
      proposal: null,
    }));
    return { candidates };
  },

  async find(db) {
    const items = await db.review_items.findMany({ where: { kind: QUESTION_KIND } });
    return items.map((item): Candidate => ({ item_key: item.item_key, details: item.details as AgendaQuestionDetails, proposal: null }));
  },

  async apply(_tx, item, input) {
    const values = input.values as { answer?: unknown; used_suggestion?: unknown } | undefined;
    const answer = typeof values?.answer === "string" ? values.answer.trim().slice(0, MAX_ANSWER) : "";
    if (!answer) return { error: "INVALID_INPUT", status: 400 };
    const suggestion = (item.details as unknown as AgendaQuestionDetails).suggestion;
    const decision: AgendaQuestionDecision = {
      action: "apply",
      answer,
      used_suggestion: values?.used_suggestion === true && answer === suggestion,
    };
    return { decision };
  },

  async revert() {
    return null; // nothing in the data was changed
  },
};
