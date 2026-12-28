// Basic protections for the main site's pages: no framing by other sites
// (clickjacking), no MIME sniffing, and no full URLs leaked to other sites in
// the Referer header. The room board (/rooms) sets its own, stricter set, and
// headers a response already has are left alone.
const SECURITY_HEADERS: Record<string, string> = {
  'x-frame-options': 'SAMEORIGIN',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

export function withSecurityHeaders(request: Request, res: Response): Response {
  const path = new URL(request.url).pathname;
  if (path === '/rooms' || path.startsWith('/rooms/')) return res;
  if (res.status === 101) return res; // websocket upgrade: leave untouched
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
  const csp = out.headers.get('content-security-policy');
  if (!csp) out.headers.set('content-security-policy', "frame-ancestors 'self'");
  else if (!/frame-ancestors/i.test(csp)) out.headers.set('content-security-policy', csp + "; frame-ancestors 'self'");
  return out;
}
