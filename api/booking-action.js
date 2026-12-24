const json=(res,status,payload)=>res.status(status).json(payload);
const digits=s=>String(s??'').replace(/\D/g,'');
const attempts=new Map();
function rateLimit(req){const ip=String(req.headers['x-forwarded-for']||req.headers['x-real-ip']||'unknown').split(',')[0].trim();const now=Date.now(),list=(attempts.get(ip)||[]).filter(t=>now-t<60000);list.push(now);attempts.set(ip,list);return list.length<=12}
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='POST'){res.setHeader('Allow','POST');return json(res,405,{ok:false,error:'Método não permitido.'});}
  if(!rateLimit(req))return json(res,429,{ok:false,error:'Muitas tentativas. Aguarde um minuto.'});
  const base=(process.env.SUPABASE_URL||'').replace(/\/$/,'');
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY||'';
  if(!base||!key)return json(res,503,{ok:false,error:'Serviço temporariamente indisponível.'});
  let b=req.body||{};if(typeof b==='string'){try{b=JSON.parse(b)}catch{return json(res,400,{ok:false,error:'JSON inválido.'});}}
  const slug=String(b.slug||''),code=String(b.code||'').trim().toUpperCase(),phone=digits(b.whatsapp);
  if(!/^[a-z0-9]{2,60}$/.test(slug)||!/^[0-9A-F]{8}$/.test(code)||!/^[0-9]{10,13}$/.test(phone))
    return json(res,400,{ok:false,error:'Código ou WhatsApp inválido.'});
  const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'return=representation'};
  try{
    const q='bookings?select=id,service_name,booking_date,booking_time,status,client_whatsapp&company_slug=eq.'+encodeURIComponent(slug)+'&code=eq.'+encodeURIComponent(code)+'&limit=1';
    const found=await fetch(base+'/rest/v1/'+q,{headers});
    const rows=await found.json().catch(()=>[]);
    if(!found.ok||!Array.isArray(rows))return json(res,500,{ok:false,error:'Não foi possível consultar o agendamento.'});
    const item=rows[0];
    if(!item||digits(item.client_whatsapp)!==phone)return json(res,404,{ok:false,error:'Não encontrado. Confira código e WhatsApp.'});
    if(b.action==='cancel'){
      if(item.status==='cancelled')return json(res,200,{ok:true,booking:{service_name:item.service_name,booking_date:item.booking_date,booking_time:item.booking_time,status:item.status}});
      const upd=await fetch(base+'/rest/v1/bookings?id=eq.'+encodeURIComponent(item.id),{
        method:'PATCH',headers,body:JSON.stringify({status:'cancelled'})
      });
      if(!upd.ok)return json(res,500,{ok:false,error:'Não foi possível cancelar. Tente novamente.'});
      return json(res,200,{ok:true,booking:{service_name:item.service_name,booking_date:item.booking_date,booking_time:item.booking_time,status:'cancelled'}});
    }
    if(b.action!=='lookup')return json(res,400,{ok:false,error:'Ação inválida.'});
    return json(res,200,{ok:true,booking:{service_name:item.service_name,booking_date:item.booking_date,booking_time:item.booking_time,status:item.status}});
  }catch(_){return json(res,500,{ok:false,error:'Falha interna ao consultar o agendamento.'});}
}
