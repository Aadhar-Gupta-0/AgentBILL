// Model settings for live intake, read from the same variables as qa/record.ts:
// MODEL_PROVIDER (custom | anthropic), MODEL_BASE_URL, MODEL_ID, MODEL_API_KEY, MODEL_PARAMS.
// The key stays inside the returned ModelConfig: it is never logged or written by intake.
import type { ModelConfig } from "../forge.ts";

/** The finale gateway's credit cannot be topped up, so nothing spends it by accident. */
const ORGANIZER_GATEWAY = "iitb-trueforge.truefoundry.cloud";

export function modelFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  opts: { organizerCredits?: boolean } = {},
): { model: ModelConfig; label: string } {
  const { MODEL_PROVIDER: kind = "custom", MODEL_BASE_URL: url, MODEL_ID: id, MODEL_API_KEY: key, MODEL_PARAMS: raw } = env;
  if (kind !== "custom" && kind !== "anthropic") throw Error('MODEL_PROVIDER must be "custom" or "anthropic"');
  if (!id || !key || (kind === "custom" && !url))
    throw Error("Live mode needs MODEL_ID and MODEL_API_KEY, plus MODEL_BASE_URL unless MODEL_PROVIDER=anthropic");
  if (kind === "custom" && new URL(url!).protocol !== "https:") throw Error("Live provider must use HTTPS");
  if (kind === "custom" && new URL(url!).hostname === ORGANIZER_GATEWAY && !opts.organizerCredits)
    throw Error("Refusing to spend organizer gateway credits. Pass --organizer-credits to allow it (team lead only).");
  let params: Record<string, unknown> | undefined;
  if (raw) {
    params = JSON.parse(raw);
    if (!params || typeof params !== "object" || Array.isArray(params)) throw Error("MODEL_PARAMS must be a JSON object");
  }
  return {
    model: { url: url ?? "", id, key, provider: kind, params },
    // Records made off the organizer route say so in the model label.
    label: kind === "anthropic" ? "anthropic/" + id : id,
  };
}
