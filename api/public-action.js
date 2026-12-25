import crypto from 'crypto';
import { guard, parseBody, json, supabaseEnv } from './_guard.js';
import { readDeposit, depositActive, depositCalc, expireDeposits, DEPOSIT_MINUTES } from './deposit.js';

// Public writes (booking + support) go through here so they are validated and
// rate-limited server-side; anon has no direct INSERT on these tables anymore.
const digits = s => String(s ?? '').replace(/\D/g, '');
export function spToday(offsetDays = 0) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const v = Object.fromEntries(p.map(x => [x.type, x.value]));
  const d = new Date(Date.UTC(+v.year, +v.month - 1, +v.day + offsetDays));
  return d.toISOString().slice(0, 10);
}
export function validBooking(b) {
  return typeof b.slug === 'string' && /^[a-z0-9]{2,60}$/.test(b.slug)
    && typeof b.service_name === 'string' && b.service_name.trim().length >= 2 && b.service_name.trim().length <= 80
    && typeof b.client_name === 'string' && b.client_name.trim().length >= 2 && b.client_name.trim().length <= 120
    && /^[0-9]{10,13}$/.test(digits(b.client_whatsapp))
    && typeof b.booking_date === 'string' && b.booking_date >= spToday() && b.booking_date <= spToday(90)
    && typeof b.booking_time === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(b.booking_time);
}
export function validSupport(b) {
  return typeof b.name === 'string' && b.name.trim().length >= 2 && b.name.trim().length <= 120
    && /^[0-9]{10,13}$/.test(digits(b.whatsapp))
    && typeof b.message === 'string' && b.message.trim().length >= 2 && b.message.trim().length <= 3000;
}
async function db(base, key, path, method = 'GET', body) {
  const r = await fetch(base + '/rest/v1/' + path, {
    method,
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const data = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, data };
}
export default async function handler(req, res) {
  const b = parseBody(req);
  const isSupport = b?.action === 'support';
  if (!guard(req, res, isSupport
    ? { key: 'support', limit: 5, windowMs: 3600000 }
    : { key: 'booking', limit: 10, windowMs: 600000 })) return;
  if (!b) return json(res, 400, { ok: false, error: 'JSON inválido.' });
  const { base, service } = supabaseEnv();
  if (!base || !service) return json(res, 503, { ok: false, error: 'Serviço temporariamente indisponível.' });
  try {
    if (isSupport) {
      if (!validSupport(b)) return json(res, 400, { ok: false, error: 'Confira nome, WhatsApp e mensagem.' });
      const protocol = 'SUP' + crypto.randomBytes(4).toString('hex').toUpperCase();
      const r = await db(base, service, 'support_requests', 'POST',
        { name: b.name.trim(), whatsapp: digits(b.whatsapp), message: b.message.trim(), protocol, status: 'open' });
      if (!r.ok) return json(res, 500, { ok: false, error: 'Erro ao enviar suporte.' });
      return json(res, 201, { ok: true, protocol });
    }
    if (b.action !== 'book') return json(res, 400, { ok: false, error: 'Ação inválida.' });
    if (!validBooking(b)) return json(res, 400, { ok: false, error: 'Confira nome, WhatsApp, data e horário.' });
    const slug = encodeURIComponent(b.slug);
    const comp = await db(base, service, `companies?select=slug,status,paid_until&slug=eq.${slug}&limit=1`);
    const c = Array.isArray(comp.data) ? comp.data[0] : null;
    if (!c || c.status !== 'active' || (c.paid_until && c.paid_until < spToday()))
      return json(res, 404, { ok: false, error: 'Negócio indisponível para agendamento.' });
    const svc = await db(base, service, `services?select=name,price&company_slug=eq.${slug}&active=eq.true&name=eq.${encodeURIComponent(b.service_name.trim())}&limit=1`);
    if (!Array.isArray(svc.data) || !svc.data.length)
      return json(res, 400, { ok: false, error: 'Serviço indisponível.' });
    await expireDeposits(base, service, b.slug);
    const dep = await readDeposit(base, service, b.slug);
    const price = Number(svc.data[0].price);
    const wantDeposit = depositActive(dep) && price > 0 && (dep.mode === 'required' || b.pay_deposit === true);
    const calc = wantDeposit ? depositCalc(price, dep.percent) : null;
    if (calc) {
      const pend = await db(base, service, `bookings?select=id&company_slug=eq.${slug}&client_whatsapp=eq.${digits(b.client_whatsapp)}&status=eq.awaiting_deposit`);
      if (Array.isArray(pend.data) && pend.data.length >= 2)
        return json(res, 429, { ok: false, error: 'Você já tem reservas aguardando sinal. Pague ou aguarde expirar.' });
    }
    const code = crypto.randomBytes(6).toString('hex').toUpperCase(); // 48-bit, server-chosen
    const r = await db(base, service, 'bookings', 'POST', {
      company_slug: b.slug, service_name: b.service_name.trim(), client_name: b.client_name.trim(),
      client_whatsapp: digits(b.client_whatsapp), booking_date: b.booking_date,
      booking_time: b.booking_time, code, status: calc ? 'awaiting_deposit' : 'confirmed'
    });
    if (!r.ok) {
      const msg = String(r.data?.message || '');
      if (r.status === 409 || msg.includes('indisponível') || msg.includes('bloqueado') || r.data?.code === '23P01' || r.data?.code === '23505')
        return json(res, 409, { ok: false, error: 'Horário acabou de ser ocupado. Escolha outro.' });
      return json(res, 500, { ok: false, error: 'Erro ao confirmar agendamento. Tente novamente.' });
    }
    return json(res, 201, { ok: true, code, status: calc ? 'awaiting_deposit' : 'confirmed',
      ...(calc ? { deposit: { ...calc, pix_key: dep.pix_key, pix_name: dep.pix_name, minutes: DEPOSIT_MINUTES,
        expires_at: new Date(Date.now() + DEPOSIT_MINUTES * 60000).toISOString() } } : {}) });
  } catch (_) { return json(res, 500, { ok: false, error: 'Falha interna. Tente novamente.' }); }
}
