// Run: node rooms/test/hardening.mjs
import assert from 'node:assert/strict';
import { parseCookies } from '../src/util.js';
import { emailConfirmPage } from '../src/account-pages.js';

// A badly encoded cookie from anywhere on the domain must not throw.
const c = parseCookies(new Request('https://x/', { headers: { cookie: 'other=%E0%A4%A; rb_session=abc%2Bdef' } }));
assert.equal(c.other, '%E0%A4%A');
assert.equal(c.rb_session, 'abc+def');

// The emailed-link page can't be made to close its <script> from the URL.
const res = emailConfirmPage({ BASE_PATH: '/rooms', TURNSTILE_SITE_KEY: 'k' }, { base: '/rooms', user: null, setCookies: [] }, 'abc</script><script>alert(1)</script>');
const html = await res.text();
assert.ok(!html.includes('<script>alert(1)'), 'token reflected into the page');
assert.ok(html.includes('const T="abcscriptscriptalert1script"'));
console.log('hardening: all checks passed');
