const json=(res,status,payload)=>res.status(status).json(payload);
const clean=s=>String(s??'').trim();
const validPhone=s=>/^\d{10,13}$/.test(s);
const attempts=new Map();
function rateLimit(req){const ip=String(req.headers['x-forwarded-for']||req.headers['x-real-ip']||'unknown').split(',')[0].trim();const now=Date.now(),list=(attempts.get(ip)||[]).filter(t=>now-t<3600000);list.push(now);attempts.set(ip,list);return list.length<=5}
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='POST'){res.setHeader('Allow','POST');return json(res,405,{ok:false,error:'Método não permitido.'});}
  if(!rateLimit(req))return json(res,429,{ok:false,error:'Muitas tentativas de cadastro. Aguarde uma hora.'});
  const base=(process.env.SUPABASE_URL||'').replace(/\/$/,'');
  const anon=process.env.SUPABASE_ANON_KEY||'';
  const service=process.env.SUPABASE_SERVICE_ROLE_KEY||'';
  const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  if(!base||!anon||!service)return json(res,503,{ok:false,error:'Cadastro indisponível: configure as credenciais privadas do Supabase.'});
  if(!token||token.length>5000)return json(res,401,{ok:false,error:'Entre na sua conta para concluir o cadastro.'});
  let body=req.body||{};
  if(typeof body==='string'){try{body=JSON.parse(body)}catch{return json(res,400,{ok:false,error:'JSON inválido.'});}}
  try{
    const auth=await fetch(base+'/auth/v1/user',{headers:{apikey:anon,Authorization:'Bearer '+token}});
    if(!auth.ok)return json(res,401,{ok:false,error:'Sessão inválida. Entre novamente.'});
    const user=await auth.json();
    if(!user?.id||!user.email)return json(res,401,{ok:false,error:'Conta autenticada inválida.'});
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
    const protocol='AG'+Date.now().toString().slice(-6)+Math.random().toString(36).slice(2,4).toUpperCase();
    const rpc=await fetch(base+'/rest/v1/rpc/register_agendago_company',{
      method:'POST',
      headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},
      body:JSON.stringify({
        p_owner_user_id:user.id,p_company_name:company,p_slug:slug,p_segment:segment,
        p_owner_name:owner,p_whatsapp:whatsapp,p_plan_months:months,p_plan_value:value,
        p_services:services.map(s=>({name:s.name.trim(),duration_min:Number(s.duration_min),price:s.price===''?null:s.price})),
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
