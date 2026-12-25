import { guard, parseBody, json, supabaseEnv, verifiedUser } from './_guard.js';

// Sinal (ex.: 50%) pago via Pix direto para a lojista. Config fica na tabela
// settings (server-only), chave deposit:<slug>, sem precisar de migração.
// mode: 'off' | 'optional' (cliente escolhe) | 'required' (obrigatório).
export const DEPOSIT_MINUTES = 30;
export function depositCalc(total, percent) {
  total = Number(total); percent = Number(percent);
  if (!(total > 0) || !(percent > 0) || percent > 100) return null;
  const amount = Math.round(total * percent) / 100;
  return { total, percent, amount, remaining: Math.round((total - amount) * 100) / 100 };
}
export function normalizeDeposit(v) {
  if (!v || typeof v !== 'object') return { mode: 'off', percent: 50, pix_key: '', pix_name: '' };
  const mode = ['off', 'optional', 'required'].includes(v.mode) ? v.mode : 'off';
  const percent = Math.min(100, Math.max(1, Number(v.percent) || 50));
  return { mode, percent, pix_key: String(v.pix_key || '').trim().slice(0, 140), pix_name: String(v.pix_name || '').trim().slice(0, 80) };
}
export const depositActive = c => c.mode !== 'off' && !!c.pix_key && !!c.pix_name;
const H = key => ({ apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=representation' });
async function db(base, key, path, method = 'GET', body) {
  const r = await fetch(base + '/rest/v1/' + path, { method, headers: H(key), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => null) };
}
export async function readDeposit(base, key, slug) {
  const r = await db(base, key, 'settings?select=value&key=eq.' + encodeURIComponent('deposit:' + slug) + '&limit=1');
  const row = Array.isArray(r.data) ? r.data[0] : null;
  try { return normalizeDeposit(row ? JSON.parse(row.value) : null); } catch { return normalizeDeposit(null); }
}
// Libera reservas aguardando sinal há mais de 30 min (slot volta a ficar livre).
export async function expireDeposits(base, key, slug) {
  const cutoff = new Date(Date.now() - DEPOSIT_MINUTES * 60000).toISOString();
  await db(base, key, `bookings?company_slug=eq.${encodeURIComponent(slug)}&status=eq.awaiting_deposit&created_at=lt.${encodeURIComponent(cutoff)}`,
    'PATCH', { status: 'cancelled' }).catch(() => {});
}
export default async function handler(req, res) {
  if (!guard(req, res, { key: 'deposit', limit: 30, windowMs: 600000 })) return;
  const b = parseBody(req); if (!b) return json(res, 400, { ok: false, error: 'JSON inválido.' });
  const { base, anon, service } = supabaseEnv();
  if (!base || !service) return json(res, 503, { ok: false, error: 'Serviço temporariamente indisponível.' });
  try {
    if (b.action === 'public-config') {
      if (!/^[a-z0-9]{2,60}$/.test(String(b.slug || ''))) return json(res, 400, { ok: false, error: 'Link inválido.' });
      const c = await readDeposit(base, service, b.slug);
      return json(res, 200, { ok: true, deposit: depositActive(c) ? c : { mode: 'off', percent: c.percent } });
    }
    // Daqui pra baixo: só lojista logada, dona da empresa.
    const user = anon ? await verifiedUser(base, anon, req) : null;
    if (!user) return json(res, 401, { ok: false, error: 'Sessão inválida. Entre novamente.' });
    const comp = await db(base, service, 'companies?select=slug&owner_user_id=eq.' + encodeURIComponent(user.id) + '&limit=1');
    const slug = Array.isArray(comp.data) ? comp.data[0]?.slug : null;
    if (!slug) return json(res, 404, { ok: false, error: 'Empresa não encontrada.' });
    if (b.action === 'get') return json(res, 200, { ok: true, deposit: await readDeposit(base, service, slug) });
    if (b.action === 'save') {
      const c = normalizeDeposit(b.deposit);
      if (c.mode !== 'off' && (!c.pix_key || c.pix_name.length < 2))
        return json(res, 400, { ok: false, error: 'Para ativar o sinal, informe sua chave Pix e o nome do recebedor.' });
      const up = await fetch(base + '/rest/v1/settings?on_conflict=key', { method: 'POST',
        headers: { ...H(service), Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify({ key: 'deposit:' + slug, value: JSON.stringify(c) }) });
      if (!up.ok) {
        const p = await fetch(base + '/rest/v1/settings?key=eq.' + encodeURIComponent('deposit:' + slug),
          { method: 'PATCH', headers: H(service), body: JSON.stringify({ value: JSON.stringify(c) }) });
        const rows = await p.json().catch(() => []);
        if (!p.ok || !Array.isArray(rows) || !rows.length) {
          const ins = await db(base, service, 'settings', 'POST', { key: 'deposit:' + slug, value: JSON.stringify(c) });
          if (!ins.ok) return json(res, 500, { ok: false, error: 'Não foi possível salvar o sinal.' });
        }
      }
      return json(res, 200, { ok: true, deposit: c });
    }
    if (b.action === 'confirm') {
      if (!/^[0-9a-f-]{36}$/i.test(String(b.booking_id || ''))) return json(res, 400, { ok: false, error: 'Agendamento inválido.' });
      await expireDeposits(base, service, slug);
      const r = await db(base, service,
        `bookings?id=eq.${encodeURIComponent(b.booking_id)}&company_slug=eq.${encodeURIComponent(slug)}&status=eq.awaiting_deposit`,
        'PATCH', { status: 'confirmed' });
      if (!r.ok || !Array.isArray(r.data) || !r.data.length)
        return json(res, 409, { ok: false, error: 'Reserva não está aguardando sinal (pode ter expirado).' });
      return json(res, 200, { ok: true });
    }
    return json(res, 400, { ok: false, error: 'Ação inválida.' });
  } catch (_) { return json(res, 500, { ok: false, error: 'Falha interna. Tente novamente.' }); }
}
