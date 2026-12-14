import type { TrueForge } from "@truefoundry/trueforge-sdk";
import { run } from "../forge.ts";
import type { Audit } from "../audit.ts";
import type { RunEvent, RunResult, Runner } from "./types.ts";

// params are optional provider parameters that run() forwards to TrueForge.
export type Model = {
  url: string;
  key: string;
  id: string;
  params?: Record<string, unknown>;
};
// Agreed v1 signature: worker 1 adds onEvent as argument 6 of run(). Until
// that lands the extra argument is ignored by the five-argument run(), so
// PENDING and the session link only appear once ab/runtime is merged.
type Run6 = (
  client: TrueForge,
  a: Audit,
  model: Model,
  decide: null,
  baseUrl: string | undefined,
  onEvent: (event: RunEvent) => void,
) => Promise<RunResult>;

// One warm TrueForge runtime serves every upload. Each call still registers
// its own provider entry, connectors, saved agent and session, and approval
// stays native (decide is null).
export const forgeRunner =
  (client: TrueForge, model: Model, baseUrl: string): Runner =>
  async (audit, onEvent) => {
    const r = await (run as unknown as Run6)(
      client,
      audit,
      model,
      null,
      baseUrl,
      onEvent,
    );
    return { status: r.status, choice: r.choice, session: r.session };
  };
