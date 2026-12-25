export const RESET_PASSWORD_MIN_LENGTH = 4;
export const RESET_PASSWORD_MAX_LENGTH = 128;
export const RESET_PBKDF2_ITERATIONS = 120_000;
const SALT_BYTE_LENGTH = 16;
const DERIVED_KEY_BITS = 256;

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[a-f0-9]+$/i.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function deriveKeyBytes(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('Bu tarayıcı güvenli şifre doğrulamasını (Web Crypto API) desteklemiyor.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  // Copy into a standalone ArrayBuffer so TypeScript/WebCrypto BufferSource is guaranteed non-shared
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);

  const derivedBits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    DERIVED_KEY_BITS
  );
  return new Uint8Array(derivedBits);
}

export async function hashResetPassword(password: string): Promise<{
  passwordHash: string;
  passwordSalt: string;
  iterations: number;
}> {
  if (
    password.length < RESET_PASSWORD_MIN_LENGTH ||
    password.length > RESET_PASSWORD_MAX_LENGTH
  ) {
    throw new Error(
      `Şifre en az ${RESET_PASSWORD_MIN_LENGTH}, en fazla ${RESET_PASSWORD_MAX_LENGTH} karakter olmalıdır.`
    );
  }
  const salt = new Uint8Array(SALT_BYTE_LENGTH);
  window.crypto.getRandomValues(salt);
  const derived = await deriveKeyBytes(password, salt, RESET_PBKDF2_ITERATIONS);
  return {
    passwordHash: bytesToHex(derived),
    passwordSalt: bytesToHex(salt),
    iterations: RESET_PBKDF2_ITERATIONS,
  };
}

export async function verifyResetPassword(
  candidatePassword: string,
  storedHashHex: string,
  storedSaltHex: string,
  iterations: number
): Promise<boolean> {
  if (!candidatePassword || candidatePassword.length > RESET_PASSWORD_MAX_LENGTH) {
    return false;
  }
  const saltBytes = hexToBytes(storedSaltHex);
  const expectedHashBytes = hexToBytes(storedHashHex);
  if (!saltBytes || !expectedHashBytes) {
    return false;
  }
  const safeIterations = Math.min(600_000, Math.max(100_000, Math.round(iterations)));
  const derived = await deriveKeyBytes(candidatePassword, saltBytes, safeIterations);
  return constantTimeEqual(derived, expectedHashBytes);
}
