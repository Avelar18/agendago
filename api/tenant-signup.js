import crypto from 'crypto';
import {guard,parseBody,json,supabaseEnv,verifiedUser} from './_guard.js';
const clean=s=>String(s??'').trim();
const validPhone=s=>/^\d{10,13}$/.test(s);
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
    const rpc=await fetch(base+'/rest/v1/rpc/register_agendago_company',{
      method:'POST',
      headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},
      body:JSON.stringify({
        p_owner_user_id:user.id,p_company_name:company,p_slug:slug,p_segment:segment,
        p_owner_name:owner,p_whatsapp:whatsapp,p_plan_months:months,p_plan_value:value,
        p_services:services.map(s=>({name:s.name.trim(),duration_min:Number(s.duration_min),price:s.price===''||s.price===null?null:Number(s.price)})),
        p_protocol:protocol
      })
    });
    const raw=await rpc.text();let data=null;try{data=raw?JSON.parse(raw):null}catch{}
    if(!rpc.ok){
      const msg=String(data?.message||'');
      const friendly=msg.includes('já possui')||msg.includes('já está em uso')?msg:'Não foi possível concluir o cadastro. Tente novamente.';
      return json(res,rpc.status===409?409:400,{ok:false,error:friendly});
    }
    return json(res,201,{ok:true,company:data?.company,protocol:data?.protocol});
  }catch(_){return json(res,500,{ok:false,error:'Falha interna ao concluir o cadastro.'});}
}
