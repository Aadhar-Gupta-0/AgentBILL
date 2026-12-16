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
  const at = kind === "custom" && URL.canParse(url!) ? new URL(url!) : null;
  if (kind === "custom" && !at) throw Error("MODEL_BASE_URL is not a URL");
  if (at && at.protocol !== "https:") throw Error("Live provider must use HTTPS");
  if (at && at.hostname === ORGANIZER_GATEWAY && !opts.organizerCredits)
    throw Error("Refusing to spend organizer gateway credits. Pass --organizer-credits to allow it (team lead only).");
  let params: Record<string, unknown> | undefined;
  if (raw) {
    // The parser's own message can quote the input: say only what is wrong.
    try {
      params = JSON.parse(raw);
    } catch {
      throw Error("MODEL_PARAMS must be a JSON object");
    }
    if (!params || typeof params !== "object" || Array.isArray(params)) throw Error("MODEL_PARAMS must be a JSON object");
  }
  return {
    model: { url: url ?? "", id, key, provider: kind, params },
    // Records made off the organizer route say so in the model label.
    label: kind === "anthropic" ? "anthropic/" + id : id,
  };
}
