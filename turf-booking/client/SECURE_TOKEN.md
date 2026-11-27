# WebView token storage (for the native app developer)

The website uses an `httpOnly` cookie and never keeps a login token in browser storage.

Inside the Android/iOS WebView, the login token is handled by `src/secureToken.js`:

1. If `window.NahidTurfSecureToken` exists, the module calls it. Implement this
   bridge in the native host using the device keystore (iOS Keychain /
   Android Keystore):

   ```js
   window.NahidTurfSecureToken = {
     get(key)    -> Promise<string|null>,
     set(key, value) -> Promise<void>,
     remove(key) -> Promise<void>,
   };
   ```

   Use the key `turf_session_token`. Inject the bridge **before** the web app
   loads (for example via `addJavascriptInterface` on Android or a
   `WKWebView` script message handler with an early script injection on iOS).

2. If the bridge is missing, the module falls back to `sessionStorage`, which
   is cleared when the app session ends.

`localStorage` is never used for the token. Old tokens written by earlier
builds are removed on startup.

If you later add `@capacitor/core` / a secure-storage plugin, expose it through
this same bridge instead of changing `api.js` or `App.jsx`.
