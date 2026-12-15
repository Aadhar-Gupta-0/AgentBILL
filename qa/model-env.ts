// Live model settings from the MODEL_* environment variables, shared by qa/record.ts --live and
// qa/pack-run.ts --live so both apply the same checks and the same organizer-gateway guard.
// The key is returned to the caller only; nothing here prints or stores it.

// The finale gateway's credit cannot be topped up, so a bulk run never spends it by accident.
export const ORGANIZER_GATEWAY = "iitb-trueforge.truefoundry.cloud";

export type LiveModel = {
  kind: "custom" | "anthropic";
  url: string | undefined;
  id: string;
  key: string;
  params: Record<string, unknown> | undefined;
};

/** Validate MODEL_PROVIDER / MODEL_BASE_URL / MODEL_ID / MODEL_API_KEY / MODEL_PARAMS for a live run. */
export function liveModel(
  env: NodeJS.ProcessEnv,
  opts: { organizerCredits: boolean },
): LiveModel {
  const {
    MODEL_PROVIDER: kind = "custom",
    MODEL_BASE_URL: url,
    MODEL_ID: id,
    MODEL_API_KEY: key,
    MODEL_PARAMS: rawParams,
  } = env;
  if (kind !== "custom" && kind !== "anthropic")
    throw Error('MODEL_PROVIDER must be "custom" or "anthropic"');
  if (!id || !key || (kind === "custom" && !url))
    throw Error(
      "--live needs MODEL_ID and MODEL_API_KEY, plus MODEL_BASE_URL unless MODEL_PROVIDER=anthropic",
    );
  if (kind === "custom" && new URL(url!).protocol !== "https:")
    throw Error("Live provider must use HTTPS");
  if (
    kind === "custom" &&
    new URL(url!).hostname === ORGANIZER_GATEWAY &&
    !opts.organizerCredits
  )
    throw Error(
      "Refusing to spend organizer gateway credits. Pass --organizer-credits to allow it (team lead only).",
    );
  let params: Record<string, unknown> | undefined;
  if (rawParams) {
    params = JSON.parse(rawParams);
    if (!params || typeof params !== "object" || Array.isArray(params))
      throw Error("MODEL_PARAMS must be a JSON object");
  }
  return { kind, url, id, key, params };
}
