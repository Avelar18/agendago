import crypto from 'crypto';
import {guard,parseBody,json} from './_guard.js';
const tokenValid=(token,password)=>{
  const [exp,sig,...extra]=String(token||'').split('.');
  if(extra.length||!/^\d+$/.test(exp||'')||Number(exp)<Date.now()||Number(exp)>Date.now()+9*3600*1000||!sig||!password)return false;
  const expected=crypto.createHmac('sha256',password).update(exp).digest('hex');
  const a=Buffer.from(sig),b=Buffer.from(expected);
  return a.length===b.length&&crypto.timingSafeEqual(a,b);
};
const validSlug=s=>typeof s==='string'&&/^[a-z0-9]{2,60}$/.test(s);
const validId=s=>typeof s==='string'&&/^[0-9a-f-]{36}$/i.test(s);
const validStatus=s=>['active','suspended'].includes(s);

async function db(path,method='GET',body){
  const base=(process.env.SUPABASE_URL||'').replace(/\/$/,'');
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY||'';
  if(!base||!key)throw new Error('Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nas variáveis privadas da Vercel.');
  const response=await fetch(base+'/rest/v1/'+path,{
    method,
    headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'return=representation'},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const raw=await response.text();let data=null;try{data=raw?JSON.parse(raw):null}catch{}
  if(!response.ok)throw new Error('Falha ao acessar o banco de dados.');
  return data;
}
const one=async(table,query)=>{const rows=await db(table+'?'+query);return Array.isArray(rows)?rows[0]||null:null};
const addMonths=(date,months)=>{const d=new Date(date+'T12:00:00');const day=d.getDate();d.setMonth(d.getMonth()+months);if(d.getDate()<day)d.setDate(0);return d.toISOString().slice(0,10)};
const today=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const v=Object.fromEntries(p.map(x=>[x.type,x.value]));return `${v.year}-${v.month}-${v.day}`;};

export default async function handler(req,res){
  if(!guard(req,res,{key:'master-data',limit:40,windowMs:60000}))return;
  const pass=process.env.MASTER_PASSWORD||'';
  const auth=String(req.headers.authorization||'');
  if(!pass||!tokenValid(auth.startsWith('Bearer ')?auth.slice(7):'',pass))return json(res,401,{ok:false,error:'Sessão Master inválida ou expirada.'});
  const body=parseBody(req);if(!body)return json(res,400,{ok:false,error:'JSON inválido.'});
  try{
    switch(body.action){
      case 'list':{
        if(body.tab==='empresas'){
          const [companies,signups]=await Promise.all([db('companies?select=*&order=created_at.desc&limit=500'),db('signups?select=*&order=created_at.desc&limit=500')]);
          return json(res,200,{ok:true,companies,signups});
        }
        if(body.tab==='financeiro')return json(res,200,{ok:true,entries:await db('financial_entries?select=*&order=created_at.desc&limit=500')});
        if(body.tab==='suporte')return json(res,200,{ok:true,requests:await db('support_requests?select=*&order=created_at.desc&limit=500')});
        return json(res,400,{ok:false,error:'Aba inválida.'});
      }
      case 'approve':{
        if(!validSlug(body.slug))return json(res,400,{ok:false,error:'Empresa inválida.'});
        const c=await one('companies','select=*&slug=eq.'+encodeURIComponent(body.slug));
        if(!c)return json(res,404,{ok:false,error:'Empresa não encontrada.'});
        const s=await one('signups','select=*&slug=eq.'+encodeURIComponent(body.slug)+'&order=created_at.desc&limit=1');
        const isTrial=s?.status==='trial';
        if(!isTrial&&c.status==='active'&&c.paid_until&&c.paid_until>=today())return json(res,409,{ok:false,error:'Empresa já ativa neste período. Use Renovar.'});
        const pend=await one('payments','select=*&company_slug=eq.'+encodeURIComponent(body.slug)+'&status=eq.pending&order=created_at.desc&limit=1');
        const months=Number(pend?.plan_months)||Number(c.plan_months)||1,amount=Number(pend?.amount)||Number(c.plan_value);
        const paidUntil=addMonths(isTrial&&c.paid_until&&c.paid_until>=today()?c.paid_until:today(),months);
        await db('companies?slug=eq.'+encodeURIComponent(body.slug),'PATCH',{status:'active',paid_until:paidUntil,plan_months:months,plan_value:amount});
        if(s)await db('signups?id=eq.'+encodeURIComponent(s.id),'PATCH',{status:'approved'});
        const existing=await db('services?select=id&company_slug=eq.'+encodeURIComponent(body.slug));
        if(!existing.length&&s&&Array.isArray(s.services)){
          const rows=s.services.map(line=>{const parts=String(line).split('-');const raw=(parts.pop()||'').trim().replace(',','.');const price=Number.parseFloat(raw);return{company_slug:body.slug,name:parts.join('-').trim()||String(line),duration_min:60,price:Number.isFinite(price)?price:null,active:true}});
          if(rows.length)await db('services','POST',rows);
        }
        if(pend)await db('payments?id=eq.'+encodeURIComponent(pend.id),'PATCH',{status:'paid',paid_at:new Date().toISOString()});
        else await db('payments','POST',{company_slug:body.slug,plan_months:months,amount,status:'paid',paid_at:new Date().toISOString()});
        await db('financial_entries','POST',{kind:'entrada',description:'Mensalidade '+c.name,amount,company_slug:body.slug});
        return json(res,200,{ok:true,paid_until:paidUntil});
      }
      case 'renew':{
        if(!validSlug(body.slug))return json(res,400,{ok:false,error:'Empresa inválida.'});
        const c=await one('companies','select=*&slug=eq.'+encodeURIComponent(body.slug));
        if(!c)return json(res,404,{ok:false,error:'Empresa não encontrada.'});
        const pend=await one('payments','select=*&company_slug=eq.'+encodeURIComponent(body.slug)+'&status=eq.pending&order=created_at.desc&limit=1');
        if(!pend)return json(res,409,{ok:false,error:'Sem pagamento pendente para renovar. Peça à lojista tocar em Já paguei.'});
        const months=Number(pend.plan_months)||1,amount=Number(pend.amount);
        const base=c.paid_until&&c.paid_until>=today()?c.paid_until:today();
        const paidUntil=addMonths(base,months);
        await db('companies?slug=eq.'+encodeURIComponent(body.slug),'PATCH',{status:'active',paid_until:paidUntil,plan_months:months,plan_value:amount});
        const s2=await one('signups','select=*&slug=eq.'+encodeURIComponent(body.slug)+'&order=created_at.desc&limit=1');
        if(s2?.status==='trial')await db('signups?id=eq.'+encodeURIComponent(s2.id),'PATCH',{status:'approved'});
        if(pend)await db('payments?id=eq.'+encodeURIComponent(pend.id),'PATCH',{status:'paid',paid_at:new Date().toISOString()});
        else await db('payments','POST',{company_slug:body.slug,plan_months:months,amount,status:'paid',paid_at:new Date().toISOString()});
        await db('financial_entries','POST',{kind:'entrada',description:'Renovação '+c.name,amount,company_slug:body.slug});
        return json(res,200,{ok:true,paid_until:paidUntil});
      }
      case 'status':{
        if(!validSlug(body.slug)||!validStatus(body.status))return json(res,400,{ok:false,error:'Status ou empresa inválidos.'});
        await db('companies?slug=eq.'+encodeURIComponent(body.slug),'PATCH',{status:body.status});
        return json(res,200,{ok:true});
      }
      case 'financial-entry':{
        const amount=Number(body.amount),description=String(body.description||'').trim();
        if(!['entrada','saida'].includes(body.kind)||!Number.isFinite(amount)||amount<=0||amount>100000000||!description||description.length>180)return json(res,400,{ok:false,error:'Dados do lançamento inválidos.'});
        await db('financial_entries','POST',{kind:body.kind,amount,description});
        return json(res,200,{ok:true});
      }
      case 'resolve-support':{
        if(!validId(body.id))return json(res,400,{ok:false,error:'Chamado inválido.'});
        await db('support_requests?id=eq.'+encodeURIComponent(body.id),'PATCH',{status:'resolved'});
        return json(res,200,{ok:true});
      }
      default:return json(res,400,{ok:false,error:'Ação Master inválida.'});
    }
  }catch(error){return json(res,500,{ok:false,error:error.message||'Erro interno.'})}
}
