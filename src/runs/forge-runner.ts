import type { TrueForge } from "@truefoundry/trueforge-sdk";
import { run, type ModelConfig, type Timing, type Usage } from "../forge.ts";
import type { Metered, Runner } from "./types.ts";

// Includes the optional provider parameters run() forwards to TrueForge.
export type Model = ModelConfig;

// One warm TrueForge runtime serves every upload. Each call still registers
// its own provider entry, connectors, saved agent and session, and approval
// stays native (decide is null).
export const forgeRunner =
  (client: TrueForge, model: Model, baseUrl: string): Runner =>
  async (audit, onEvent) => {
    const r = await run(client, audit, model, null, baseUrl, onEvent);
    // The browser shows only a generic fault. Log the provider's own message on the operator's
    // terminal (e.g. a model that rejects temperature 0, or a bad key) so a live failure is
    // diagnosable without opening the session. Providers may echo a masked key: redact it.
    if (r.status !== "done" && r.error)
      console.error(`Run ${audit.x.invoice} ended ${r.status}:`, redact(String(r.error), model.key));
    const metered = meteredOf(r);
    return { status: r.status, choice: r.choice, session: r.session, ...(metered ? { metered } : {}) };
  };

/**
 * TrueForge's meter for one finished turn, as the desk shows it. Undefined when the runtime
 * measured nothing (no usage, no timing, or no usage source), so the desk shows no line.
 */
export function meteredOf(r: { usage?: Usage; timing?: Timing }): Metered | undefined {
  const { usage, timing } = r;
  if (!usage || !timing || usage.source === "none") return undefined;
  return {
    costUsd: usage.costUsd,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    modelCalls: usage.modelCalls,
    activeMs: timing.activeMs,
  };
}

/** Shorten a provider error and remove anything key-like before it is logged. */
export function redact(message: string, key?: string) {
  let m = message;
  if (key && key.length >= 8) m = m.split(key).join("[key]");
  return m.replace(/\b(?:sk|pk|tfy|key|api)[-_][-_A-Za-z0-9*.]{6,}/gi, "[redacted]").slice(0, 300);
}
