import crypto from 'crypto';
import {guard,parseBody,json,supabaseEnv,verifiedUser} from './_guard.js';
const clean=s=>String(s??'').trim();
const validPhone=s=>/^\d{10,13}$/.test(s);
export const TRIAL_DAYS=5;
export function spDatePlus(days){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const v=Object.fromEntries(p.map(x=>[x.type,x.value]));return new Date(Date.UTC(+v.year,+v.month-1,+v.day+days)).toISOString().slice(0,10)}
export default async function handler(req,res){
  if(!guard(req,res,{key:'signup',limit:5,windowMs:3600000}))return;
  const {base,anon,service}=supabaseEnv();
  if(!base||!anon||!service)return json(res,503,{ok:false,error:'Cadastro indisponível: configure as credenciais privadas do Supabase.'});
  const body=parseBody(req);if(!body)return json(res,400,{ok:false,error:'JSON inválido.'});
  try{
    const user=await verifiedUser(base,anon,req);
    if(!user)return json(res,401,{ok:false,error:'Sessão inválida. Entre novamente.'});
    if(!user?.id||!user.email||!user.email_confirmed_at)return json(res,401,{ok:false,error:'Conta autenticada inválida.'});
    const company=clean(body.company),slug=clean(body.slug),segment=clean(body.segment);
    const owner=clean(body.owner),whatsapp=clean(body.whatsapp).replace(/\D/g,'');
    const months=Number(body.plan_months),value=Number(body.plan_value);
    const allowedSegments=['salao','barbearia','manicure','estetica','clinica','personal','pet','oficina','aulas','outro'];
    const services=Array.isArray(body.services)?body.services:[];
    if(company.length<2||company.length>120||!/^[a-z0-9]{2,60}$/.test(slug)||
      !allowedSegments.includes(segment)||owner.length<2||owner.length>120||!validPhone(whatsapp)||
      ![[1,15],[3,39],[12,149]].some(([m,v])=>m===months&&v===value)||
      services.length<1||services.length>30||
      services.some(s=>!s||typeof s.name!=='string'||s.name.trim().length<2||s.name.trim().length>80||
        !Number.isInteger(Number(s.duration_min))||Number(s.duration_min)<15||Number(s.duration_min)>480||
        (s.price!==null&&s.price!==''&&(!Number.isFinite(Number(s.price))||Number(s.price)<0||Number(s.price)>1000000)))){
      return json(res,400,{ok:false,error:'Confira os dados da empresa e dos serviços.'});
    }
    const protocol='AG'+crypto.randomBytes(4).toString('hex').toUpperCase();
    const H={apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'};
    const svc=services.map(s=>({company_slug:slug,name:s.name.trim(),duration_min:Number(s.duration_min),price:s.price===''||s.price===null?null:Number(s.price),active:true}));
    const existing=await fetch(base+'/rest/v1/companies?select=slug,owner_user_id&or=(slug.eq.'+slug+',owner_user_id.eq.'+user.id+')',{headers:H});
    const rows=existing.ok?await existing.json().catch(()=>[]):null;
    if(!rows)return json(res,400,{ok:false,error:'Não foi possível concluir o cadastro. Tente novamente.'});
    if(rows.some(r=>r.owner_user_id===user.id))return json(res,409,{ok:false,error:'Esta conta já possui uma empresa cadastrada'});
    if(rows.some(r=>r.slug===slug))return json(res,409,{ok:false,error:'Este endereço já está em uso'});
    const ins=await fetch(base+'/rest/v1/companies',{method:'POST',headers:{...H,Prefer:'return=representation'},body:JSON.stringify({owner_user_id:user.id,slug,name:company,segment,owner_name:owner,whatsapp,plan_months:months,plan_value:value,status:'active',paid_until:spDatePlus(TRIAL_DAYS)})});
    const compRows=ins.ok?await ins.json().catch(()=>[]):[];
    if(!ins.ok||!compRows[0])return json(res,400,{ok:false,error:'Não foi possível concluir o cadastro. Tente novamente.'});
    const rollback=async()=>{await fetch(base+'/rest/v1/companies?slug=eq.'+slug,{method:'DELETE',headers:H}).catch(()=>{})};
    const sIns=await fetch(base+'/rest/v1/services',{method:'POST',headers:H,body:JSON.stringify(svc)});
    if(!sIns.ok){await rollback();return json(res,400,{ok:false,error:'Não foi possível concluir o cadastro. Tente novamente.'});}
    const gIns=await fetch(base+'/rest/v1/signups',{method:'POST',headers:H,body:JSON.stringify({company_name:company,slug,segment,owner_name:owner,whatsapp,plan_months:months,plan_value:value,services:svc,status:'trial',protocol})});
    if(!gIns.ok){await rollback();return json(res,400,{ok:false,error:'Não foi possível concluir o cadastro. Tente novamente.'});}
    return json(res,201,{ok:true,company:compRows[0],protocol,trial_days:TRIAL_DAYS,trial_until:compRows[0].paid_until});
  }catch(_){return json(res,500,{ok:false,error:'Falha interna ao concluir o cadastro.'});}
}
