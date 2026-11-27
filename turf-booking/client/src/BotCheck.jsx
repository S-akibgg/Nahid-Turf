import { useEffect, useRef } from 'react';

const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';

export default function BotCheck({ onToken, resetKey = 0 }) {
  const target = useRef(null);
  const tokenCallback = useRef(onToken);
  tokenCallback.current = onToken;

  useEffect(() => {
    if (!siteKey || !target.current) return undefined;
    let cancelled = false;
    let widgetId;
    const render = () => {
      if (cancelled || !window.turnstile || !target.current) return;
      target.current.replaceChildren();
      widgetId = window.turnstile.render(target.current, {
        sitekey: siteKey,
        callback: (token) => tokenCallback.current(token),
        'expired-callback': () => tokenCallback.current(''),
        'error-callback': () => tokenCallback.current(''),
        theme: 'auto',
      });
    };
    if (window.turnstile) render();
    else {
      const script = document.querySelector('script[data-turnstile]') || document.createElement('script');
      if (!script.dataset.turnstile) {
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.dataset.turnstile = 'true';
        document.head.appendChild(script);
      }
      script.addEventListener('load', render);
    }
    return () => {
      cancelled = true;
      if (widgetId != null) window.turnstile?.remove(widgetId);
    };
  }, [resetKey]);

  return siteKey ? <div className="botCheck" ref={target} aria-label="Bot verification" /> : null;
}
