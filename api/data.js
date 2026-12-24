import crypto from 'crypto';
// AgendaGo server API: browser nunca acessa tabelas direto.
// Usa SUPABASE_SERVICE_ROLE_KEY (produção, com RLS fechado) ou anon (piloto).
const URL_=process.env.SUPABASE_URL||'',KEY=process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_ANON_KEY||'';
const SECRET=process.env.SESSION_SECRET||process.env.MASTER_PASSWORD||'';
const PLANS={1:15,3:39,12:149};
const THEME_SERVICES={salao:[['Escova',60],['Corte feminino',60],['Coloração',120],['Hidratação',60]],barbearia:[['Corte',40],['Barba',30],['Corte + barba',70],['Pezinho',15]],manicure:[['Manicure',45],['Pedicure',60],['Mão e pé',90],['Alongamento',120]],estetica:[['Limpeza de pele',60],['Massagem relaxante',60],['Drenagem',60]],clinica:[['Consulta',40],['Retorno',30],['Avaliação',40]],personal:[['Treino personal',60],['Avaliação física',45]],pet:[['Banho',60],['Banho e tosa',90],['Tosa higiênica',40]],oficina:[['Troca de óleo',40],['Revisão',120],['Alinhamento',60]],aulas:[['Aula experimental',60],['Aula particular',60]],outro:[['Atendimento',60]]};
const HOURS={salao:[9,19],barbearia:[9,20],manicure:[9,19],estetica:[9,19],clinica:[8,18],personal:[6,21],pet:[9,18],oficina:[8,18],aulas:[8,21],outro:[9,18]};
const hits=new Map();
function rate(req,key,max,ms=60000){const ip=String(req.headers['x-forwarded-for']||'').split(',')[0]||'local',k=ip+':'+key,now=Date.now();
 const a=(hits.get(k)||[]).filter(t=>now-t<ms);a.push(now);hits.set(k,a);return a.length<=max}
async function db(path,method='GET',body,prefer){const r=await fetch(URL_+'/rest/v1/'+path,{method,headers:{apikey:KEY,Authorization:'Bearer '+KEY,'Content-Type':'application/json',...(prefer?{Prefer:prefer}:{})},body:body?JSON.stringify(body):undefined});
 const t=await r.text();let j=null;try{j=t?JSON.parse(t):null}catch{} if(!r.ok)throw Object.assign(new Error(j?.message||'Erro no banco'),{status:r.status,code:j?.code});return j}
const one=async p=>(await db(p+'&limit=1'))?.[0]||null;
const enc=encodeURIComponent;
const str=(v,max=200)=>String(v??'').trim().slice(0,max);
const digits=v=>String(v||'').replace(/\D/g,'');
const validSlug=s=>/^[a-z0-9]{3,40}$/.test(s);
const validUser=s=>/^[a-z0-9._-]{3,40}$/.test(s);
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
function addMonths(dateStr,months){const d=dateStr?new Date(dateStr+'T12:00:00'):new Date();const day=d.getDate();d.setDate(1);d.setMonth(d.getMonth()+months);const last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();d.setDate(Math.min(day,last));return d.toISOString().slice(0,10)}
// senhas: scrypt com salt; legado sha256 aceito 1x e migrado no login
function hashPass(p){const salt=crypto.randomBytes(16).toString('hex');return 'scrypt$'+salt+'$'+crypto.scryptSync(p,salt,32).toString('hex')}
function verifyPass(p,stored){if(!stored)return false;
 if(stored.startsWith('scrypt$')){const[,salt,h]=stored.split('$');const got=crypto.scryptSync(p,salt,32);return h.length===got.toString('hex').length&&crypto.timingSafeEqual(got,Buffer.from(h,'hex'))}
 const legacy=crypto.createHash('sha256').update(p).digest('hex');return stored.length===legacy.length&&crypto.timingSafeEqual(Buffer.from(stored),Buffer.from(legacy))}
function sign(payload){const body=Buffer.from(JSON.stringify({...payload,exp:Date.now()+7*864e5})).toString('base64url');
 return body+'.'+crypto.createHmac('sha256',SECRET).update(body).digest('hex')}
function verifyToken(t,role){try{const[body,sig]=String(t||'').split('.');if(!body||!sig||!SECRET)return null;
 const want=crypto.createHmac('sha256',SECRET).update(body).digest('hex');
 if(sig.length!==want.length||!crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(want)))return null;
 const p=JSON.parse(Buffer.from(body,'base64url').toString());return p.exp>Date.now()&&p.role===role?p:null}catch{return null}}
function masterOk(t){const pass=process.env.MASTER_PASSWORD||'';if(!pass)return false;const[exp,sig]=String(t||'').split('.');
 if(!exp||!sig||+exp<Date.now())return false;const want=crypto.createHmac('sha256',pass).update(exp).digest('hex');
 return sig.length===want.length&&crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(want))}
const pubCompany=c=>c&&({slug:c.slug,name:c.name,segment:c.segment,whatsapp:c.whatsapp,status:c.status,paid_until:c.paid_until,plan_months:c.plan_months,plan_value:c.plan_value});
const active=c=>c&&c.status==='active'&&!(c.paid_until&&c.paid_until<today());
const mins=t=>{const m=String(t||'').match(/^(\d{1,2}):(\d{2})/);return m?+m[1]*60+ +m[2]:-1};
async function servicesFor(c){let s=await db(`services?company_slug=eq.${enc(c.slug)}&active=eq.true&select=id,name,duration_min,price,active`);
 if(!s.length)s=(THEME_SERVICES[c.segment]||THEME_SERVICES.outro).map(([name,duration_min])=>({name,duration_min,price:null}));return s}
async function checkSlot(c,serviceName,date,time){if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<today())return'Data inválida ou passada.';
 const services=await servicesFor(c),svc=services.find(s=>s.name===serviceName);if(!svc)return'Serviço inválido.';
 const start=mins(time),dur=Math.max(15,Math.min(480,+svc.duration_min||60)),[open,close]=HOURS[c.segment]||HOURS.outro;
 if(start<open*60||start+dur>close*60)return'Horário fora do funcionamento.';
 if(date===today()){const now=new Date(new Date().toLocaleString('en-US',{timeZone:'America/Sao_Paulo'}));if(start<=now.getHours()*60+now.getMinutes())return'Horário já passou.'}
 const bookings=await db(`bookings?company_slug=eq.${enc(c.slug)}&booking_date=eq.${date}&status=neq.cancelled&select=booking_time,service_name`);
 for(const b of bookings){const bs=mins(b.booking_time),known=services.find(s=>s.name===b.service_name),be=bs+Math.max(15,+known?.duration_min||60);
  if(start<be&&bs<start+dur)return'Horário ocupado.'}
 const blocks=await db(`blocks?company_slug=eq.${enc(c.slug)}&select=*`);
 const dow=new Date(date+'T12:00:00').getDay();
 for(const b of blocks){const applies=b.weekly?(b.block_date&&date>=b.block_date&&new Date(b.block_date+'T12:00:00').getDay()===dow):b.block_date===date;
  if(!applies)continue;if(!b.start_time)return'Dia bloqueado.';
  if(start<mins(b.end_time||'23:59')&&mins(b.start_time)<start+dur)return'Horário bloqueado.'}
 return null}
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({ok:false,error:'Método não permitido.'});
 if(!URL_||!KEY||!SECRET)return res.status(503).json({ok:false,error:'Servidor ainda não configurado.'});
 let b=req.body||{};if(typeof b==='string'){try{b=JSON.parse(b)}catch{b={}}}
 const fail=(s,e)=>res.status(s).json({ok:false,error:e});
 try{
  switch(b.action){
  case 'companyPage':{const slug=str(b.slug,40);if(!validSlug(slug))return fail(400,'Link inválido.');
   const c=await one(`companies?slug=eq.${enc(slug)}&select=*`);if(!c)return res.json({ok:true,company:null});
   if(!active(c))return res.json({ok:true,company:pubCompany(c),services:[],bookings:[],blocks:[]});
   const [services,bookings,blocks]=await Promise.all([servicesFor(c),
    db(`bookings?company_slug=eq.${enc(slug)}&status=neq.cancelled&booking_date=gte.${today()}&select=booking_date,booking_time,service_name,status`),
    db(`blocks?company_slug=eq.${enc(slug)}&select=block_date,start_time,end_time,weekly`)]);
   return res.json({ok:true,company:pubCompany(c),services,bookings,blocks})}
  case 'support':{if(!rate(req,'support',5))return fail(429,'Muitos envios. Aguarde um minuto.');
   const name=str(b.name,80),whatsapp=digits(b.whatsapp),message=str(b.message,1000);
   if(!name||whatsapp.length<10||whatsapp.length>13||!message)return fail(400,'Confira nome, WhatsApp e mensagem.');
   const protocol='SUP'+crypto.randomBytes(3).toString('hex').toUpperCase();
   await db('support_requests','POST',{name,whatsapp,message,protocol});return res.json({ok:true,protocol})}
  case 'signup':{if(!rate(req,'signup',5,3600000))return fail(429,'Muitos cadastros. Aguarde.');
   const slug=str(b.slug,40),username=str(b.username,40).toLowerCase(),segment=str(b.segment,20);
   const months=+b.plan_months,value=PLANS[months];
   if(!validSlug(slug)||!validUser(username)||!THEME_SERVICES[segment]||!value)return fail(400,'Dados inválidos.');
   if(String(b.password||'').length<8)return fail(400,'Senha com pelo menos 8 caracteres.');
   const company=str(b.company,80),owner=str(b.owner,80),whatsapp=digits(b.whatsapp);
   const services=(Array.isArray(b.services)?b.services:[]).map(s=>str(s,80)).filter(Boolean).slice(0,20);
   if(!company||!owner||whatsapp.length<10||whatsapp.length>13||!services.length)return fail(400,'Confira empresa, responsável, WhatsApp e serviços.');
   const existingCo=await one(`companies?slug=eq.${enc(slug)}&select=*`),existingUser=await one(`lojistas?username=eq.${enc(username)}&select=*`);
   if(existingCo||existingUser){ // retry idempotente: mesma empresa+usuário+senha devolve a conta
    if(existingCo&&existingUser&&existingUser.company_slug===slug&&verifyPass(String(b.password),existingUser.password_hash)){
     const sgn=await one(`signups?slug=eq.${enc(slug)}&order=created_at.desc&select=protocol`);
     return res.json({ok:true,protocol:sgn?.protocol||'',company:pubCompany(existingCo),token:sign({role:'lojista',username,slug})})}
    return fail(409,existingCo?'Esse nome de link já existe. Ajuste o nome da empresa.':'Usuário já existe. Escolha outro ou faça login.')}
   const protocol='AG'+crypto.randomBytes(3).toString('hex').toUpperCase();
   await db('companies','POST',{slug,name:company,segment,owner_name:owner,whatsapp,plan_months:months,plan_value:value,status:'pending'});
   try{await db('lojistas','POST',{company_slug:slug,username,password_hash:hashPass(String(b.password)),temporary:false});
    await db('signups','POST',{company_name:company,slug,segment,owner_name:owner,whatsapp,plan_months:months,plan_value:value,services,protocol,status:'pending'})}
   catch(e){await db(`companies?slug=eq.${enc(slug)}`,'DELETE').catch(()=>{});throw e}
   const c=await one(`companies?slug=eq.${enc(slug)}&select=*`);
   return res.json({ok:true,protocol,company:pubCompany(c),token:sign({role:'lojista',username,slug})})}
  case 'login':{if(!rate(req,'login',10))return fail(429,'Muitas tentativas. Aguarde um minuto.');
   const username=str(b.username,40).toLowerCase();
   const u=validUser(username)?await one(`lojistas?username=eq.${enc(username)}&select=*`):null;
   if(!u||!verifyPass(String(b.password||''),u.password_hash))return fail(401,'Usuário ou senha incorretos.');
   if(!u.password_hash.startsWith('scrypt$'))await db(`lojistas?username=eq.${enc(username)}`,'PATCH',{password_hash:hashPass(String(b.password))});
   const c=await one(`companies?slug=eq.${enc(u.company_slug)}&select=*`);if(!c)return fail(404,'Empresa não encontrada.');
   return res.json({ok:true,company:pubCompany(c),token:sign({role:'lojista',username,slug:c.slug})})}
  case 'book':{if(!rate(req,'book',10))return fail(429,'Muitos agendamentos. Aguarde um minuto.');
   const slug=str(b.slug,40),c=validSlug(slug)?await one(`companies?slug=eq.${enc(slug)}&select=*`):null;
   if(!active(c))return fail(403,'Agendamento indisponível para este negócio.');
   const name=str(b.name,80),whatsapp=digits(b.whatsapp);
   if(!name||whatsapp.length<10||whatsapp.length>13)return fail(400,'Confira nome e WhatsApp.');
   const err=await checkSlot(c,str(b.service,80),str(b.date,10),str(b.time,5));if(err)return fail(409,err);
   const code=crypto.randomBytes(4).toString('hex').toUpperCase();
   await db('bookings','POST',{company_slug:slug,service_name:str(b.service,80),client_name:name,client_whatsapp:whatsapp,booking_date:b.date,booking_time:b.time,code,status:'confirmed'});
   return res.json({ok:true,code})}
  case 'lookup':{if(!rate(req,'lookup',10))return fail(429,'Muitas consultas. Aguarde um minuto.');
   const slug=str(b.slug,40),code=str(b.code,12).toUpperCase(),whatsapp=digits(b.whatsapp);
   const bk=validSlug(slug)?await one(`bookings?company_slug=eq.${enc(slug)}&code=eq.${enc(code)}&select=*`):null;
   if(!bk||digits(bk.client_whatsapp)!==whatsapp)return fail(404,'Não encontrado. Confira código e WhatsApp.');
   return res.json({ok:true,booking:{id:bk.id,service_name:bk.service_name,booking_date:bk.booking_date,booking_time:bk.booking_time,status:bk.status}})}
  case 'cancelBooking':{if(!rate(req,'lookup',10))return fail(429,'Muitas tentativas. Aguarde um minuto.');
   const slug=str(b.slug,40),code=str(b.code,12).toUpperCase(),whatsapp=digits(b.whatsapp);
   const bk=validSlug(slug)?await one(`bookings?company_slug=eq.${enc(slug)}&code=eq.${enc(code)}&select=*`):null;
   if(!bk||digits(bk.client_whatsapp)!==whatsapp)return fail(404,'Não encontrado.');
   await db(`bookings?id=eq.${enc(bk.id)}`,'PATCH',{status:'cancelled'});return res.json({ok:true})}
  }
  // ---- lojista autenticado (escopo = slug do token)
  const loj=verifyToken(b.token,'lojista');
  if(loj){const slug=loj.slug,c=await one(`companies?slug=eq.${enc(slug)}&select=*`);if(!c)return fail(404,'Empresa não encontrada.');
   switch(b.action){
   case 'lojistaState':return res.json({ok:true,company:pubCompany(c)});
   case 'paidNotice':{const months=+b.plan_months,value=PLANS[months];if(!value)return fail(400,'Plano inválido.');
    const pend=await one(`payments?company_slug=eq.${enc(slug)}&status=eq.pending&plan_months=eq.${months}&amount=eq.${value}&select=id`);
    if(!pend)await db('payments','POST',{company_slug:slug,plan_months:months,amount:value,status:'pending'});
    await db(`companies?slug=eq.${enc(slug)}`,'PATCH',{plan_months:months,plan_value:value});return res.json({ok:true})}
   case 'agenda':{const list=await db(`bookings?company_slug=eq.${enc(slug)}&booking_date=gte.${today()}&order=booking_date,booking_time&select=*`);
    return res.json({ok:true,company:pubCompany(c),bookings:list})}
   case 'manualBook':{const name=str(b.name,80),whatsapp=digits(b.whatsapp);
    if(!name||whatsapp.length<10||whatsapp.length>13)return fail(400,'Confira cliente e WhatsApp.');
    const err=await checkSlot(c,str(b.service,80),str(b.date,10),str(b.time,5));if(err)return fail(409,err);
    await db('bookings','POST',{company_slug:slug,service_name:str(b.service,80),client_name:name,client_whatsapp:whatsapp,booking_date:b.date,booking_time:b.time,code:crypto.randomBytes(4).toString('hex').toUpperCase(),status:'confirmed'});
    return res.json({ok:true})}
   case 'lojCancel':await db(`bookings?id=eq.${enc(str(b.id,40))}&company_slug=eq.${enc(slug)}`,'PATCH',{status:'cancelled'});return res.json({ok:true});
   case 'services':return res.json({ok:true,company:pubCompany(c),services:await db(`services?company_slug=eq.${enc(slug)}&select=*`)});
   case 'addService':{const name=str(b.name,80),dur=Math.round(+b.dur),price=b.price===''?null:+b.price;
    if(!name||!(dur>=5&&dur<=480)||(price!==null&&!(price>=0&&price<=100000)))return fail(400,'Confira serviço, duração e preço.');
    await db('services','POST',{company_slug:slug,name,duration_min:dur,price,active:true});return res.json({ok:true})}
   case 'delService':await db(`services?id=eq.${enc(str(b.id,40))}&company_slug=eq.${enc(slug)}`,'DELETE');return res.json({ok:true});
   case 'blocks':return res.json({ok:true,company:pubCompany(c),blocks:await db(`blocks?company_slug=eq.${enc(slug)}&order=block_date&select=*`)});
   case 'addBlock':{if(!/^\d{4}-\d{2}-\d{2}$/.test(b.date||''))return fail(400,'Data inválida.');
    const start=b.start?str(b.start,5):null,end=b.end?str(b.end,5):null;
    if((start&&mins(start)<0)||(end&&mins(end)<0)||(start&&end&&mins(end)<=mins(start)))return fail(400,'Horário inválido.');
    await db('blocks','POST',{company_slug:slug,block_date:b.date,start_time:start,end_time:end,reason:str(b.reason,80),weekly:!!b.weekly});return res.json({ok:true})}
   case 'delBlock':await db(`blocks?id=eq.${enc(str(b.id,40))}&company_slug=eq.${enc(slug)}`,'DELETE');return res.json({ok:true});
   case 'saveSettings':{const name=str(b.name,80),whatsapp=digits(b.whatsapp),segment=str(b.segment,20);
    if(!name||!THEME_SERVICES[segment]||(whatsapp&&(whatsapp.length<10||whatsapp.length>13)))return fail(400,'Confira os ajustes.');
    await db(`companies?slug=eq.${enc(slug)}`,'PATCH',{name,whatsapp,segment});return res.json({ok:true})}
   case 'changePass':{if(String(b.password||'').length<8)return fail(400,'Senha com pelo menos 8 caracteres.');
    await db(`lojistas?username=eq.${enc(loj.username)}`,'PATCH',{password_hash:hashPass(String(b.password))});return res.json({ok:true})}
   }}
  // ---- Master autenticado
  if(masterOk(b.masterToken)){
   switch(b.action){
   case 'masterEmpresas':{const [companies,signups]=await Promise.all([
     db('companies?order=created_at.desc&select=*'),db('signups?order=created_at.desc&select=slug,protocol,status')]);
    return res.json({ok:true,companies,signups})}
   case 'approvePix':case 'renewCo':{const slug=str(b.slug,40),c=validSlug(slug)?await one(`companies?slug=eq.${enc(slug)}&select=*`):null;
    if(!c)return fail(404,'Empresa não encontrada.');
    if(b.action==='approvePix'&&active(c))return res.json({ok:true,paid_until:c.paid_until,already:true});
    const months=c.plan_months||1,value=PLANS[months]||+c.plan_value||15;
    const base=b.action==='renewCo'&&c.paid_until&&c.paid_until>=today()?c.paid_until:null;
    const end=addMonths(base,months);
    await db(`companies?slug=eq.${enc(slug)}`,'PATCH',{status:'active',paid_until:end,plan_value:value});
    await db(`signups?slug=eq.${enc(slug)}&status=eq.pending`,'PATCH',{status:'approved'});
    const existing=await db(`services?company_slug=eq.${enc(slug)}&select=id`);
    if(!existing.length){const s=await one(`signups?slug=eq.${enc(slug)}&order=created_at.desc&select=services`);
     if(s&&Array.isArray(s.services)){const rows=s.services.slice(0,20).map(l=>{const p=String(l).split('-');const price=parseFloat((p.pop()||'').replace(',','.'));
       return{company_slug:slug,name:str(p.join('-'),80)||str(l,80),duration_min:60,price:isNaN(price)||price<0?null:price,active:true}});
      if(rows.length)await db('services','POST',rows)}}
    const converted=await db(`payments?company_slug=eq.${enc(slug)}&status=eq.pending`,'PATCH',{status:'paid',paid_at:new Date().toISOString()},'return=representation');
    if(!converted?.length)await db('payments','POST',{company_slug:slug,plan_months:months,amount:value,status:'paid',paid_at:new Date().toISOString()});
    await db('financial_entries','POST',{kind:'entrada',description:(b.action==='renewCo'?'Renovação ':'Mensalidade ')+c.name,amount:value,company_slug:slug});
    return res.json({ok:true,paid_until:end})}
   case 'setCoStatus':{const slug=str(b.slug,40),status=str(b.status,20);
    if(!validSlug(slug)||!['active','suspended','pending'].includes(status))return fail(400,'Dados inválidos.');
    await db(`companies?slug=eq.${enc(slug)}`,'PATCH',{status});return res.json({ok:true})}
   case 'masterFinanceiro':return res.json({ok:true,entries:await db('financial_entries?order=created_at.desc&select=*')});
   case 'finAdd':{const kind=str(b.kind,10),amount=+b.amount,description=str(b.description,120);
    if(!['entrada','saida'].includes(kind)||!(amount>0&&amount<=1000000)||!description)return fail(400,'Confira tipo, valor e descrição.');
    await db('financial_entries','POST',{kind,description,amount});return res.json({ok:true})}
   case 'masterSuporte':return res.json({ok:true,support:await db('support_requests?order=created_at.desc&select=*')});
   case 'resolveSup':await db(`support_requests?id=eq.${enc(str(b.id,40))}`,'PATCH',{status:'resolved'});return res.json({ok:true});
   }}
  return fail(401,'Não autorizado.');
 }catch(e){console.error(e);return fail(e.code==='23505'?409:500,e.code==='23505'?'Horário ou registro já existe.':'Erro interno. Tente novamente.')}
}
