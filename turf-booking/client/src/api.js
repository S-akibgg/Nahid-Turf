// In the browser the dev server proxies /api to the Express server.
// Inside the Android WebView there is no proxy, so call the emulator's host machine.
const NATIVE_API = 'http://10.0.2.2:4000';

// Capacitor injects window.Capacitor into the native WebView. Read it from the
// global instead of importing @capacitor/core, which is not a dependency of the
// web client (importing it broke the Vite build).
export const isNative = () =>
  typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();

export const apiBase = () => {
  try {
    const custom = localStorage.getItem('turf_api_base');
    if (custom) return custom.replace(/\/$/, '');
  } catch { /* storage can be unavailable in private mode */ }
  return isNative() ? NATIVE_API : '';
};

// The WebView token is read through secureToken.js (device keystore when the
// native bridge exists, sessionStorage otherwise). The website uses an httpOnly
// cookie and never stores a token here.
import { getToken } from './secureToken.js';

export async function api(path, { method = 'GET', body } = {}) {
  const native = isNative();
  const token = native ? await getToken() : '';
  let res;
  try {
    res = await fetch(apiBase() + '/api' + path, {
      method,
      credentials: native ? 'omit' : 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(native && { 'X-Native-App': 'true' }),
        ...(token && { Authorization: 'Bearer ' + token }),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot reach the server. Open Server settings on the login screen and check the address.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export async function uploadReviewPhoto(bookingId, file) {
  const native = isNative();
  const token = native ? await getToken() : '';
  let res;
  try {
    res = await fetch(apiBase() + `/api/reviews/${bookingId}/photos`, {
      method: 'POST',
      credentials: native ? 'omit' : 'include',
      headers: {
        'Content-Type': 'application/octet-stream',
        ...(native && { 'X-Native-App': 'true' }),
        ...(token && { Authorization: 'Bearer ' + token }),
      },
      body: file,
    });
  } catch {
    throw new Error('Cannot reach the server. Check the server address and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Photo upload failed');
  return data;
}
