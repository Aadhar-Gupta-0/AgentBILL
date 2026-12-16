// Types for tests/pack-desk.test.ts, which renders the pack section against a DOM stand-in.
export function packable(snapshot: unknown): boolean;
export function packSection(
  lane: { key: string; runId: string | null; snap: unknown; pack: unknown },
  paint: () => void,
): unknown;
