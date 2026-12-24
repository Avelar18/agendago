import crypto from 'crypto';
// Login do Master: MASTER_PASSWORD obrigatória; MASTER_USER opcional (padrão: master).
const sha=s=>crypto.createHash('sha256').update(String(s)).digest();
const eq=(a,b)=>crypto.timingSafeEqual(sha(a),sha(b));
function token(pass){const exp=Date.now()+12*3600*1000;return exp+'.'+crypto.createHmac('sha256',pass).update(String(exp)).digest('hex')}
const attempts=new Map();
function rateLimit(req){const ip=String(req.headers['x-forwarded-for']||req.headers['x-real-ip']||'unknown').split(',')[0].trim();const now=Date.now(),list=(attempts.get(ip)||[]).filter(t=>now-t<300000);list.push(now);attempts.set(ip,list);return list.length<=8}
function valid(t,pass){const[exp,sig]=String(t||'').split('.');if(!exp||!sig||+exp<Date.now())return false;
 const want=crypto.createHmac('sha256',pass).update(exp).digest('hex');
 return sig.length===want.length&&crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(want))}
export default function handler(req,res){
 const pass=process.env.MASTER_PASSWORD||'',user=(process.env.MASTER_USER||'master').trim().toLowerCase();
 if(req.method==='GET')return res.json({configured:!!pass});
 if(req.method!=='POST')return res.status(405).json({ok:false,error:'Método não permitido.'});
 if(!rateLimit(req))return res.status(429).json({ok:false,error:'Muitas tentativas. Aguarde cinco minutos.'});
 if(!pass)return res.status(503).json({ok:false,error:'Master ainda não configurado: defina MASTER_PASSWORD na Vercel e faça redeploy.'});
 let body=req.body||{};if(typeof body==='string'){try{body=JSON.parse(body)}catch{body={}}}
 if(body.action==='verify')return valid(body.token,pass)?res.json({ok:true}):res.status(401).json({ok:false,error:'Sessão expirada. Entre novamente.'});
 const givenUser=String(body.username||'').trim().toLowerCase(),givenPass=String(body.password||'');
 if(!givenUser||!givenPass)return res.status(400).json({ok:false,error:'Preencha usuário e senha.'});
 if(!eq(givenUser,user)||!eq(givenPass,pass))return res.status(401).json({ok:false,error:'Usuário ou senha incorretos.'});
 return res.json({ok:true,token:token(pass),user:givenUser});
}
