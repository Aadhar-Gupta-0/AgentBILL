import type { TrueForge } from "@truefoundry/trueforge-sdk";
import { run, type ModelConfig } from "../forge.ts";
import type { Runner } from "./types.ts";

// Includes the optional provider parameters run() forwards to TrueForge.
export type Model = ModelConfig;

// One warm TrueForge runtime serves every upload. Each call still registers
// its own provider entry, connectors, saved agent and session, and approval
// stays native (decide is null).
export const forgeRunner =
  (client: TrueForge, model: Model, baseUrl: string): Runner =>
  async (audit, onEvent) => {
    const r = await run(client, audit, model, null, baseUrl, onEvent);
    return { status: r.status, choice: r.choice, session: r.session };
  };
