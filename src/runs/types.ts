// Shared interface v1 (team/CONTRACT.md). Change only with lead approval.
import type { Audit } from "../audit.ts";
import type { Explanation } from "../evidence.ts";
import type { PackView } from "../pack-job.ts";
import type { Tax } from "../tax.ts";

export type Projection =
  | { stop: string }
  | {
      rows: Record<string, [string, number, number, number]>;
      gross: number;
      earned: number;
      net_bill: number;
      due: number;
      dispute: number;
      action: "REVIEW" | "HOLD" | "NO_PAY";
    };
export type State =
  | "RUNNING"
  | "PENDING"
  | "DENIED"
  | "SUBMITTED"
  | "HOLD"
  | "NO_PAY"
  | "STOP"
  | "INCOMPLETE"
  | "STALE"
  | "DUPLICATE"
  | "RECONCILE";
export type Snapshot = {
  id: string;
  invoice: string;
  mode: "live" | "fixture";
  state: State;
  sessionUrl: string | null;
  projection: Projection | null;
  credited: number | null;
  paid: number | null;
  ceiling: number | null;
  evidence: Explanation | null;
  tools: { tool: string; refs: string[] }[];
  /** What the persistent payment memory knew about this bill; absent when nothing matters. */
  settlement?: import("../audit.ts").Settlement;
  receipt: { id: string; amount: number; destination: string } | null;
  error: string | null;
  // Present only when the upload was the CSV template (absent means JSON):
  // the JSON text that code converted it to, which served pointers address.
  source?: "csv" | "json";
  converted?: string;
  /**
   * GST and TDS working on the fee due (src/tax.ts). Present only when a fee is due. The mock
   * payment, the ceiling and the receipt stay at the fee before tax.
   */
  tax?: Tax;
  /** Dispute pack for this finished run. The key is absent until a pack has been started. */
  pack?: PackView;
  /**
   * TrueForge's own meter for this run's turn (src/forge.ts measure()). Present only once the run
   * has ended and the runtime reported usage. costUsd is null when the provider reports no price.
   */
  metered?: Metered;
};
export type Metered = {
  costUsd: number | null;
  inputTokens: number;
  outputTokens: number;
  modelCalls: number;
  /** Wall time of the turn, excluding the human's approval wait. */
  activeMs: number;
};
export type RunEvent =
  | { kind: "session"; url: string }
  | { kind: "pending"; callId: string }
  | { kind: "decision"; choice: "allow" | "deny" }
  | { kind: "terminal"; status: string };
export type RunResult = { status: string; choice?: string; session?: string; metered?: Metered };
// One investigation over one isolated Audit. Production binds this to
// run() in src/forge.ts. Tests inject a scripted runner.
export type Runner = (
  audit: Audit,
  onEvent: (event: RunEvent) => void,
) => Promise<RunResult>;
