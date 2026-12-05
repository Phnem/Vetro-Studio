/* Billing, shared by api.html (API keys) and subscription.html (Vetro app subscription).
   - BASE: the billing Worker. No key and no secrets: it is protected by CORS (only this site), rate limits and server-side checks.
   - ON: the owner's go-ahead to sell to the public. While it is false, every pay button stays disabled ("soon").
     Open a page with ?pay=1 to try the live flow before the go-ahead (the owner's real test payments).
   - health(): GET /health once per page; null when the Worker does not answer, and then no payment is shown.
   Contract: docs/billing-front.md. */
(() => {
  'use strict';

  const BASE = 'https://billing.vetrostudio.bid/v1/billing';
  const ON = false;
  let preview = false;
  try { preview = new URLSearchParams(location.search).get('pay') === '1'; } catch (e) { /* ignore */ }

  let cached = null;
  const health = () => {
    if (!cached) {
      cached = fetch(`${BASE}/health`, { credentials: 'omit', cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => (d && d.ok === true ? d : null))
        .catch(() => null);
    }
    return cached;
  };

  window.VetroBilling = { BASE, open: ON || preview, health };
})();
