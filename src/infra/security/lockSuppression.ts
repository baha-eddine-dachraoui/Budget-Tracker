/**
 * Ref-counted, time-bounded lock suppression around external OS sheets
 * (ImagePicker, DocumentPicker, Sharing, permission prompts).
 * Prevents false PIN lockouts during normal user pickers while guaranteeing
 * a bounded max window so locking the phone never permanently bypasses PIN.
 */
let activeDepth = 0;
let suppressUntilMs = 0;
let releaseGraceUntilMs = 0;

export async function withLockSuppressed<T>(
  fn: () => Promise<T>,
  opts?: { maxMs?: number }
): Promise<T> {
  const maxMs = opts?.maxMs ?? 90_000;
  activeDepth += 1;
  suppressUntilMs = Math.max(suppressUntilMs, Date.now() + maxMs);
  try {
    return await fn();
  } finally {
    activeDepth = Math.max(0, activeDepth - 1);
    // Short 600ms resume grace for Android activity return ordering
    releaseGraceUntilMs = Date.now() + 600;
  }
}

export function isLockSuppressed(backgroundDurationMs = 0): boolean {
  const now = Date.now();
  if (backgroundDurationMs > 90_000) {
    return false;
  }
  if (activeDepth > 0 && now <= suppressUntilMs) {
    return true;
  }
  return now <= releaseGraceUntilMs;
}

export function resetLockSuppressionForTest(): void {
  activeDepth = 0;
  suppressUntilMs = 0;
  releaseGraceUntilMs = 0;
}
