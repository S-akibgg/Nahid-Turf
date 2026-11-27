// One place for the WebView login token.
//
// On the normal website the token is an httpOnly cookie and this module is never
// used. Inside the Android/iOS WebView, a native host app can expose a small
// bridge backed by the device keystore (Keychain / Android Keystore):
//
//   window.NahidTurfSecureToken = {
//     get(key) -> Promise<string|null>,
//     set(key, value) -> Promise<void>,
//     remove(key) -> Promise<void>,
//   }
//
// If that bridge is missing, we fall back to sessionStorage (cleared when the
// app session ends). We never use localStorage for the token again.

const KEY = 'turf_session_token';
const bridge = () => (typeof window !== 'undefined' ? window.NahidTurfSecureToken : null);

export async function getToken() {
  const native = bridge();
  if (native?.get) {
    try {
      const value = await native.get(KEY);
      if (typeof value === 'string' && value) return value;
    } catch { /* bridge not ready — fall back */ }
  }
  try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; }
}

export async function setToken(value) {
  const native = bridge();
  if (native?.set) {
    try { await native.set(KEY, value); return; } catch { /* fall back */ }
  }
  try {
    if (value) sessionStorage.setItem(KEY, value);
    else sessionStorage.removeItem(KEY);
  } catch { /* private mode */ }
}

export async function clearToken() {
  const native = bridge();
  if (native?.remove) {
    try { await native.remove(KEY); } catch { /* fall back */ }
  }
  try { sessionStorage.removeItem(KEY); } catch { /* private mode */ }
  // Remove tokens written by older versions of the WebView.
  try { localStorage.removeItem('token'); sessionStorage.removeItem('token'); } catch { /* private mode */ }
}

export function takeLegacyToken() {
  let old = '';
  try { old = sessionStorage.getItem('token') || ''; sessionStorage.removeItem('token'); } catch { /* private mode */ }
  return old;
}
