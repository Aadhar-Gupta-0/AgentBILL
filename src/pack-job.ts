// One dispute pack in progress: the state shared by the pack connector (src/pack-mcp.ts), the
// TrueForge turn loop (src/pack-forge.ts) and the desk API. It holds a frozen Review and nothing
// of the audit run itself: no Audit, no ledger, no payment object.
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { PackRejected, assemble, expectedLines, type Letter, type Review } from "./pack.ts";
import type { Usage } from "./forge.ts";

export type PackState = "RUNNING" | "QUESTION" | "READY" | "REJECTED" | "FAILED";
export type PackQuestion = { id: string; question: string; options: string[] };
/** TrueForge features this pack actually exercised, each from observed events only. */
export type PackFeatures = {
  /** ask_user_question calls that paused the turn, and answers the stream confirmed. */
  userQuestions: { asked: number; answered: number };
  generativeUi: {
    /** get_openui_instructions was called and answered. */
    instructionsLoaded: boolean;
    /** The ```openui block in the agent's final message against the code-built table. */
    block: "absent" | "matches-code" | "differs";
  };
  /** Reported by the server's capabilities; AgentBill never enables a sandbox to get them. */
  artifacts: string;
};
/** The `pack` field of a run snapshot. */
export type PackView = {
  state: PackState;
  /** Open question for the controller, as the agent asked it. */
  question: PackQuestion | null;
  answers: { question: string; options: string[]; answer: string }[];
  /** Questioned references in the letter, in the agent's order. */
  selected: string[] | null;
  /** Questioned references the letter leaves out. */
  omitted: string[] | null;
  /** True when code could read the controller's answer and held the agent to it. */
  selectionChecked: boolean | null;
  rows: Letter["rows"] | null;
  total: number | null;
  tone: string | null;
  letter: string | null;
  rejections: { code: string; message: string }[];
  warnings: string[];
  sessionId: string | null;
  sessionUrl: string | null;
  turnId: string | null;
  usage: Usage | null;
  features: PackFeatures | null;
  promptVersion: string | null;
  error: string | null;
};
/** Runs one pack to its end. Production binds this to runPack() in src/pack-forge.ts. */
export type Packer = (job: PackJob) => Promise<unknown>;

/** Submissions the code refuses before the pack is closed as REJECTED. */
export const MAX_REJECTIONS = 3;

export class PackJob {
  readonly review: Review;
  state: PackState = "RUNNING";
  question: PackQuestion | null = null;
  answers: PackView["answers"] = [];
  letter: Letter | null = null;
  selectionChecked: boolean | null = null;
  rejections: PackView["rejections"] = [];
  warnings: string[] = [];
  sessionId: string | null = null;
  sessionUrl: string | null = null;
  turnId: string | null = null;
  usage: Usage | null = null;
  features: PackFeatures | null = null;
  promptVersion: string | null = null;
  error: string | null = null;
  private reviewRead = false;
  private accepted: unknown = null;
  /** submit_pack calls that reached this code (the connector's schema refuses some earlier). */
  attempts = 0;
  private waiting: ((answer: string | null) => void) | null = null;

  constructor(review: Review) {
    this.review = review;
  }
  get active() {
    return this.state === "RUNNING" || this.state === "QUESTION";
  }

  /* ---- connector side ---- */
  read(runId: string): Review {
    // One connector serves one run. Any other id gets the same refusal as a malformed one.
    if (runId !== this.review.run_id) throw Error("REFUSED: this connector serves one audit run and that is not its id.");
    this.reviewRead = true;
    return this.review;
  }
  submit(raw: unknown) {
    this.attempts++;
    if (!this.active) throw Error("CLOSED: this pack is closed.");
    if (this.letter) {
      if (isDeepStrictEqual(raw, this.accepted)) return this.receipt();
      throw Error("ALREADY_ACCEPTED: a pack was accepted. Do not submit again.");
    }
    if (this.rejections.length >= MAX_REJECTIONS) throw Error("CLOSED: too many refused submissions.");
    try {
      if (!this.reviewRead) throw new PackRejected("ARGUMENTS", "Call read_review first.");
      if (!this.answers.length)
        throw new PackRejected("ARGUMENTS", "Ask the controller which questioned lines to include before submitting.");
      // The first answer code can read as a line selection binds the agent to it.
      let fixed: string[] | null = null;
      for (const a of this.answers) if ((fixed = expectedLines(this.review, a.answer))) break;
      this.letter = assemble(this.review, raw, fixed);
      this.selectionChecked = fixed !== null;
      this.accepted = structuredClone(raw);
      return this.receipt();
    } catch (err) {
      if (!(err instanceof PackRejected)) throw err;
      this.reject(err.code, err.message);
      throw Error(err.code + ": " + err.message);
    }
  }
  private receipt() {
    const l = this.letter!;
    return {
      accepted: true,
      lines: l.selected,
      total_disputed: l.total,
      table: l.table,
      next: "Call get_openui_instructions, then end with one sentence without figures followed by the table text, unchanged, inside one ```openui fence.",
    };
  }
  reject(code: string, message: string) {
    this.rejections.push({ code, message: message.slice(0, 300) });
  }

  /* ---- turn loop side ---- */
  /** Put a question to the controller. Resolves with the desk's answer, or null when the
   *  question was answered in the TrueForge session instead. */
  ask(question: string, options: string[]): { id: string; answer: Promise<string | null> } {
    const id = randomUUID();
    this.question = { id, question, options };
    this.state = "QUESTION";
    return { id, answer: new Promise<string | null>((resolve) => (this.waiting = resolve)) };
  }
  /** The stream confirmed an answer, from the desk or typed in the TrueForge session. */
  answered(answer: string) {
    if (!this.question) return;
    this.answers.push({ question: this.question.question, options: this.question.options, answer });
    this.question = null;
    this.waiting?.(null);
    this.waiting = null;
    if (this.state === "QUESTION") this.state = "RUNNING";
  }
  end(state: "READY" | "REJECTED" | "FAILED", error: string | null = null) {
    if (!this.active) return;
    this.state = state;
    this.error = error;
    this.question = null;
    this.waiting?.(null);
    this.waiting = null;
  }

  /* ---- desk side ---- */
  /** The controller's answer from the desk. False when that question is not open. */
  answer(id: string, text: string): boolean {
    if (!this.question || this.question.id !== id || !this.waiting) return false;
    const resolve = this.waiting;
    this.waiting = null; // one answer per question; the stream's echo records it
    resolve(text);
    return true;
  }
  view(): PackView {
    const ready = this.state === "READY" ? this.letter : null;
    const all = this.review.exceptions.map((e) => e.ref);
    return {
      state: this.state,
      question: this.question && this.waiting ? { ...this.question, options: [...this.question.options] } : null,
      answers: this.answers.map((a) => ({ ...a, options: [...a.options] })),
      // A letter is served only by a pack that ended READY.
      selected: ready ? [...ready.selected] : null,
      omitted: ready ? all.filter((r) => !ready.selected.includes(r)) : null,
      selectionChecked: ready ? this.selectionChecked : null,
      rows: ready ? ready.rows.map((r) => ({ ...r })) : null,
      total: ready ? ready.total : null,
      tone: ready ? ready.tone : null,
      letter: ready ? ready.text : null,
      rejections: this.rejections.map((r) => ({ ...r })),
      warnings: [...this.warnings],
      sessionId: this.sessionId,
      sessionUrl: this.sessionUrl,
      turnId: this.turnId,
      usage: this.usage ? { ...this.usage } : null,
      features: this.features ? structuredClone(this.features) : null,
      promptVersion: this.promptVersion,
      error: this.error,
    };
  }
}
