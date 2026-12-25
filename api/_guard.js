// Shared API guards. In-memory rate limiting is per serverless instance:
// a speed bump against casual abuse, not a distributed quota (see SECURITY.md).
const buckets = new Map();
export function clientIp(req) {
  // Vercel sets x-real-ip from the connection; x-forwarded-for's first entry
  // can be client-supplied, so it is never trusted for rate limiting.
  const ip = String(req.headers['x-real-ip'] || '').trim();
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : 'unknown';
}
export function rateLimit(req, key, limit, windowMs) {
  const now = Date.now(), id = key + ':' + clientIp(req);
  if (buckets.size > 5000) { // bound memory under IP-spray
    for (const [k, v] of buckets) if (!v.length || now - v[v.length - 1] > windowMs) buckets.delete(k);
    if (buckets.size > 5000) buckets.clear();
  }
  const list = (buckets.get(id) || []).filter(t => now - t < windowMs);
  list.push(now); buckets.set(id, list);
  return list.length <= limit;
}
export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser clients; auth/validation still apply
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
export function guard(req, res, { key, limit, windowMs }) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); res.status(405).json({ ok: false, error: 'Método não permitido.' }); return false; }
  if (!sameOrigin(req)) { res.status(403).json({ ok: false, error: 'Origem não permitida.' }); return false; }
  if (!rateLimit(req, key, limit, windowMs)) { res.status(429).json({ ok: false, error: 'Muitas tentativas. Aguarde e tente novamente.' }); return false; }
  return true;
}
export function parseBody(req) {
  let b = req.body || {};
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { return null; } }
  return b && typeof b === 'object' && !Array.isArray(b) ? b : null;
}
export const json = (res, status, payload) => res.status(status).json(payload);
export function supabaseEnv() {
  return {
    base: (process.env.SUPABASE_URL || '').replace(/\/$/, ''),
    anon: process.env.SUPABASE_ANON_KEY || '',
    service: process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  };
}
export async function verifiedUser(base, anon, req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || token.length > 5000) return null;
  const r = await fetch(base + '/auth/v1/user', { headers: { apikey: anon, Authorization: 'Bearer ' + token } });
  if (!r.ok) return null;
  const user = await r.json().catch(() => null);
  return user && user.id ? user : null;
}
