import crypto from 'crypto';
import { hashPasswordSync, verifyPassword } from './password-utils';

const PIN_HASH_PREFIX = 'pbkdf2$';

/**
 * Hash a security PIN for storage (PBKDF2, random salt, prefixed so hashed
 * values are recognizable).
 */
export function hashPin(pin: string): string {
  return PIN_HASH_PREFIX + hashPasswordSync(pin);
}

export function isHashedPin(stored: string): boolean {
  return stored.startsWith(PIN_HASH_PREFIX);
}

// Burned when there is no stored PIN, so an unknown login ID costs the same PBKDF2 time
let dummyHash: string | undefined;

/**
 * Verify a PIN against the stored value (async PBKDF2, does not block the event loop).
 * Hashed values go through PBKDF2 with timingSafeEqual; legacy plaintext values
 * (pre-hashing installs) are compared in constant time and can be re-hashed by
 * the caller via isHashedPin(). A missing stored value still runs PBKDF2.
 */
export async function verifyPin(pin: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored || !pin) {
    dummyHash ??= hashPasswordSync('dummy-pin');
    await verifyPassword(pin || 'x', dummyHash);
    return false;
  }
  if (isHashedPin(stored)) {
    return verifyPassword(pin, stored.slice(PIN_HASH_PREFIX.length));
  }
  const a = Buffer.from(pin);
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
