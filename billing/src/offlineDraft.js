const storageKey = 'petals-encrypted-draft-v1';
const day = 24 * 60 * 60 * 1000;
const encode = new TextEncoder();
const decode = new TextDecoder();
const toBase64 = (bytes) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
const fromBase64 = (value) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
const context = (owner, expires) => encode.encode(JSON.stringify([storageKey, owner, expires]));

async function draftKey(passphrase, salt) {
  const material = await crypto.subtle.importKey('raw', encode.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export function readOfflineDraft() {
  const stored = localStorage.getItem(storageKey);
  if (!stored) return null;
  let expires;
  try { expires = JSON.parse(stored).expires; } catch { /* Remove unreadable data below. */ }
  const now = Date.now();
  if (Number.isSafeInteger(expires) && expires > now && expires <= now + day) return stored;
  discardOfflineDraft(stored);
  return null;
}

export function discardOfflineDraft(stored) {
  if (stored && localStorage.getItem(storageKey) === stored) localStorage.removeItem(storageKey);
}

export async function saveOfflineDraft(owner, passphrase, draft) {
  if (passphrase.length < 14 || passphrase.length > 128) {
    throw new Error('Use a separate draft passphrase between 14 and 128 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const expires = Date.now() + day;
  const key = await draftKey(passphrase, salt);
  const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context(owner, expires) },
    key, encode.encode(JSON.stringify(draft)));
  const stored = JSON.stringify({ expires, salt: toBase64(salt), iv: toBase64(iv), bytes: toBase64(new Uint8Array(bytes)) });
  localStorage.setItem(storageKey, stored);
  return stored;
}

export async function unlockOfflineDraft(owner, passphrase, stored) {
  if (!stored || stored !== readOfflineDraft()) throw new Error('This encrypted draft is no longer available.');
  try {
    const { expires, salt, iv, bytes } = JSON.parse(stored);
    const key = await draftKey(passphrase, fromBase64(salt));
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv), additionalData: context(owner, expires) },
      key, fromBase64(bytes));
    if (stored !== readOfflineDraft()) throw new Error();
    return JSON.parse(decode.decode(plaintext));
  } catch {
    throw new Error('This draft could not be unlocked. Check its passphrase.');
  }
}
