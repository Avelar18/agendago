import {guard,parseBody,json,supabaseEnv,verifiedUser} from './_guard.js';
export default async function handler(req,res){
  if(!guard(req,res,{key:'payment',limit:10,windowMs:60000}))return;
  const {base,anon,service}=supabaseEnv();
  if(!base||!anon||!service)return json(res,503,{ok:false,error:'Serviço temporariamente indisponível.'});
  const b=parseBody(req);if(!b)return json(res,400,{ok:false,error:'JSON inválido.'});
  const months=Number(b.plan_months),value=Number(b.plan_value);
  if(![[1,15],[3,39],[12,149]].some(([m,v])=>m===months&&v===value))
    return json(res,400,{ok:false,error:'Plano inválido.'});
  try{
    const user=await verifiedUser(base,anon,req);
    if(!user)return json(res,401,{ok:false,error:'Sessão inválida. Entre novamente.'});
    const rpc=await fetch(base+'/rest/v1/rpc/request_agendago_payment',{
      method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},
      body:JSON.stringify({p_owner_user_id:user.id,p_plan_months:months,p_plan_value:value})
    });
    const raw=await rpc.text();let data=null;try{data=raw?JSON.parse(raw):null}catch{}
    if(!rpc.ok)return json(res,rpc.status===404?404:400,{ok:false,error:'Não foi possível registrar a solicitação de pagamento.'});
    return json(res,200,{ok:true,payment:data});
  }catch(_){return json(res,500,{ok:false,error:'Falha interna ao registrar pagamento.'});}
}
