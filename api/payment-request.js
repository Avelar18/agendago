const json=(res,status,payload)=>res.status(status).json(payload);
const attempts=new Map();
function rateLimit(req){const ip=String(req.headers['x-real-ip']||req.headers['x-forwarded-for']||'unknown').split(',')[0].trim();const now=Date.now(),list=(attempts.get(ip)||[]).filter(t=>now-t<60000);list.push(now);attempts.set(ip,list);return list.length<=10}
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='POST'){res.setHeader('Allow','POST');return json(res,405,{ok:false,error:'Método não permitido.'});}
  if(!rateLimit(req))return json(res,429,{ok:false,error:'Muitas solicitações. Aguarde um minuto.'});
  const base=(process.env.SUPABASE_URL||'').replace(/\/$/,'');
  const anon=process.env.SUPABASE_ANON_KEY||'';
  const service=process.env.SUPABASE_SERVICE_ROLE_KEY||'';
  const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  if(!base||!anon||!service)return json(res,503,{ok:false,error:'Serviço temporariamente indisponível.'});
  if(!token||token.length>5000)return json(res,401,{ok:false,error:'Entre novamente para continuar.'});
  let b=req.body||{};if(typeof b==='string'){try{b=JSON.parse(b)}catch{return json(res,400,{ok:false,error:'JSON inválido.'});}}
  const months=Number(b.plan_months),value=Number(b.plan_value);
  if(![[1,15],[3,39],[12,149]].some(([m,v])=>m===months&&v===value))
    return json(res,400,{ok:false,error:'Plano inválido.'});
  try{
    const auth=await fetch(base+'/auth/v1/user',{headers:{apikey:anon,Authorization:'Bearer '+token}});
    if(!auth.ok)return json(res,401,{ok:false,error:'Sessão inválida. Entre novamente.'});
    const user=await auth.json();
    const rpc=await fetch(base+'/rest/v1/rpc/request_agendago_payment',{
      method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},
      body:JSON.stringify({p_owner_user_id:user.id,p_plan_months:months,p_plan_value:value})
    });
    const raw=await rpc.text();let data=null;try{data=raw?JSON.parse(raw):null}catch{}
    if(!rpc.ok)return json(res,rpc.status===404?404:400,{ok:false,error:'Não foi possível registrar a solicitação de pagamento.'});
    return json(res,200,{ok:true,payment:data});
  }catch(_){return json(res,500,{ok:false,error:'Falha interna ao registrar pagamento.'});}
}
