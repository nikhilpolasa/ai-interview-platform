import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const N = 131072;
const r = 8;
const p = 1;
let active = 0;
export class PasswordCapacityError extends Error {}

async function derive(password: string, salt: Buffer): Promise<Buffer> {
  // Bound memory-intensive jobs; never build an unbounded password-work queue.
  if (active >= 4) throw new PasswordCapacityError('Authentication busy');
  active++;
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 64, { N, r, p, maxmem: 192 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key));
    });
  } finally { active--; }
}

export function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 12 && value.length <= 128 &&
    Buffer.byteLength(value, 'utf8') <= 512 && value.trim().length > 0;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, encoded: string | null): Promise<boolean> {
  const match = encoded?.match(/^scrypt\$131072\$8\$1\$([a-f0-9]{32})\$([a-f0-9]{128})$/);
  // Unknown/legacy/corrupt accounts perform the same KDF work as known accounts.
  const salt = match ? Buffer.from(match[1]!, 'hex') : Buffer.alloc(16);
  const expected = match ? Buffer.from(match[2]!, 'hex') : Buffer.alloc(64);
  const key = await derive(password, salt);
  return timingSafeEqual(key, expected) && Boolean(match);
}
