const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
test('Pix QR é local: nenhum terceiro recebe chave/valor',()=>{
  assert.doesNotMatch(read('app.js'),/qrserver/);
  assert.match(read('app.js'),/qrcode\(0,'M'\)/);
  assert.doesNotMatch(read('vercel.json'),/qrserver/);
});
test('superfície pública: RPC por slug + escrita via servidor',()=>{
  const m=read('supabase/migrations/20261224230000_public_surface.sql');
  assert.match(m,/revoke all on public\.companies, public\.services, public\.bookings,\s+public\.blocks, public\.support_requests from anon/);
  assert.match(m,/create or replace function public\.public_booking_page/);
  assert.doesNotMatch(m,/owner_name|plan_value', c\.|owner_user_id', c\./);
  const app=read('app.js');
  assert.match(app,/rpc\('public_booking_page'/);
  assert.doesNotMatch(app,/from\('support_requests'\)\.insert/);
  assert.doesNotMatch(app,/company_slug:bk\.company\.slug.*from\('bookings'\)|from\('bookings'\)\.insert\(\{company_slug:bk/);
});
test('pagamento não altera plano antes da aprovação do Master',()=>{
  const m=read('supabase/migrations/20261224230000_public_surface.sql');
  const rpc=m.slice(m.indexOf('request_agendago_payment'));
  assert.doesNotMatch(rpc,/update public\.companies/);
  assert.match(read('api/master-data.js'),/status=eq\.pending/);
  assert.match(read('api/master-data.js'),/já ativa neste período/);
});
test('rate limit não confia em x-forwarded-for e APIs checam origem',()=>{
  for(const f of ['api/booking-action.js','api/master-auth.js','api/master-data.js','api/payment-request.js','api/tenant-signup.js','api/public-action.js'])
    assert.doesNotMatch(read(f),/x-forwarded-for/,f);
  assert.match(read('api/_guard.js'),/x-real-ip/);
  assert.match(read('api/_guard.js'),/sameOrigin/);
});
test('cadastro exige e-mail confirmado; código de agendamento 48-bit',async()=>{
  assert.match(read('api/tenant-signup.js'),/email_confirmed_at/);
  const {secureBookingCode}=require('../app.js');
  assert.match(secureBookingCode(),/^[0-9A-F]{12}$/);
  const pa=await import('../api/public-action.js');
  const today=pa.spToday();
  assert.equal(pa.validBooking({slug:'salao',service_name:'Corte',client_name:'Ana',client_whatsapp:'61999999999',booking_date:today,booking_time:'10:00'}),true);
  assert.equal(pa.validBooking({slug:'salao',service_name:'Corte',client_name:'Ana',client_whatsapp:'61999999999',booking_date:pa.spToday(365),booking_time:'10:00'}),false);
  assert.equal(pa.validBooking({slug:'../x',service_name:'Corte',client_name:'Ana',client_whatsapp:'61999999999',booking_date:today,booking_time:'25:00'}),false);
  assert.equal(pa.validSupport({name:'Ana',whatsapp:'61999999999',message:'oi'}),true);
  assert.equal(pa.validSupport({name:'Ana',whatsapp:'123',message:'oi'}),false);
});
test('sem segredos óbvios no repo',()=>{
  const files=['app.js','index.html','vercel.json','.env.example',...fs.readdirSync(path.join(__dirname,'../api')).map(f=>'api/'+f)];
  for(const f of files)assert.doesNotMatch(read(f),/eyJ[A-Za-z0-9_-]{30,}|sbp_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|-----BEGIN/,f);
});
test('teste grátis 5 dias só novas contas; expira e Master converte',async()=>{
  const ts=await import('../api/tenant-signup.js');
  assert.equal(ts.TRIAL_DAYS,5);
  const d=ts.spDatePlus(5);assert.match(d,/^\d{4}-\d{2}-\d{2}$/);
  assert.ok(d>ts.spDatePlus(0)&&d<ts.spDatePlus(6));
  const signup=read('api/tenant-signup.js');
  assert.match(signup,/status:'active',paid_until:spDatePlus\(TRIAL_DAYS\)/);
  assert.match(signup,/status:'trial'/);
  assert.match(signup,/já possui uma empresa/); // 1 trial por conta
  const master=read('api/master-data.js');
  assert.match(master,/isTrial=s\?\.status==='trial'/);
  assert.match(master,/addMonths\(isTrial&&c\.paid_until/);
  // bloqueio pós-trial já existe: paid_until vencido barra booking público
  assert.match(read('api/public-action.js'),/c\.paid_until < spToday\(\)/);
  assert.match(read('app.js'),/teste grátis ativo até/);
  assert.match(read('app.js'),/dia\(s\) de teste/);
});
