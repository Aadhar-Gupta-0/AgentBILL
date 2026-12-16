// Guided invoice form (desk/form.js). Types for the pure part that tests/form.test.ts imports.
export type Value = string | number | null;
export type ClaimState = { id: string; ref: string; amount: Value; note: string };
export type ProofState = {
  ref: string;
  assigned: string | null;
  received: string | null;
  settled: Value;
  reversed: Value;
  pending: Value;
  none: boolean;
};
export type FormState = {
  invoice: string;
  rate: Value;
  cutoff: string;
  part: boolean | null;
  claims: ClaimState[];
  proofs: ProofState[];
  bank_net: Value;
  credited: Value;
  paid: Value;
};
export type Checked = {
  list: { key: string; msg: string }[];
  errors: Record<string, string>;
  warnings: { key: string; msg: string }[];
  unknowns: { key: string; what: string; stop: string; hints: string[] }[];
  bytes: number;
};
export const MAX_LINES: number;
export const SAMPLE: Record<string, unknown>;
export function blank(): FormState;
export function sync(state: FormState): FormState;
export function stateFrom(invoice: object): FormState;
export function toJson(state: FormState): string;
export function validate(state: FormState): Checked;
export function openForm(lane: { key: string; label: string }, onFile: (file: File) => void): void;
