// Password-based encryption for the admin key (PBKDF2-SHA256 + AES-GCM).
window.BakkrCrypto = (() => {
  const ITER = 600000;
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0));
  async function derive(pass, salt, iter) {
    const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
  }
  async function seal(user, pass, payload) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const k = await derive(pass, salt, ITER);
    const ct = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: enc.encode(user.toLowerCase())}, k, enc.encode(JSON.stringify(payload))));
    return {v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct)};
  }
  async function open(box, user, pass) {
    const k = await derive(pass, unb64(box.salt), box.iter);
    const pt = await crypto.subtle.decrypt({name: 'AES-GCM', iv: unb64(box.iv), additionalData: enc.encode(user.toLowerCase())}, k, unb64(box.ct));
    return JSON.parse(dec.decode(pt));
  }
  return {seal, open, b64, unb64, enc, dec};
})();
