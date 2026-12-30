// Run: node --experimental-strip-types worker/security-headers.test.mts
import assert from 'node:assert/strict';
import { withSecurityHeaders } from './security-headers.ts';
const page = withSecurityHeaders(new Request('https://blytharbazaar.com/market'), new Response('<html>', { headers: { 'content-type': 'text/html' } }));
assert.equal(page.headers.get('x-frame-options'), 'SAMEORIGIN'); assert.equal(page.headers.get('content-security-policy'), "frame-ancestors 'self'");
assert.equal(page.headers.get('x-content-type-options'), 'nosniff'); assert.equal(await page.text(), '<html>');
const rooms = withSecurityHeaders(new Request('https://blytharbazaar.com/rooms/u/x'), new Response('x', { headers: { 'x-frame-options': 'DENY' } }));
assert.equal(rooms.headers.get('x-frame-options'), 'DENY'); assert.equal(rooms.headers.get('content-security-policy'), null);
const withCsp = withSecurityHeaders(new Request('https://blytharbazaar.com/'), new Response('', { headers: { 'content-security-policy': "img-src 'self'" } }));
assert.equal(withCsp.headers.get('content-security-policy'), "img-src 'self'; frame-ancestors 'self'");
const redir = withSecurityHeaders(new Request('https://blytharbazaar.com/x'), Response.redirect('https://blytharbazaar.com/y', 302));
assert.equal(redir.status, 302); assert.equal(redir.headers.get('location'), 'https://blytharbazaar.com/y');
console.log('security headers: ok');
