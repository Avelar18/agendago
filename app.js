if(typeof window==='undefined')globalThis.window=globalThis;
// AgendaGo — principal + Master, mesmo Supabase
let cfg={},sb=null,plan={m:1,v:15},sel={service:null,date:null,time:null},calCursor=new Date(),loj=null,comp=null;
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const slugify=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'');
const normalizeWhatsapp=v=>{let d=String(v||'').replace(/\D/g,'');if((d.length===12||d.length===13)&&d.startsWith('55'))d=d.slice(2);return d};
const waLink=v=>{const d=normalizeWhatsapp(v);return d?'https://wa.me/55'+d:''};
const statusLabel=v=>({confirmed:'confirmado',cancelled:'cancelado',pending:'aguardando',awaiting_deposit:'aguardando sinal',trial:'teste grátis',active:'ativa',suspended:'suspensa',open:'aberto',resolved:'resolvido'}[v]||v);
const extractSlug=v=>{let t=String(v||'').trim();try{if(/^https?:\/\//i.test(t))t=new URL(t).pathname}catch(e){}return slugify(t.split(/[/?#]/).filter(Boolean).pop()||'')};
// Teste grátis: conta nova nasce active com paid_until = cadastro + 5 dias (api/tenant-signup).
// Sem coluna própria, reconhece o trial pela janela curta; ao pagar, paid_until salta meses e some.
function trialInfo(c,now=new Date()){if(!c||!c.paid_until||!c.created_at)return null;
 const created=new Date(c.created_at),until=new Date(c.paid_until+'T23:59:59');
 if(isNaN(created)||isNaN(until))return null;
 const windowDays=(new Date(c.paid_until+'T12:00')-new Date(created.toISOString().slice(0,10)+'T12:00'))/86400000;
 if(windowDays<0||windowDays>6)return null;
 const daysLeft=Math.round((new Date(c.paid_until+'T12:00')-new Date(now.getFullYear(),now.getMonth(),now.getDate(),12))/86400000);
 return{until:c.paid_until,daysLeft,expired:daysLeft<0}}
function depositCalc(total,percent){total=Number(total);percent=Number(percent);if(!(total>0)||!(percent>0)||percent>100)return null;const amount=Math.round(total*percent)/100;return{total,percent,amount,remaining:Math.round((total-amount)*100)/100}}
window.copyText=async t=>{try{await navigator.clipboard.writeText(t);toast('Copiado')}catch(e){toast('Não foi possível copiar. Selecione e copie manualmente.')}};
const money=v=>'R$ '+Number(v||0).toFixed(2).replace('.',',');
const dstr=d=>{const x=new Date(d);return [x.getFullYear(),String(x.getMonth()+1).padStart(2,'0'),String(x.getDate()).padStart(2,'0')].join('-')},br=d=>d?new Date(d+'T12:00').toLocaleDateString('pt-BR'):'-';
function validBookingInput({name,whatsapp,date,time}={}){
 if(typeof name!=='string'||name.trim().length<2||name.trim().length>120)return false;
 if(typeof whatsapp!=='string')return false;whatsapp=normalizeWhatsapp(whatsapp);
 if(whatsapp.length<10||whatsapp.length>11)return false;
 if(typeof date!=='string')return false;
 const parts=date.split('-').map(Number);
 if(parts.length!==3||parts.some(n=>!Number.isInteger(n)))return false;
 const [year,month,day]=parts;
 const parsed=new Date(year,month-1,day);
 if(parsed.getFullYear()!==year||parsed.getMonth()!==month-1||parsed.getDate()!==day)return false;
 if(typeof time!=='string')return false;
 const clock=time.split(':').map(Number);
 return clock.length===2&&clock.every(Number.isInteger)&&clock[0]>=0&&clock[0]<=23&&clock[1]>=0&&clock[1]<=59;
}
function secureBookingCode(){
 const bytes=new Uint8Array(8);
 globalThis.crypto.getRandomValues(bytes);
 return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('').slice(0,12).toUpperCase();
}
function toast(m){const t=document.createElement('div');t.className='toast';t.setAttribute('role','status');t.setAttribute('aria-live','polite');t.textContent=m;document.body.append(t);setTimeout(()=>t.remove(),3500)}
window.go=u=>location.href=u;
// ---- Pix BR Code + validação (estilo pix-utils, sem dependência)
function crc16(str){let c=0xffff;for(let i=0;i<str.length;i++){c^=str.charCodeAt(i)<<8;for(let j=0;j<8;j++)c=c&0x8000?(c<<1)^0x1021:c<<1;c&=0xffff}return c.toString(16).toUpperCase().padStart(4,'0')}
function pixPayload(key,name,amount){key=String(key||'').trim();name=String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9 ]/g,'').trim().toUpperCase().slice(0,25);amount=Number(amount);if(!key||!name||!(amount>0))return'';const f=(id,v)=>id+String(v.length).padStart(2,'0')+v;const gui=f('00','br.gov.bcb.pix')+f('01',key);let p=f('00','01')+f('26',gui)+f('52','0000')+f('53','986')+f('54',amount.toFixed(2))+f('58','BR')+f('59',name)+f('60','BRASILIA')+f('62',f('05','***'))+'6304';return p+crc16(p)}
function parseTLV(s){const o={};let i=0;while(i<s.length){if(i+4>s.length)return null;const id=s.slice(i,i+2),len=Number(s.slice(i+2,i+4));if(!/^\d{2}$/.test(id)||isNaN(len)||i+4+len>s.length)return null;o[id]=s.slice(i+4,i+4+len);i+=4+len}return i===s.length?o:null}
function validatePixPayload(code,amount){if(!code||code.length<20)return false;const body=code.slice(0,-4),crc=code.slice(-4);if(!body.endsWith('6304')||crc16(body)!==crc.toUpperCase())return false;const t=parseTLV(body.slice(0,-4));if(!t||t['00']!=='01'||t['53']!=='986'||t['58']!=='BR'||!t['59']||!t['60'])return false;const mai=parseTLV(t['26']||''),add=parseTLV(t['62']||'');if(!mai||mai['00']!=='br.gov.bcb.pix'||!mai['01']||!add||!add['05'])return false;if(amount!=null&&Number(t['54'])!==Number(Number(amount).toFixed(2)))return false;return true}
// ---- Temas por ramo
const THEMES={
 salao:{label:'Salão de beleza',acc:'#c0267a',hours:[9,19],services:[['Escova',60,80],['Corte feminino',60,90],['Coloração',120,220],['Hidratação',60,120]]},
 barbearia:{label:'Barbearia',acc:'#101828',hours:[9,20],services:[['Corte',40,45],['Barba',30,35],['Corte + barba',70,70],['Pezinho',15,20]]},
 manicure:{label:'Manicure e pedicure',acc:'#e05299',hours:[9,19],services:[['Manicure',45,40],['Pedicure',60,50],['Mão e pé',90,80],['Alongamento',120,150]]},
 estetica:{label:'Estética e spa',acc:'#0e9384',hours:[9,19],services:[['Limpeza de pele',60,150],['Massagem relaxante',60,160],['Drenagem',60,140]]},
 clinica:{label:'Clínica e saúde',acc:'#2451e6',hours:[8,18],services:[['Consulta',40,200],['Retorno',30,100],['Avaliação',40,150]]},
 personal:{label:'Personal e academia',acc:'#f04438',hours:[6,21],services:[['Treino personal',60,80],['Avaliação física',45,100]]},
 pet:{label:'Pet shop',acc:'#f79009',hours:[9,18],services:[['Banho',60,60],['Banho e tosa',90,95],['Tosa higiênica',40,45]]},
 oficina:{label:'Oficina',acc:'#475467',hours:[8,18],services:[['Troca de óleo',40,180],['Revisão',120,350],['Alinhamento',60,120]]},
 aulas:{label:'Aulas e cursos',acc:'#6941c6',hours:[8,21],services:[['Aula experimental',60,0],['Aula particular',60,90]]},
 outro:{label:'Outro serviço',acc:'#2451e6',hours:[9,18],services:[['Atendimento',60,100]]}};
const theme=k=>THEMES[k]||THEMES.outro;
function setAcc(k){document.documentElement.style.setProperty('--acc',theme(k).acc)}
const PLANS=[[1,15,'mensal'],[3,39,'economize R$ 6'],[12,149,'melhor preço']];
async function init(){try{cfg=await(await fetch('/api/config')).json()}catch(e){}
 if(cfg.supabaseUrl&&cfg.supabaseAnonKey&&window.supabase)sb=supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey);
 const q=new URLSearchParams(location.search),path=location.pathname.slice(1);
 if(q.get('reset')==='1')return resetPasswordPage();
 if(q.has('master'))return masterGate();
 if(path&&path!=='index.html')return bookingPage(decodeURIComponent(path));
 if(q.get('empresa'))return bookingPage(q.get('empresa'));
 home()}
function needSb(){if(sb)return true;$('#app').innerHTML='<div class="card"><h2>Quase lá</h2><p class="mut">Supabase ainda não configurado neste endereço.</p></div>';return false}
// ---- Entrada
function home(){$('#app').innerHTML=`
 <div class="hero"><div class="logo">Agenda<b>Go</b><i>.</i></div>
 <h1>Seus clientes marcam horário sozinhos, a qualquer hora.</h1>
 <p class="mut">Sem WhatsApp travado, sem caderno, sem confusão. Link na bio, agenda organizada e bloqueio automático de quem não pagou.</p></div>
 <div class="card"><h2>Como você quer entrar?</h2>
  <button class="btn" onclick="clienteEntry()">Sou cliente</button>
  <button class="btn ghost mt" onclick="lojistaLogin()">Sou lojista</button>
  <button class="btn soft mt" onclick="sales()">Teste grátis por 5 dias — depois a partir de R$ 15/mês</button></div>
 <div class="card"><h3>Como funciona</h3><p class="mut">1. Cadastre sua empresa e ganhe <b>5 dias grátis</b>, sem cartão.<br>2. Receba seu link (ex.: /supervaidosa) e coloque na bio.<br>3. Cliente agenda sozinho; você só atende.<br>4. Gostou? Continue a partir de R$ 15/mês no Pix. Sem pagar, o link pausa ao fim do teste.</p>
 <details><summary>Suporte</summary><form onsubmit="support(event)" class="mt"><input name="name" placeholder="Seu nome" required><input name="whatsapp" placeholder="WhatsApp" required><textarea name="message" placeholder="Como posso ajudar?" required></textarea><button class="btn ghost">Enviar suporte</button></form></details></div>`}
window.clienteEntry=()=>{$('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i></div>
 <div class="card"><h2>Sou cliente</h2><p class="mut">Digite o nome do negócio do link que você recebeu (ex.: supervaidosa).</p>
 <form onsubmit="event.preventDefault();const s=extractSlug(this.slug.value);if(!s)return toast('Digite o nome do negócio ou cole o link recebido.');go('/'+s)"><label>Negócio ou link<input name="slug" required placeholder="supervaidosa"></label><button class="btn">Ver horários</button></form>
 <button class="btn ghost mt" onclick="home()">Voltar</button></div>`};
window.support=async e=>{e.preventDefault();const f=new FormData(e.target),wa=normalizeWhatsapp(f.get('whatsapp'));if(wa.length<10||wa.length>11)return toast('Confira o WhatsApp com DDD.');
 try{const r=await fetch('/api/public-action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'support',name:String(f.get('name')).trim(),whatsapp:wa,message:String(f.get('message')).trim()})}),j=await r.json().catch(()=>({}));
 toast(r.ok&&j.ok?'Suporte enviado! Protocolo '+j.protocol:(j.error||'Erro ao enviar'));if(r.ok&&j.ok)e.target.reset()}catch(_){toast('Erro ao enviar')}};
// ---- Vendas: 1) plano 2) criar conta 3) pagamento (QR só aqui)
window.sales=()=>{$('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i></div>
 <div class="hero"><h1>Comece em minutos.</h1><p class="mut">Conta nova ganha <b>5 dias grátis</b> com agenda liberada, sem cartão. Escolha o plano para depois do teste; o pagamento vem só se quiser continuar.</p></div>
 <div class="card"><h2>1. Escolha o plano para depois do teste</h2><p class="mut">Os primeiros <b>5 dias são grátis</b> em qualquer plano. Você só paga se quiser continuar.</p>
 <div class="plans">${PLANS.map(([m,v,t])=>`<button type="button" class="plan ${m===plan.m?'on':''}" onclick="setPlan(${m},${v},this)"><span class="tag">${t}</span><br><b>${money(v)}</b><br><span class="mut">${m} ${m===1?'mês':'meses'}</span></button>`).join('')}</div>
 <button class="btn mt" onclick="register()">Começar 5 dias grátis</button>
 <button class="btn ghost mt" onclick="lojistaLogin()">Já tenho conta — entrar</button></div>
 <button class="btn ghost" onclick="home()">Voltar</button>`};
window.register=()=>{$('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i></div>
 <div class="card"><h2>2. Crie sua conta</h2><p class="mut">Plano após o teste: <b>${plan.m} mês(es) — ${money(plan.v)}</b> · <a href="#" onclick="sales();return false">trocar</a></p>
 <form onsubmit="signup(event)">
 <label>Nome da empresa<input name="company" required placeholder="Salão Super Vaidosa"></label>
 <label>Ramo<select name="segment" onchange="fillServices(this.value)">${Object.entries(THEMES).map(([k,t])=>`<option value="${k}">${t.label}</option>`).join('')}</select></label>
 <div class="row"><div><label>Responsável<input name="owner" required></label></div><div><label>WhatsApp<input name="whatsapp" required inputmode="tel" placeholder="61 99999-9999"></label></div></div>
 <label>E-mail de acesso<input name="email" type="email" required autocomplete="email" placeholder="voce@exemplo.com"></label>
 <label>Serviços (um por linha: nome - preço)<textarea name="services" id="svc" rows="4" required></textarea></label>
 <label>Senha<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
 <p class="small">Use um e-mail válido. Ele será seu login e poderá ser usado para recuperar o acesso.</p>
 <label style="font-weight:400"><input type="checkbox" required style="width:auto"> Aceito os <a href="#" onclick="event.preventDefault();termsPage()">termos e a privacidade</a> e o uso dos meus dados para operar a agenda (LGPD).</label>
 <p class="small">Ao criar, sua agenda já nasce liberada por <b>5 dias grátis</b>, sem cartão e sem pagar agora.</p><button class="btn mt">Criar conta e começar grátis</button></form></div>
 <button class="btn ghost" onclick="sales()">Voltar</button>`;fillServices('salao')};
window.fillServices=k=>{$('#svc').value=theme(k).services.map(s=>s[0]+' - '+s[2]).join('\n')};
window.setPlan=(m,v,el)=>{plan={m,v};document.querySelectorAll('.plan').forEach(e=>e.classList.remove('on'));if(el)el.classList.add('on')};
function showPix(){const el=$('#pix');if(!el)return;
 if(!cfg.pixKey){el.innerHTML='<p class="mut">Chave Pix ainda não configurada pelo dono. Fale com o suporte.</p>';return}
 const code=pixPayload(cfg.pixKey,cfg.pixName||'Luiz Avelar',plan.v);
 if(!validatePixPayload(code,plan.v)){el.innerHTML='<p class="mut">Pix inválido: confira a chave/nome configurados.</p>';return}
 window._pixCode=code;let qr='';try{const q=qrcode(0,'M');q.addData(code);q.make();qr='<div class="qr" role="img" aria-label="QR Code Pix">'+q.createSvgTag({cellSize:6,margin:16,scalable:true})+'</div>'}catch(_){}
 el.innerHTML=`<div class="ticket"><p>Pague <b>${money(plan.v)}</b> no Pix para <b>${esc(cfg.pixName||'Luiz Avelar')}</b></p>
 ${qr}
 <textarea readonly rows="3">${esc(code)}</textarea>
 <button class="btn soft" onclick="copyText(window._pixCode)">Copiar Pix copia-e-cola</button>
 <button class="btn mt" onclick="paidNotice()">Já paguei</button>
 <p class="small">Após pagar, toque em “Já paguei”. A ativação é conferida pelo dono; você pode sair e voltar depois com seu login.</p></div>`;
 el.scrollIntoView({behavior:'smooth'})}
window.paidNotice=async()=>{if(!sb||!comp||window._paying)return;window._paying=true;const waWin=cfg.supportWhatsapp?window.open('','_blank'):null;try{const {data}=await sb.auth.getSession();const token=data?.session?.access_token;if(!token){if(waWin)waWin.close();return toast('Sua sessão expirou. Entre novamente.')}
 const r=await fetch('/api/payment-request',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({plan_months:plan.m,plan_value:plan.v})});const j=await r.json().catch(()=>({}));if(!r.ok||!j.ok){if(waWin)waWin.close();return toast(j.error||'Não foi possível registrar o pagamento.')}
 toast('Recebido! Aguardando confirmação do Pix.');
 if(waWin)waWin.location='https://wa.me/'+cfg.supportWhatsapp.replace(/\D/g,'')+'?text='+encodeURIComponent('Olá! Paguei o AgendaGo ('+(comp?comp.name:'')+', '+money(plan.v)+'). Segue meu comprovante.');
 lojistaTab('assinatura')}finally{window._paying=false}};
async function finishCompanySignup(data,accessToken){
 const r=await fetch('/api/tenant-signup',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+accessToken},body:JSON.stringify(data)});
 const j=await r.json().catch(()=>({}));if(!r.ok||!j.ok)throw new Error(j.error||'Não foi possível concluir o cadastro.');
 localStorage.removeItem('pendingCompanySignup');comp=j.company;loj={user_id:comp.owner_user_id,company_slug:comp.slug};sessionStorage.loj=JSON.stringify({s:comp.slug});setAcc(comp.segment);
 $('#app').innerHTML='<div class="logo">Agenda<b>Go</b><i>.</i></div><div class="card" style="text-align:center"><h2>Conta criada ✓</h2><p><b>'+esc(comp.name)+'</b><br>Plano '+comp.plan_months+' mês(es) — '+money(comp.plan_value)+'<br>Protocolo '+esc(j.protocol)+'<br>Seu link: <b>'+location.origin+'/'+esc(comp.slug)+'</b></p><p><span class=\"badge ok\">teste grátis ativo até '+br(comp.paid_until)+'</span></p><p class=\"mut\">Seu link já aceita agendamentos. Ao fim dos 5 dias, sem pagamento ele pausa sozinho.</p><button class=\"btn mt\" onclick=\"lojistaTab(\'agenda\')\">Ir para minha agenda</button><button class=\"btn soft mt\" onclick=\"lojistaTab(\'assinatura\')\">Ver planos e pagar depois</button></div>';
}
window.signup=async e=>{e.preventDefault();if(!needSb()||window._busy)return;window._busy=true;const btn=e.target.querySelector('button');if(btn){btn.disabled=true;btn.textContent='Criando conta…'}try{await signupInner(e)}finally{window._busy=false;if(btn&&document.contains(btn)){btn.disabled=false;btn.textContent='Criar conta e começar grátis'}}};
async function signupInner(e){const f=new FormData(e.target);
 const slug=slugify(f.get('company')),lines=f.get('services').split('\n').map(l=>l.trim()).filter(Boolean);
 const services=lines.map(line=>{const m=line.match(/^(.*?)(?:\s*-\s*(\d+(?:[.,]\d{1,2})?))?$/);const nm=(m?.[1]||line).trim(),known=Object.values(THEMES).flatMap(t=>t.services).find(x=>x[0].toLowerCase()===nm.toLowerCase());return{name:nm,duration_min:known?known[1]:60,price:m?.[2]?Number(m[2].replace(',','.')):null}});
 if(!slug||services.some(x=>x.name.length<2||x.name.length>80))return toast('Confira o nome da empresa e os serviços.');
 const payload={company:String(f.get('company')).trim(),slug,segment:f.get('segment'),owner:String(f.get('owner')).trim(),whatsapp:normalizeWhatsapp(f.get('whatsapp')),plan_months:plan.m,plan_value:plan.v,services};
 const email=String(f.get('email')).trim().toLowerCase(),password=String(f.get('password'));
 try{let {data,error}=await sb.auth.signUp({email,password});
  if(error&&/already|registered|exists/i.test(error.message||'')){const si=await sb.auth.signInWithPassword({email,password});if(si.error)return toast('Este e-mail já tem conta. Entre com sua senha ou use “Esqueci minha senha”.');data=si.data;error=null}
  if(error)return toast(error.message);localStorage.setItem('pendingCompanySignup',JSON.stringify(payload));
  if(data?.session?.access_token){await finishCompanySignup(payload,data.session.access_token);return}
  $('#app').innerHTML='<div class="card"><h2>Confirme seu e-mail</h2><p class="mut">Enviamos um link de confirmação para <b>'+esc(email)+'</b>. Depois, volte ao AgendaGo e entre com seu e-mail e senha para concluir o cadastro da empresa.</p><button class="btn" onclick="lojistaLogin()">Já confirmei, entrar</button></div>';
 }catch(err){toast(err.message||'Falha ao criar conta.')}};
// ---- Agenda do cliente /slug
let bk={company:null,services:[],bookings:[],blocks:[]},depCfg={mode:'off',percent:50};
async function bookingPage(slug){if(!needSb())return;$('#app').innerHTML='<div class="card"><p class="mut">Carregando agenda…</p></div>';
 const cq=await sb.rpc('public_booking_page',{p_slug:slug});if(cq.error){$('#app').innerHTML='<div class="card"><h2>Não foi possível carregar</h2><p class="mut">Confira sua conexão e tente novamente.</p><button class="btn" onclick="location.reload()">Tentar novamente</button></div>';return}bk.company=cq.data?.company||null;bk.services=cq.data?.services||[];bk.bookings=cq.data?.bookings||[];bk.blocks=cq.data?.blocks||[];
 if(!bk.company){$('#app').innerHTML=`<div class="card"><h2>Negócio não encontrado</h2><p class="mut">Confira o link recebido.</p><button class="btn ghost" onclick="go('/')">Voltar</button></div>`;return}
 setAcc(bk.company.segment);
 const c=bk.company,expired=c.paid_until&&new Date(c.paid_until+'T23:59')<new Date();
 if(c.status!=='active'||expired){$('#app').innerHTML=`<div class="card"><h2>${esc(c.name)}</h2><p><span class="badge ${c.status==='pending'?'warn':'bad'}">${c.status==='pending'?'aguardando ativação':'assinatura vencida'}</span></p>
 <p class="mut">${c.status==='pending'?'Estamos conferindo o pagamento. Volte em instantes.':'Agendamento pausado. Fale com o negócio para renovar.'}</p>
 ${c.whatsapp?`<a class="btn" target="_blank" rel="noopener" href="${waLink(c.whatsapp)}">Falar no WhatsApp</a>`:''}</div>`;return}
 if(!bk.services.length){$('#app').innerHTML='<div class="card"><h2>'+esc(c.name)+'</h2><p class="mut">Este negócio ainda não cadastrou serviços para agendamento online.</p>'+(c.whatsapp?'<a class="btn" target="_blank" rel="noopener" href="'+waLink(c.whatsapp)+'">Falar no WhatsApp</a>':'')+'</div>';return}
 sel={service:bk.services[0],date:null,time:null,payDeposit:false};calCursor=new Date();
 try{const dr=await fetch('/api/deposit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'public-config',slug})});const dj=await dr.json();if(dj.ok)depCfg=dj.deposit}catch(e){}
 renderBooking()}
function hoursFor(){const[a,b]=theme(bk.company.segment).hours,o=[];for(let h=a;h<b;h++){o.push(String(h).padStart(2,'0')+':00');o.push(String(h).padStart(2,'0')+':30')}return o}
const minutesOf=t=>{const m=String(t||'').match(/^(\d{1,2}):(\d{2})/);return m?Number(m[1])*60+Number(m[2]):0};
function appliesToDate(block,ds){if(!block.weekly)return block.block_date===ds;if(!block.block_date)return false;
 const start=new Date(block.block_date+'T12:00:00'),target=new Date(ds+'T12:00:00');
 return target>=start&&start.getDay()===target.getDay()}
function dayBlocked(ds){return bk.blocks.some(x=>appliesToDate(x,ds)&&!x.start_time)}
function freeTimes(ds){if(dayBlocked(ds))return[];
 const now=new Date(),today=dstr(now),serviceDuration=Math.max(15,Number(sel.service?.duration_min)||60);
 const [openHour,closeHour]=theme(bk.company.segment).hours;
 return hoursFor().filter(t=>{
  const start=minutesOf(t),end=start+serviceDuration;
  if(end>closeHour*60)return false;
  if(ds===today&&start<=now.getHours()*60+now.getMinutes())return false;
  const overlaps=(a,b,c,d)=>a<d&&c<b;
  const booked=bk.bookings.filter(b=>b.booking_date===ds).some(b=>{
   const bs=minutesOf(b.booking_time),known=bk.services.find(s=>s.name===b.service_name);
   const be=bs+Math.max(15,Number(known?.duration_min)||60);
   return overlaps(start,end,bs,be);
  });
  if(booked)return false;
  return !bk.blocks.some(x=>appliesToDate(x,ds)&&x.start_time&&overlaps(start,end,minutesOf(x.start_time),minutesOf(x.end_time||'23:59')));
 })}
function calendarHTML(onPick){const y=calCursor.getFullYear(),m=calCursor.getMonth();
 const first=new Date(y,m,1),start=(first.getDay()+6)%7,days=new Date(y,m+1,0).getDate(),today=dstr(new Date());
 let cells=['S','T','Q','Q','S','S','D'].map(d=>`<div class="dow">${d}</div>`).join('')+'<div></div>'.repeat(start);
 for(let d=1;d<=days;d++){const ds=dstr(new Date(y,m,d)),past=ds<today,free=past?0:freeTimes(ds).length;
  cells+=`<button class="day ${sel.date===ds?'on':''} ${past||!free?'off':''}" ${past||!free?'disabled':''} onclick="${onPick}('${ds}')">${d}${free?'<span class="dot"></span>':''}</button>`}
 const nowD=new Date(),atMin=y===nowD.getFullYear()&&m===nowD.getMonth(),maxD=new Date(nowD.getFullYear(),nowD.getMonth()+2,1),atMax=y===maxD.getFullYear()&&m===maxD.getMonth();
 return `<div class="calhead"><button class="btn ghost sm" ${atMin?'disabled':''} onclick="calMove(-1)" aria-label="Mês anterior">‹</button>
 <b>${calCursor.toLocaleDateString('pt-BR',{month:'long',year:'numeric'})}</b>
 <button class="btn ghost sm" ${atMax?'disabled':''} onclick="calMove(1)" aria-label="Próximo mês">›</button></div><div class="cal">${cells}</div>`}
window.calMove=n=>{keepClient();const now=new Date(),min=new Date(now.getFullYear(),now.getMonth(),1),max=new Date(now.getFullYear(),now.getMonth()+2,1),next=new Date(calCursor.getFullYear(),calCursor.getMonth()+n,1);if(next<min||next>max)return;calCursor=next;renderBooking()};
function renderBooking(){const c=bk.company;
 $('#app').innerHTML=`<div class="hero"><span class="badge">${theme(c.segment).label}</span><h1>${esc(c.name)}</h1>
 <p class="mut">Escolha serviço, dia e horário. Sem cadastro.</p></div>
 <div class="card"><h3>1. Serviço</h3><div class="chips">${bk.services.map((s,i)=>`<button class="chip ${sel.service&&sel.service.name===s.name?'on':''}" onclick="pickService(${i})">${esc(s.name)}${s.price?' · '+money(s.price):''}</button>`).join('')}</div>
 <h3>2. Dia</h3>${calendarHTML('pickDay')}
 <h3>3. Horário</h3><div class="chips">${sel.date?(freeTimes(sel.date).map(t=>`<button class="chip ${sel.time===t?'on':''}" onclick="pickTime('${t}')">${t}</button>`).join('')||'<span class="mut">Sem horários livres neste dia.</span>'):'<span class="mut">Escolha um dia acima.</span>'}</div></div>
 <div class="card"><h3>4. Seus dados</h3><form onsubmit="book(event)">
 <label>Seu nome<input name="name" id="bkName" required autocomplete="name" value="${esc(sel.clientName||'')}"></label><label>WhatsApp<input name="whatsapp" id="bkWa" required inputmode="tel" autocomplete="tel" placeholder="61 99999-9999" value="${esc(sel.clientWa||'')}"></label>
 ${depBlockHTML()}
 <label style="font-weight:400"><input type="checkbox" required style="width:auto"> Autorizo o uso dos meus dados para este agendamento (LGPD).</label>
 <button class="btn mt" ${sel.date&&sel.time?'':'disabled'}>Confirmar ${sel.date?br(sel.date):''} ${sel.time||''}</button></form><div id="done"></div></div>
 <div class="card"><details><summary>Já agendei — consultar / cancelar</summary>
 <form onsubmit="lookup(event)" class="mt"><label>Código do comprovante<input name="code" required></label>
 <label>WhatsApp<input name="whatsapp" required></label><button class="btn ghost">Consultar</button></form><div id="lk"></div></details></div>
 <footer><a class="footerlink" onclick="lojistaLogin()">Sou lojista</a></footer>`}
function depBlockHTML(){if(!depCfg||depCfg.mode==='off'||!sel.service||!(Number(sel.service.price)>0))return'';
 const c=depositCalc(sel.service.price,depCfg.percent);if(!c)return'';
 const info=`<p class="mut">Total <b>${money(c.total)}</b> · sinal de ${c.percent}%: <b>${money(c.amount)}</b> no Pix agora · restante <b>${money(c.remaining)}</b> no atendimento. Horário reservado por 30 minutos até a lojista confirmar o sinal.</p>
 <p class="mut">Cancelamento com mais de 24h: reembolso ou crédito. Menos de 24h: crédito para remarcar. Falta sem aviso: sinal retido.</p>`;
 if(depCfg.mode==='required')return`<div class="ticket"><h3>Sinal obrigatório de ${c.percent}%</h3>${info}<label style="font-weight:400"><input type="checkbox" required style="width:auto"> Aceito a política do sinal acima.</label></div>`;
 return`<div class="ticket"><h3>Sinal de ${c.percent}% (opcional)</h3>${info}<label style="font-weight:400"><input type="checkbox" id="payDeposit" style="width:auto" ${sel.payDeposit?'checked':''} onchange="sel.payDeposit=this.checked"> Quero garantir meu horário pagando o sinal agora.</label></div>`}
function keepClient(){const n=$('#bkName'),w=$('#bkWa');if(n)sel.clientName=n.value;if(w)sel.clientWa=w.value}
window.pickService=i=>{keepClient();sel.service=bk.services[i];if(sel.date&&(!sel.time||!freeTimes(sel.date).includes(sel.time)))sel.time=null;renderBooking()};
window.pickDay=ds=>{keepClient();sel.date=ds;sel.time=null;renderBooking()};
window.pickTime=t=>{keepClient();sel.time=t;renderBooking()};
window.book=async e=>{
 e.preventDefault();
 if(!sel.service||!sel.date||!sel.time)return toast('Escolha serviço, data e horário.');
 const f=new FormData(e.target),clientName=String(f.get('name')||'').trim(),clientPhone=normalizeWhatsapp(f.get('whatsapp'));sel.clientName=clientName;sel.clientWa=clientPhone;
 if(!validBookingInput({name:clientName,whatsapp:clientPhone,date:sel.date,time:sel.time}))return toast('Confira seu nome, WhatsApp e horário.');
 if(!freeTimes(sel.date).includes(sel.time))return toast('Esse horário não está mais disponível. Escolha outro.');
 if(window._busy)return;window._busy=true;const btn=e.target.querySelector('button');if(btn){btn.disabled=true;btn.textContent='Confirmando…'}try{
 const r=await fetch('/api/public-action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'book',slug:bk.company.slug,service_name:sel.service.name,client_name:clientName,client_whatsapp:clientPhone,booking_date:sel.date,booking_time:sel.time,pay_deposit:depCfg.mode==='required'||!!sel.payDeposit})}),j=await r.json().catch(()=>({}));
 if(!r.ok||!j.ok){window._busy=false;toast(j.error||'Erro ao confirmar agendamento. Tente novamente.');return bookingPage(bk.company.slug)}const code=j.code;
 if(j.status==='awaiting_deposit'&&j.deposit){const d=j.deposit,codePix=pixPayload(d.pix_key,d.pix_name,d.amount);window._depCode=codePix;
  let qr='';try{const q=qrcode(0,'M');q.addData(codePix);q.make();qr='<div class="qr" role="img" aria-label="QR Code Pix do sinal">'+q.createSvgTag({cellSize:6,margin:16,scalable:true})+'</div>'}catch(_){}
  const txt2=`Reservei ${sel.service.name} em ${bk.company.name} (${br(sel.date)} ${sel.time}), código ${code}. Vou pagar o sinal de ${money(d.amount)} no Pix.`;
  $('#done').innerHTML=`<div class="ticket mt"><h3>⏳ Horário reservado por ${d.minutes} minutos</h3>
  <p>Pague o sinal de <b>${money(d.amount)}</b> (${d.percent}% de ${money(d.total)}) no Pix para <b>${esc(d.pix_name)}</b>. Restante de <b>${money(d.remaining)}</b> no atendimento.<br>Código <b>${esc(code)}</b></p>${qr}
  <button class="btn soft" onclick="copyText(window._depCode)">Copiar Pix copia-e-cola</button>
  ${bk.company.whatsapp?`<a class="btn mt" target="_blank" rel="noopener" href="${waLink(bk.company.whatsapp)}?text=${encodeURIComponent(txt2)}">Já paguei — avisar no WhatsApp</a>`:''}
  <p class="mut">A reserva só confirma após a lojista conferir o Pix. Sem pagamento em ${d.minutes} min, o horário é liberado.</p></div>`;
  bk.bookings.push({booking_date:sel.date,booking_time:sel.time,status:'awaiting_deposit',service_name:sel.service.name});if(btn)btn.textContent='Reservado ⏳';return}
 window._receipt='';const txt=`Agendamento confirmado — ${bk.company.name}\\n${sel.service.name} · ${br(sel.date)} às ${sel.time}\\nCódigo: ${code}`;
 window._receipt=txt;$('#done').innerHTML=`<div class="ticket mt"><h3>✅ Agendado!</h3><p>${esc(sel.service.name)}<br><b>${br(sel.date)} às ${sel.time}</b><br>Código <b>${esc(code)}</b></p>
 <button class="btn soft" onclick="copyText(window._receipt)">Copiar comprovante</button>
 ${bk.company.whatsapp?`<a class="btn mt" target="_blank" rel="noopener" href="${waLink(bk.company.whatsapp)}?text=${encodeURIComponent(txt)}">Avisar no WhatsApp</a>`:''}</div>`;
 bk.bookings.push({booking_date:sel.date,booking_time:sel.time,status:'confirmed',service_name:sel.service.name});if(btn)btn.textContent='Agendado ✓'}finally{window._busy=false}
};
window.lookup=async e=>{e.preventDefault();const f=new FormData(e.target),code=String(f.get('code')).trim().toUpperCase(),whatsapp=normalizeWhatsapp(f.get('whatsapp'));
 try{const r=await fetch('/api/booking-action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'lookup',slug:bk.company.slug,code,whatsapp})}),j=await r.json();
 if(!r.ok||!j.ok){$('#lk').innerHTML='<p class="mut">Não encontrado. Confira código e WhatsApp.</p>';return}
 const b=j.booking;$('#lk').innerHTML='<div class="item"><b>'+esc(b.service_name)+'</b> — '+br(b.booking_date)+' às '+esc(b.booking_time)+'<br><span class="badge '+(b.status==='cancelled'?'bad':'ok')+'">'+statusLabel(b.status)+'</span>'+(b.status!=='cancelled'?'<button class="btn danger sm mt" onclick="cancelBooking(\''+code+'\',\''+whatsapp+'\')">Cancelar agendamento</button>':'')+'</div>';
 }catch(_){$('#lk').innerHTML='<p class="mut">Falha de conexão. Tente novamente.</p>'}};
window.cancelBooking=async(code,whatsapp)=>{if(!confirm('Cancelar este agendamento?'))return;try{const r=await fetch('/api/booking-action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel',slug:bk.company.slug,code,whatsapp})}),j=await r.json();if(!r.ok||!j.ok)return toast(j.error||'Não foi possível cancelar.');toast('Agendamento cancelado');bookingPage(bk.company.slug)}catch(_){toast('Falha de conexão. Tente novamente.')}};
// ---- Lojista
window.lojistaLogin=async()=>{if(sb&&!loj){try{const {data}=await sb.auth.getSession();if(data?.session){const q=await sb.from('companies').select('*').eq('owner_user_id',data.session.user.id).maybeSingle();if(q.data){comp=q.data;loj={user_id:data.session.user.id,company_slug:comp.slug};setAcc(comp.segment);const active=comp.status==='active'&&!(comp.paid_until&&new Date(comp.paid_until+'T23:59')<new Date());return lojistaTab(active?'agenda':'assinatura')}}}catch(e){}}
 $('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i></div>
 <div class="card"><h2>Sou lojista</h2><form onsubmit="doLogin(event)">
 <label>E-mail<input name="email" type="email" required autocomplete="username"></label>
 <label>Senha<input name="password" type="password" required autocomplete="current-password"></label>
 <button class="btn">Entrar</button></form>
 <button class="btn ghost mt" onclick="home()">Voltar</button>
 <p class="small mt"><a href="#" onclick="forgotPassword();return false">Esqueci minha senha</a></p><p class="small mt">Ainda não tem conta? <a href="#" onclick="sales();return false">Teste grátis por 5 dias</a></p></div>`};
window.forgotPassword=async()=>{if(!needSb())return;const email=String($('input[name=email]')?.value||'').trim().toLowerCase();if(!email)return toast('Informe seu e-mail primeiro.');const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/?reset=1'});toast(error?'Não foi possível enviar o link. Confira o e-mail.':'Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.')};
function resetPasswordPage(){$('#app').innerHTML='<div class="card"><h2>Redefinir senha</h2><p class="mut">Crie uma nova senha para sua conta AgendaGo.</p><form onsubmit="completePasswordReset(event)"><label>Nova senha<input name="password" type="password" minlength="8" required autocomplete="new-password"></label><button class="btn">Salvar nova senha</button></form></div>';}
window.completePasswordReset=async e=>{e.preventDefault();const f=new FormData(e.target),{error}=await sb.auth.updateUser({password:String(f.get('password'))});if(error)return toast('Não foi possível atualizar a senha. Abra novamente o link recebido.');await sb.auth.signOut();history.replaceState({},'', '/');toast('Senha atualizada. Entre com seu e-mail e a nova senha.');lojistaLogin()};
window.doLogin=async e=>{e.preventDefault();if(!needSb()||window._busy)return;window._busy=true;const btn=e.target.querySelector('button');if(btn){btn.disabled=true;btn.textContent='Entrando…'}try{await doLoginInner(e)}finally{window._busy=false;if(btn&&document.contains(btn)){btn.disabled=false;btn.textContent='Entrar'}}};
async function doLoginInner(e){const f=new FormData(e.target);
 const {data,error}=await sb.auth.signInWithPassword({email:String(f.get('email')).trim().toLowerCase(),password:String(f.get('password'))});
 if(error)return toast(String(error.message||'').toLowerCase().includes('email not confirmed')?'Confirme seu e-mail antes de entrar.':'E-mail ou senha incorretos.');
 if(!data?.session)return toast('Não foi possível iniciar a sessão. Tente novamente.');
 const pending=localStorage.getItem('pendingCompanySignup');
 if(pending){try{return await finishCompanySignup(JSON.parse(pending),data.session.access_token)}catch(err){return toast(err.message||'Não foi possível finalizar o cadastro.')}}
 const q=await sb.from('companies').select('*').eq('owner_user_id',data.user.id).maybeSingle();
 if(q.error)return toast('Não foi possível carregar sua empresa. Tente novamente.');
 if(!q.data){$('#app').innerHTML='<div class="card"><h2>Falta concluir seu cadastro</h2><p class="mut">Seu login existe, mas a empresa ainda não foi criada. Complete os dados da empresa para gerar seu link.</p><button class="btn" onclick="register()">Completar cadastro da empresa</button><button class="btn ghost mt" onclick="lojOut()">Sair</button></div>';return}
 comp=q.data;loj={user_id:data.user.id,company_slug:comp.slug};sessionStorage.loj=JSON.stringify({s:comp.slug});setAcc(comp.segment);
 const active=comp.status==='active'&&!(comp.paid_until&&new Date(comp.paid_until+'T23:59')<new Date());
 lojistaTab(active?'agenda':'assinatura')};
window.lojOut=async()=>{try{if(sb)await sb.auth.signOut()}finally{loj=null;comp=null;sessionStorage.removeItem('loj');home()}};

// ---- Agenda da lojista: calendário mensal (quem + horário) + detalhe do dia
let lojCal={cursor:new Date(),day:dstr(new Date()),list:[],services:[],upcoming:0};
function groupBookingsByDay(list){const m={};for(const b of list||[]){if(!b||!b.booking_date)continue;(m[b.booking_date]=m[b.booking_date]||[]).push(b)}for(const k in m)m[k].sort((a,b)=>String(a.booking_time).localeCompare(String(b.booking_time)));return m}
const firstName=n=>String(n||'Cliente').trim().split(/\s+/)[0];
function endTime(b){const svc=lojCal.services.find(x=>x.name===b.service_name),dur=Math.max(15,Number(svc?.duration_min)||60),t=minutesOf(b.booking_time)+dur;return String(Math.floor(t/60)%24).padStart(2,'0')+':'+String(t%60).padStart(2,'0')}
function lojAgendaHTML(){
 const y=lojCal.cursor.getFullYear(),m=lojCal.cursor.getMonth(),today=dstr(new Date());
 const byDay=groupBookingsByDay(lojCal.list),first=new Date(y,m,1),start=(first.getDay()+6)%7,days=new Date(y,m+1,0).getDate();
 const todayCount=(byDay[today]||[]).filter(b=>b.status!=='cancelled').length;
 let cells=['seg','ter','qua','qui','sex','sáb','dom'].map(d=>`<div class="dow">${d}</div>`).join('')+'<div></div>'.repeat(start);
 for(let d=1;d<=days;d++){const ds=dstr(new Date(y,m,d)),all=byDay[ds]||[],act=all.filter(b=>b.status!=='cancelled');
  cells+=`<button type="button" class="lojday ${ds===lojCal.day?'on':''} ${ds===today?'today':''} ${ds<today?'past':''}" onclick="lojCalPick('${ds}')" aria-label="${br(ds)}: ${act.length} agendamento(s)"><span class="dnum">${d}</span>${act.slice(0,2).map(b=>`<span class="lentry"><b>${esc(b.booking_time)}</b> ${esc(firstName(b.client_name))}</span>`).join('')}${act.length>2?`<span class="lmore">+${act.length-2} mais</span>`:''}</button>`}
 const dayList=byDay[lojCal.day]||[],dayAct=dayList.filter(b=>b.status!=='cancelled');
 const dayLabel=new Date(lojCal.day+'T12:00').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'});
 return `<div class="kpis"><div class="kpi"><b>${todayCount}</b><span class="mut">hoje</span></div>
  <div class="kpi"><b>${lojCal.upcoming}</b><span class="mut">próximos</span></div>
  <div class="kpi"><b>${br(comp.paid_until)}</b><span class="mut">vencimento</span></div></div>
  <div class="card"><div class="calhead"><button class="btn ghost sm" onclick="lojCalMove(-1)" aria-label="Mês anterior">‹</button>
  <b style="text-transform:capitalize">${lojCal.cursor.toLocaleDateString('pt-BR',{month:'long',year:'numeric'})}</b>
  <button class="btn ghost sm" onclick="lojCalMove(1)" aria-label="Próximo mês">›</button></div>
  <div class="lojcal">${cells}</div>
  <button class="btn soft sm mt" onclick="lojCalToday()">Hoje</button></div>
  <div class="card"><h3 style="text-transform:capitalize">${dayLabel}</h3>
  <p class="mut">${dayAct.length?dayAct.length+' agendamento(s)':'Nenhum agendamento neste dia.'}</p>
  ${dayList.map(b=>`<div class="item ${b.status==='cancelled'?'cancelled':''}"><div class="slot"><b>${esc(b.booking_time)}–${endTime(b)}</b><div><b>${esc(b.client_name)}</b><br><span class="mut">${esc(b.service_name)} · ${esc(b.client_whatsapp)} · código ${esc(b.code||'')}</span></div>
  <span class="badge ${b.status==='cancelled'?'bad':b.status==='awaiting_deposit'?'warn':'ok'}">${statusLabel(b.status)}</span></div>
  ${b.status==='awaiting_deposit'?`<div class="row mt"><button class="btn sm" onclick="lojConfirmDeposit('${b.id}')">Confirmar sinal recebido</button></div>`:''}
  ${b.status!=='cancelled'?`<div class="row mt"><a class="btn soft sm" target="_blank" rel="noopener" href="${waLink(b.client_whatsapp)}">WhatsApp</a>
  <button class="btn danger sm" onclick="lojCancel('${b.id}')">Cancelar</button></div>`:''}</div>`).join('')}</div>
  <div class="card"><h3>Lançar manual (balcão/telefone)</h3><form onsubmit="manualBook(event)">
  <label>Cliente<input name="name" required></label><label>WhatsApp<input name="whatsapp" required></label>
  <label>Serviço<input name="service" required></label><div class="row"><div><label>Data<input type="date" name="date" required value="${lojCal.day<today?today:lojCal.day}"></label></div>
  <div><label>Hora<input type="time" name="time" required></label></div></div><button class="btn">Lançar</button></form></div>`}
window.lojCalPick=ds=>{lojCal.day=ds;const el=$('#lojAgenda');if(el)el.innerHTML=lojAgendaHTML()};
window.lojCalMove=n=>{lojCal.cursor=new Date(lojCal.cursor.getFullYear(),lojCal.cursor.getMonth()+n,1);const t=new Date();lojCal.day=(lojCal.cursor.getFullYear()===t.getFullYear()&&lojCal.cursor.getMonth()===t.getMonth())?dstr(t):dstr(lojCal.cursor);lojistaTab('agenda')};
window.lojCalToday=()=>{lojCal.cursor=new Date();lojCal.day=dstr(new Date());lojistaTab('agenda')};

function lojNav(tab){return `<nav class="nav">${[['assinatura','Assinatura'],['agenda','Agenda'],['servicos','Serviços'],['bloqueios','Bloqueios'],['ajustes','Ajustes']].map(([k,l])=>`<button class="${tab===k?'on':''}" onclick="lojistaTab('${k}')">${l}</button>`).join('')}<button onclick="lojOut()">Sair</button></nav>`}
window.lojistaTab=async tab=>{if(!loj)return lojistaLogin();
 comp=(await sb.from('companies').select('*').eq('slug',comp.slug).maybeSingle()).data||comp;
 let body='';
 if(tab==='assinatura'){plan={m:comp.plan_months||1,v:+comp.plan_value||15};
  const active=comp.status==='active'&&!(comp.paid_until&&new Date(comp.paid_until+'T23:59')<new Date());
  const tr=trialInfo(comp);
  const statusTxt=tr?(tr.expired?'teste grátis encerrado em '+br(tr.until):'teste grátis até '+br(tr.until)+(tr.daysLeft===0?' — último dia':' — '+tr.daysLeft+' dia(s) restante(s)')):(active?'ativa até '+br(comp.paid_until):comp.status==='pending'?'aguardando pagamento/confirmação':'vencida ou suspensa');
  body=`<div class="card"><h3>Status da assinatura</h3>
  <p><span class="badge ${active?'ok':'warn'}">${statusTxt}</span></p>
  ${tr&&!tr.expired?'<p class="mut">Você está nos <b>5 dias grátis</b>: agenda liberada, sem cartão. Pague o Pix abaixo quando quiser continuar — os dias restantes do teste somam ao plano. Sem pagamento, o link pausa sozinho ao fim do teste.</p>':''}
  ${tr&&tr.expired?'<p class="mut">Seu teste de 5 dias acabou e o link está pausado para novos agendamentos. Pague o Pix abaixo para reativar na hora após a conferência.</p>':''}
  <p class="mut">Seu link: <b>${location.origin}/${esc(comp.slug)}</b>${active?'':'<br>O link volta a aceitar agendamentos após a ativação. Enquanto isso, configure serviços e bloqueios à vontade.'}</p></div>
  <div class="card"><h3>Plano</h3><div class="plans">${PLANS.map(([m,v,t])=>`<button type="button" class="plan ${m===plan.m?'on':''}" onclick="setPlan(${m},${v},this);document.getElementById('pix').innerHTML=''"><span class="tag">${t}</span><br><b>${money(v)}</b><br><span class="mut">${m} ${m===1?'mês':'meses'}</span></button>`).join('')}</div>
  <h3>Forma de pagamento</h3><button class="btn" onclick="showPix()">Pagar com Pix</button>
  <div id="pix" class="mt"></div>
  <button class="btn ghost mt" onclick="home()">Continuar depois</button></div>`}
 if(tab==='agenda'){const y=lojCal.cursor.getFullYear(),m=lojCal.cursor.getMonth();
  const from=dstr(new Date(y,m,1)),to=dstr(new Date(y,m+1,0));
  const [bq,sq,cq]=await Promise.all([
   sb.from('bookings').select('*').eq('company_slug',comp.slug).gte('booking_date',from).lte('booking_date',to).order('booking_date').order('booking_time'),
   sb.from('services').select('*').eq('company_slug',comp.slug),
   sb.from('bookings').select('id',{count:'exact',head:true}).eq('company_slug',comp.slug).gte('booking_date',dstr(new Date())).neq('status','cancelled')]);
  lojCal.list=bq.data||[];lojCal.services=sq.data||[];lojCal.upcoming=cq.count||0;
  body=`<div id="lojAgenda">${lojAgendaHTML()}</div>`}
 if(tab==='servicos'){const list=(await sb.from('services').select('*').eq('company_slug',comp.slug)).data||[];
  body=`<div class="card"><h3>Serviços</h3>${list.map(s=>`<div class="item"><b>${esc(s.name)}</b> <span class="mut">${s.duration_min}min · ${money(s.price)}</span>
  <button class="btn danger sm" onclick="delService('${s.id}')">Excluir</button></div>`).join('')||'<p class="mut">Nenhum serviço. Adicione abaixo.</p>'}
  <form onsubmit="addService(event)" class="mt"><label>Nome<input name="name" required></label>
  <div class="row"><div><label>Duração (min)<input name="dur" type="number" value="60"></label></div>
  <div><label>Preço (R$)<input name="price" type="number" step="0.01"></label></div></div>
  <button class="btn">Adicionar serviço</button></form></div>`}
 if(tab==='bloqueios'){const list=(await sb.from('blocks').select('*').eq('company_slug',comp.slug).order('block_date')).data||[];
  body=`<div class="card"><h3>Bloqueios (folga, feriado, almoço)</h3>
  ${list.map(b=>`<div class="item"><b>${br(b.block_date)}</b> ${b.start_time?b.start_time+'–'+(b.end_time||''):''} ${b.weekly?'(toda semana)':''} <span class="mut">${esc(b.reason||'')}</span>
  <button class="btn danger sm" onclick="delBlock('${b.id}')">Remover</button></div>`).join('')||'<p class="mut">Nenhum bloqueio.</p>'}
  <form onsubmit="addBlock(event)" class="mt"><label>Data<input type="date" name="date" required></label>
  <div class="row"><div><label>Das (opcional)<input type="time" name="start"></label></div>
  <div><label>Até<input type="time" name="end"></label></div></div>
  <label>Motivo<input name="reason" placeholder="Folga"></label>
  <label style="font-weight:400"><input type="checkbox" name="weekly" style="width:auto"> Repetir toda semana</label>
  <button class="btn mt">Bloquear</button></form></div>`}
 if(tab==='ajustes'){let dc={mode:'off',percent:50,pix_key:'',pix_name:''};try{const {data}=await sb.auth.getSession();const r=await fetch('/api/deposit',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(data?.session?.access_token||'')},body:JSON.stringify({action:'get'})}),j=await r.json();if(j.ok)dc=j.deposit}catch(e){}
  body=`<div class="card"><h3>Sinal para reservar (Pix direto pra você)</h3>
  <p class="mut">Cliente paga o sinal no seu Pix, o horário fica reservado por 30 minutos e você confirma aqui na Agenda. Sem sinal confirmado, o horário libera sozinho.</p>
  <form onsubmit="saveDeposit(event)">
  <label>Sinal<select name="mode">
   <option value="off" ${dc.mode==='off'?'selected':''}>Desligado — sem sinal</option>
   <option value="optional" ${dc.mode==='optional'?'selected':''}>Opcional — cliente escolhe pagar</option>
   <option value="required" ${dc.mode==='required'?'selected':''}>Obrigatório — só confirma com sinal</option></select></label>
  <label>Percentual do serviço<input name="percent" type="number" min="1" max="100" value="${dc.percent||50}"></label>
  <label>Sua chave Pix<input name="pix_key" value="${esc(dc.pix_key||'')}" placeholder="CPF, e-mail, telefone ou aleatória"></label>
  <label>Nome do recebedor<input name="pix_name" value="${esc(dc.pix_name||'')}" placeholder="Como aparece no banco"></label>
  <button class="btn">Salvar sinal</button></form></div>`+`<div class="card"><h3>Ajustes</h3>
  <p class="mut">Seu link da bio:<br><b>${location.origin}/${esc(comp.slug)}</b></p>
  <button class="btn soft" onclick="copyText('${location.origin}/${esc(comp.slug)}')">Copiar link</button>
  <form onsubmit="saveSettings(event)" class="mt"><label>Nome do negócio<input name="name" value="${esc(comp.name)}" required></label>
  <label>WhatsApp<input name="whatsapp" value="${esc(comp.whatsapp||'')}"></label>
  <label>Tema / ramo<select name="segment">${Object.entries(THEMES).map(([k,t])=>`<option value="${k}" ${comp.segment===k?'selected':''}>${t.label}</option>`).join('')}</select></label>
  <button class="btn">Salvar</button></form>
  <details><summary>Trocar senha</summary><form onsubmit="changePass(event)" class="mt">
  <label>Nova senha<input name="password" type="password" minlength="8" required autocomplete="new-password"></label><button class="btn ghost">Trocar</button></form></details>
  <p class="small">Agenda de 1 profissional por empresa. Lembrete automático no WhatsApp: fase 2 — por enquanto use o botão WhatsApp em cada agendamento.</p></div>`}
 const trH=trialInfo(comp);
 $('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i></div><h1>${esc(comp.name)}</h1>
 <p class="mut">${theme(comp.segment).label} · ${trH?(trH.expired?'teste grátis encerrado em '+br(trH.until):'teste grátis até '+br(trH.until)+(trH.daysLeft===0?' (último dia)':' ('+trH.daysLeft+' dia(s) restante(s))')):'plano até '+br(comp.paid_until)}</p>${body}${lojNav(tab)}`};
window.lojConfirmDeposit=async id=>{try{const {data}=await sb.auth.getSession();const r=await fetch('/api/deposit',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(data?.session?.access_token||'')},body:JSON.stringify({action:'confirm',booking_id:id})}),j=await r.json();if(!r.ok||!j.ok)return toast(j.error||'Não foi possível confirmar.');toast('Sinal confirmado ✓ Agendamento confirmado.');lojistaTab('agenda')}catch(_){toast('Falha de conexão.')}};
window.lojCancel=async id=>{if(!confirm('Cancelar este agendamento?'))return;const r=await sb.from('bookings').update({status:'cancelled'}).eq('id',id);if(r.error)return toast('Não foi possível cancelar. Tente novamente.');toast('Cancelado');lojistaTab('agenda')};
window.manualBook=async e=>{e.preventDefault();const f=new FormData(e.target);
 const wa=normalizeWhatsapp(f.get('whatsapp'));if(wa.length<10||wa.length>11)return toast('Confira o WhatsApp com DDD.');
 if(String(f.get('date'))<dstr(new Date()))return toast('Escolha uma data de hoje em diante.');
 const r=await sb.from('bookings').insert({company_slug:comp.slug,service_name:String(f.get('service')).trim(),client_name:String(f.get('name')).trim(),client_whatsapp:wa,booking_date:f.get('date'),booking_time:f.get('time'),code:secureBookingCode(),status:'confirmed'});
 toast(r.error?'Não foi possível lançar: horário ocupado ou dados inválidos.':'Lançado');if(!r.error)lojistaTab('agenda')};
window.addService=async e=>{e.preventDefault();const f=new FormData(e.target);
 const dur=Math.min(480,Math.max(15,+f.get('dur')||60)),price=f.get('price')===''?null:+f.get('price');
 if(price!==null&&(!(price>=0)||price>100000))return toast('Confira o preço do serviço.');
 const r=await sb.from('services').insert({company_slug:comp.slug,name:String(f.get('name')).trim(),duration_min:dur,price,active:true});
 if(r.error)return toast('Não foi possível adicionar o serviço.');lojistaTab('servicos')};
window.delService=async id=>{if(!confirm('Excluir este serviço?'))return;const r=await sb.from('services').delete().eq('id',id);if(r.error)return toast('Não foi possível excluir.');lojistaTab('servicos')};
window.addBlock=async e=>{e.preventDefault();const f=new FormData(e.target);
 if(f.get('start')&&f.get('end')&&f.get('end')<=f.get('start'))return toast('O horário final deve ser depois do inicial.');
 if(!!f.get('start')!==!!f.get('end'))return toast('Preencha início e fim, ou deixe os dois vazios para bloquear o dia todo.');
 const r=await sb.from('blocks').insert({company_slug:comp.slug,block_date:f.get('date'),start_time:f.get('start')||null,end_time:f.get('end')||null,reason:f.get('reason'),weekly:!!f.get('weekly')});
 if(r.error)return toast('Não foi possível criar o bloqueio.');lojistaTab('bloqueios')};
window.delBlock=async id=>{if(!confirm('Remover este bloqueio?'))return;const r=await sb.from('blocks').delete().eq('id',id);if(r.error)return toast('Não foi possível remover.');lojistaTab('bloqueios')};
window.saveSettings=async e=>{e.preventDefault();const f=new FormData(e.target);
 const wa=normalizeWhatsapp(f.get('whatsapp'));if(wa&&(wa.length<10||wa.length>11))return toast('Confira o WhatsApp com DDD.');
 const r=await sb.from('companies').update({name:String(f.get('name')).trim(),whatsapp:wa,segment:f.get('segment')}).eq('slug',comp.slug);
 if(r.error)return toast('Não foi possível salvar. Tente novamente.');
 setAcc(f.get('segment'));toast('Salvo');lojistaTab('ajustes')};
window.saveDeposit=async e=>{e.preventDefault();const f=new FormData(e.target);try{const {data}=await sb.auth.getSession();
 const r=await fetch('/api/deposit',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(data?.session?.access_token||'')},body:JSON.stringify({action:'save',deposit:{mode:f.get('mode'),percent:+f.get('percent'),pix_key:String(f.get('pix_key')).trim(),pix_name:String(f.get('pix_name')).trim()}})}),j=await r.json();
 if(!r.ok||!j.ok)return toast(j.error||'Não foi possível salvar.');toast('Sinal salvo ✓')}catch(_){toast('Falha de conexão.')}};
window.changePass=async e=>{e.preventDefault();const f=new FormData(e.target);const r=await sb.auth.updateUser({password:String(f.get('password'))});toast(r.error?'Não foi possível trocar a senha.':'Senha atualizada')};
// ---- Master (login usuário/senha via env MASTER_USER/MASTER_PASSWORD no servidor)
function masterLoginHTML(msg=''){return `<div class="loginwrap"><div class="logo">Agenda<b>Go</b><i>.</i></div>
 <div class="card login"><div class="lock">🔒</div><h2>Master</h2>
 <p class="mut">Área do dono: empresas, aprovação Pix, financeiro e suporte.</p>
 <form onsubmit="masterLogin(event)">
 <label>Usuário<input name="username" required autocomplete="username" placeholder="master" value="${esc(sessionStorage.masterUser||'')}"></label>
 <label>Senha<div class="passrow"><input name="password" id="mpass" type="password" required autocomplete="current-password" placeholder="Sua senha do Master">
 <button type="button" class="btn ghost sm" onclick="const i=document.getElementById('mpass');i.type=i.type==='password'?'text':'password'">Ver</button></div></label>
 <div id="merr" class="err" ${msg?'':'hidden'}>${esc(msg)}</div>
 <button class="btn mt" id="mbtn">Entrar no Master</button></form>
 <button class="btn ghost mt" onclick="go('/')">Voltar ao site</button></div></div>`}
async function masterGate(){let conf={};try{conf=await(await fetch('/api/master-auth')).json()}catch(e){}
 if(!conf.configured){$('#app').innerHTML=masterLoginHTML('Master ainda não configurado: defina MASTER_PASSWORD na Vercel e faça redeploy.');return}
 const t=sessionStorage.masterToken;
 if(t){try{const r=await fetch('/api/master-auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'verify',token:t})});
  if(r.ok)return masterTab('empresas')}catch(e){} sessionStorage.removeItem('masterToken')}
 $('#app').innerHTML=masterLoginHTML()}
window.masterLogin=async e=>{e.preventDefault();const f=new FormData(e.target),btn=$('#mbtn'),err=$('#merr');
 btn.disabled=true;btn.textContent='Entrando…';err.hidden=true;
 try{const r=await fetch('/api/master-auth',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({username:f.get('username'),password:f.get('password')})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok||!j.ok){err.textContent=j.error||'Não foi possível entrar. Tente novamente.';err.hidden=false;return}
  sessionStorage.masterToken=j.token;sessionStorage.masterUser=j.user||String(f.get('username')).trim().toLowerCase();
  toast('Bem-vindo ao Master');masterTab('empresas')}
 catch(_){err.textContent='Sem conexão com o servidor. Confira a internet e tente de novo.';err.hidden=false}
 finally{btn.disabled=false;btn.textContent='Entrar no Master'}};
window.masterOut=()=>{sessionStorage.removeItem('masterToken');toast('Sessão encerrada');go('/')};
function masterNav(tab){return `<nav class="nav">${[['empresas','Empresas'],['financeiro','Financeiro'],['suporte','Suporte']].map(([k,l])=>`<button class="${tab===k?'on':''}" onclick="masterTab('${k}')">${l}</button>`).join('')}<button onclick="masterOut()">Sair</button></nav>`}
async function masterRequest(action,data={}){const r=await fetch('/api/master-data',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+sessionStorage.masterToken},body:JSON.stringify({action,...data})});const j=await r.json().catch(()=>({}));if(!r.ok||!j.ok)throw new Error(j.error||'Falha na operação Master.');return j}
window.masterTab=async tab=>{if(!sessionStorage.masterToken)return masterGate();let body='';try{
 const j=await masterRequest('list',{tab});
 if(tab==='empresas'){const companies=j.companies||[],signups=j.signups||[];
  body=`<div class="card"><h3>Empresas (${companies.length})</h3>${companies.map(c=>{const s=signups.find(x=>x.slug===c.slug);
   return `<div class="item"><b>${esc(c.name)}</b> <span class="mut">/${esc(c.slug)} · ${theme(c.segment).label}</span><br>
   <span class="badge ${c.status==='active'&&!(s&&s.status==='trial'&&trialInfo(c)?.expired)?'ok':c.status==='pending'||(s&&s.status==='trial')?'warn':'bad'}">${s&&s.status==='trial'?(trialInfo(c)?.expired?'teste vencido':'teste grátis'):statusLabel(c.status)}</span>${s&&s.status==='trial'&&c.paid_until&&!trialInfo(c)?.expired?` <span class="badge warn">${trialInfo(c)?.daysLeft??0} dia(s) de teste restante(s)</span>`:''}
   <span class="mut">plano ${c.plan_months}m ${money(c.plan_value)} · até ${br(c.paid_until)}${s?' · protocolo '+esc(s.protocol):''}</span>
   <div class="row mt">${c.status==='pending'||(s&&s.status==='trial')?`<button class="btn sm" onclick="approvePix('${esc(c.slug)}')">Aprovar Pix</button>`:''}
   ${c.status==='active'&&!(s&&s.status==='trial')?`<button class="btn soft sm" onclick="renewCo('${esc(c.slug)}')">Renovar</button>`:''}
   ${c.status==='active'?`<button class="btn danger sm" onclick="setCoStatus('${esc(c.slug)}','suspended')">Suspender</button>`:''}
   ${c.status==='suspended'?`<button class="btn soft sm" onclick="setCoStatus('${esc(c.slug)}','active')">Reativar</button>`:''}
   ${c.whatsapp?`<a class="btn ghost sm" target="_blank" rel="noopener" href="${waLink(c.whatsapp)}">WhatsApp</a>`:''}</div></div>`}).join('')||'<p class="mut">Nenhuma empresa ainda.</p>'}</div>`}
 if(tab==='financeiro'){const fin=j.entries||[],ent=fin.filter(x=>x.kind==='entrada').reduce((a,x)=>a+ +x.amount,0),sai=fin.filter(x=>x.kind==='saida').reduce((a,x)=>a+ +x.amount,0);
  body=`<div class="kpis"><div class="kpi"><b>${money(ent-sai)}</b><span class="mut">saldo</span></div><div class="kpi"><b>${money(ent)}</b><span class="mut">entradas</span></div><div class="kpi"><b>${money(sai)}</b><span class="mut">saídas</span></div></div>
  <div class="card"><h3>Lançar</h3><form onsubmit="finAdd(event)"><div class="row"><div><label>Tipo<select name="kind"><option value="entrada">Entrada</option><option value="saida">Saída</option></select></label></div><div><label>Valor<input name="amount" type="number" min="0.01" step="0.01" required></label></div></div><label>Descrição<input name="description" maxlength="180" required></label><button class="btn">Lançar</button></form></div>
  <div class="card"><h3>Histórico</h3>${fin.map(x=>`<div class="item"><span class="badge ${x.kind==='entrada'?'ok':'bad'}">${x.kind==='entrada'?'entrada':'saída'}</span> <b>${money(x.amount)}</b> <span class="mut">${esc(x.description)} ${x.company_slug?'· /'+esc(x.company_slug):''} · ${new Date(x.created_at).toLocaleDateString('pt-BR')}</span></div>`).join('')||'<p class="mut">Sem lançamentos.</p>'}</div>`}
 if(tab==='suporte'){const sup=j.requests||[];body=`<div class="card"><h3>Suporte (${sup.length})</h3>${sup.map(s=>`<div class="item"><b>${esc(s.name)}</b> <span class="badge ${s.status==='open'?'warn':'ok'}">${statusLabel(s.status)}</span><br><span class="mut">${esc(s.message)} · ${esc(s.protocol||'')}</span><div class="row mt"><a class="btn soft sm" target="_blank" rel="noopener" href="${waLink(s.whatsapp)}">Responder</a>${s.status==='open'?`<button class="btn ghost sm" onclick="resolveSup('${esc(s.id)}')">Resolver</button>`:''}</div></div>`).join('')||'<p class="mut">Sem chamados.</p>'}</div>`}
 $('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i> <span class="badge">Master</span></div><h1>Controle</h1>${body}${masterNav(tab)}`;
 }catch(err){$('#app').innerHTML=`<div class="card"><h2>Não foi possível carregar o Master</h2><p class="mut">${esc(err.message)}</p><button class="btn ghost" onclick="masterTab('${tab}')">Tentar novamente</button><button class="btn ghost mt" onclick="masterOut()">Sair</button></div>`}};
window.approvePix=async slug=>{try{const j=await masterRequest('approve',{slug});toast('Aprovado até '+br(j.paid_until));masterTab('empresas')}catch(e){toast(e.message)}};
window.renewCo=async slug=>{try{const j=await masterRequest('renew',{slug});toast('Renovado até '+br(j.paid_until));masterTab('empresas')}catch(e){toast(e.message)}};
window.setCoStatus=async(slug,status)=>{if(status==='suspended'&&!confirm('Suspender esta empresa? O link para de aceitar agendamentos.'))return;try{await masterRequest('status',{slug,status});toast('Status atualizado');masterTab('empresas')}catch(e){toast(e.message)}};
window.finAdd=async e=>{e.preventDefault();const f=new FormData(e.target);try{await masterRequest('financial-entry',{kind:f.get('kind'),description:f.get('description'),amount:Number(f.get('amount'))});masterTab('financeiro')}catch(err){toast(err.message)}};
window.resolveSup=async id=>{try{await masterRequest('resolve-support',{id});masterTab('suporte')}catch(e){toast(e.message)}};
window.termsPage=()=>{$('#app').innerHTML='<div class="card"><h2>Termos e privacidade</h2><p class="mut">O AgendaGo organiza agendamentos do seu negócio. Você é responsável pelos serviços, preços e horários cadastrados. Conta nova ganha 5 dias de teste grátis com a agenda liberada; ao fim do teste, sem pagamento, o link pausa. A assinatura paga é ativada após conferência manual do Pix pelo dono. Se a lojista ativar sinal, ele é pago via Pix direto para ela; o AgendaGo apenas registra a reserva (30 minutos) e a confirmação manual dela, sem intermediar o dinheiro.</p><p class="mut">Dados coletados: nome do negócio, responsável, WhatsApp, e-mail de acesso, serviços e agendamentos (nome/WhatsApp do cliente), usados só para operar a agenda e suporte. Não vendemos dados. Você pode pedir correção/exclusão pelo suporte no WhatsApp.</p><button class="btn" onclick="go(\'/\')">Voltar</button></div>'};
if(typeof document!=='undefined')init();
if(typeof module!=='undefined')module.exports={crc16,pixPayload,validatePixPayload,slugify,validBookingInput,secureBookingCode,esc,normalizeWhatsapp,waLink,extractSlug,statusLabel,groupBookingsByDay,trialInfo,depositCalc};