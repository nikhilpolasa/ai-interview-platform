import { randomBytes } from 'node:crypto';
import { Router } from 'express';

// Small same-origin link consumers. A GET/scanner visit never redeems a token.
export function accountLinkPages() {
  const router = Router();
  for (const reset of [false, true]) {
    router.get(reset ? '/reset-password' : '/verify-email', (_req, res) => {
      const nonce = randomBytes(16).toString('base64');
      res.set({
        'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
      });
      const title = reset ? 'Choose a new password' : 'Verify your email';
      res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body><main><h1>${title}</h1><p>Confirm this action only if you requested it.</p><p><a href="/">Back to interview practice</a></p>
<p id="status" role="status" aria-live="polite" tabindex="-1"></p>
<form id="confirm">${reset ? '<p><label for="password">New password (12 to 128 characters)</label><br><input id="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></p><p><label for="repeat">Repeat new password</label><br><input id="repeat" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></p>' : ''}<button type="submit">${reset ? 'Update password' : 'Confirm email'}</button></form>
<noscript>JavaScript is needed to submit this secure link. Use the application recovery flow or contact support.</noscript></main>
<script nonce="${nonce}">
'use strict';
const reset = ${reset};
const parameters = new URLSearchParams(location.hash.slice(1));
let token = parameters.get('token') || '';
history.replaceState(null, '', location.pathname);
const form = document.getElementById('confirm');
const status = document.getElementById('status');
if (parameters.size !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
  token = ''; form.hidden = true; status.textContent = 'This link is invalid. Request a new link from the application.';
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  const password = reset ? document.getElementById('password').value : undefined;
  if (reset && password !== document.getElementById('repeat').value) { status.textContent = 'Passwords do not match.'; status.focus(); return; }
  const button = form.querySelector('button'); button.disabled = true;
  status.textContent = 'Processing your request…';
  try {
    const response = await fetch(reset ? '/auth/password-reset/confirm' : '/auth/email-verification/confirm', {
      method: 'POST', credentials: 'same-origin', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reset ? { token, password } : { token })
    });
    const result = await response.json();
    status.textContent = result.message || 'Request failed. Try again later.';
    if (response.ok) { token = ''; form.reset(); form.hidden = true; }
  } catch { status.textContent = 'Unable to complete the request. Try again later.'; }
  button.disabled = false; status.focus();
});
</script></body></html>`);
    });
  }
  return router;
}
