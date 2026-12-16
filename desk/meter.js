// TrueForge's own meter for a finished run (Snapshot.metered, src/runs/types.ts). Every figure is
// the one TrueForge reported for the turn; the desk only formats it. A provider that reports no
// price reads as "cost not reported", never as $0.
import { h, icon, num } from "./kit.js";

export function meterLine(s) {
  const m = s?.metered;
  if (!m) return null;
  const cost = typeof m.costUsd === "number" ? "$" + m.costUsd.toFixed(4) : "cost not reported by the model provider";
  const seconds = (m.activeMs / 1000).toFixed(1) + " s active";
  return h("p.metered", { "data-k": "metered", title: "TrueForge's session metrics for this run's turn. The approval wait is not counted." },
    icon("clock"),
    `Metered by TrueForge: ${cost} · ${num(m.inputTokens + m.outputTokens)} tokens · ${seconds} · ${num(m.modelCalls)} model calls`);
}
