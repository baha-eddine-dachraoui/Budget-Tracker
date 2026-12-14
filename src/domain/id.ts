/**
 * RFC 9562 UUIDv7 generator with injectable time and CSPRNG bytes.
 * Pure TypeScript with zero platform dependencies.
 */
export function generateUuidV7(
  nowMs: number,
  getRandomBytes: (length: number) => Uint8Array
): string {
  if (!Number.isFinite(nowMs) || nowMs < 0) {
    throw new Error('UUIDv7 timestamp must be a non-negative finite number.');
  }

  const rand = getRandomBytes(10);
  if (rand.length < 10) {
    throw new Error('UUIDv7 requires at least 10 random bytes.');
  }

  const bytes = new Uint8Array(16);
  const ts = BigInt(Math.floor(nowMs));
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);

  // Version 7 in high nibble of byte 6
  bytes[6] = ((rand[0] ?? 0) & 0x0f) | 0x70;
  bytes[7] = rand[1] ?? 0;

  // RFC 4122/9562 variant 10xx in top 2 bits of byte 8
  bytes[8] = ((rand[2] ?? 0) & 0x3f) | 0x80;
  bytes[9] = rand[3] ?? 0;
  bytes[10] = rand[4] ?? 0;
  bytes[11] = rand[5] ?? 0;
  bytes[12] = rand[6] ?? 0;
  bytes[13] = rand[7] ?? 0;
  bytes[14] = rand[8] ?? 0;
  bytes[15] = rand[9] ?? 0;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
