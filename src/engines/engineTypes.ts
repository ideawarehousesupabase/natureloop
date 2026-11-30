/**
 * Shared contract for every NatureLoop rule-based engine.
 *
 * Engines are pure, deterministic functions: same inputs → same outputs. They imitate how an
 * AI model would present a result (score, band, confidence, plain-English reasons) while staying
 * fully transparent. A future ML/AI engine can replace any of them behind this interface.
 */

export type Confidence = 'High' | 'Medium' | 'Low';

export interface EngineResult<T> {
  output: T;
  score?: number;
  band?: string;
  confidence: Confidence;
  reasons: string[];
  warnings: string[];
  engineId: string;
  engineVersion: string;
  /** Deterministic fingerprint of the normalised inputs, for reproducibility checks. */
  inputsFingerprint: string;
  computedAt: string;
}

/** Stable JSON: object keys sorted so the same data always serialises identically. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

/** 64-bit FNV-1a fingerprint (hex). Not cryptographic — used only to identify identical inputs. */
export function fingerprint(value: unknown): string {
  const text = stableStringify(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x811c9dc5) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export function confidenceFromCompleteness(filled: number, total: number): Confidence {
  if (total <= 0) return 'Low';
  const ratio = filled / total;
  if (ratio >= 0.85) return 'High';
  if (ratio >= 0.5) return 'Medium';
  return 'Low';
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function makeResult<T>(
  engineId: string,
  engineVersion: string,
  inputs: unknown,
  partial: Omit<EngineResult<T>, 'engineId' | 'engineVersion' | 'inputsFingerprint' | 'computedAt'>,
  now: Date = new Date()
): EngineResult<T> {
  return {
    ...partial,
    engineId,
    engineVersion,
    inputsFingerprint: fingerprint(inputs),
    computedAt: now.toISOString(),
  };
}
