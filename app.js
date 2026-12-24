if(typeof window==='undefined')globalThis.window=globalThis;
// AgendaGo — principal + Master, mesmo Supabase
let cfg={},plan={m:1,v:15},sel={service:null,date:null,time:null},calCursor=new Date(),loj=null,comp=null;
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(action,data={}){const r=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...data,token:sessionStorage.lojToken||'',masterToken:sessionStorage.masterToken||''})});const j=await r.json().catch(()=>({}));if(!r.ok||!j.ok)throw new Error(j.error||'Erro de conexão');return j}
const slugify=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'');
const money=v=>'R$ '+Number(v||0).toFixed(2).replace('.',',');
const dstr=d=>{const x=new Date(d);return [x.getFullYear(),String(x.getMonth()+1).padStart(2,'0'),String(x.getDate()).padStart(2,'0')].join('-')},br=d=>d?new Date(d+'T12:00').toLocaleDateString('pt-BR'):'-';
function toast(m){const t=document.createElement('div');t.className='toast';t.textContent=m;document.body.append(t);setTimeout(()=>t.remove(),3500)}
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
const PLANS=[[1,15,'pra testar'],[3,39,'economize R$ 6'],[12,149,'melhor preço']];
async function init(){try{cfg=await(await fetch('/api/config')).json()}catch(e){}
 const q=new URLSearchParams(location.search),path=location.pathname.slice(1);
 if(q.has('master'))return masterGate();
 if(path&&path!=='index.html')return bookingPage(decodeURIComponent(path));
 if(q.get('empresa'))return bookingPage(q.get('empresa'));
 home()}
// ---- Entrada
function home(){$('#app').innerHTML=`
 <div class="hero"><div class="logo">Agenda<b>Go</b><i>.</i></div>
 <h1>Seus clientes marcam horário sozinhos, a qualquer hora.</h1>
 <p class="mut">Sem WhatsApp travado, sem caderno, sem confusão. Link na bio, agenda organizada e bloqueio automático de quem não pagou.</p></div>
 <div class="card"><h2>Como você quer entrar?</h2>
  <button class="btn" onclick="clienteEntry()">Sou cliente</button>
  <button class="btn ghost mt" onclick="lojistaLogin()">Sou lojista</button>
  <button class="btn soft mt" onclick="sales()">Quero contratar — a partir de R$ 15/mês</button></div>
 <div class="card"><h3>Como funciona</h3><p class="mut">1. Escolha o plano e pague no Pix.<br>2. Cadastre sua empresa e serviços.<br>3. Receba seu link (ex.: /supervaidosa) e coloque na bio.<br>4. Cliente agenda sozinho; você só atende.</p>
 <details><summary>Suporte</summary><form onsubmit="support(event)" class="mt"><input name="name" placeholder="Seu nome" required><input name="whatsapp" placeholder="WhatsApp" required><textarea name="message" placeholder="Como posso ajudar?" required></textarea><button class="btn ghost">Enviar suporte</button></form></details></div>`}
window.clienteEntry=()=>{$('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i></div>
 <div class="card"><h2>Sou cliente</h2><p class="mut">Digite o nome do negócio do link que você recebeu (ex.: supervaidosa).</p>
 <form onsubmit="event.preventDefault();go('/'+slugify(this.slug.value))"><label>Negócio<input name="slug" required placeholder="supervaidosa"></label><button class="btn">Ver horários</button></form>
 <button class="btn ghost mt" onclick="home()">Voltar</button></div>`};
window.support=async e=>{e.preventDefault();const f=new FormData(e.target);
 try{const j=await api('support',{name:f.get('name'),whatsapp:f.get('whatsapp'),message:f.get('message')});toast('Suporte enviado! Protocolo '+j.protocol);e.target.reset()}catch(err){toast(err.message)}};
// ---- Vendas: 1) plano 2) criar conta 3) pagamento (QR só aqui)
window.sales=()=>{$('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i></div>
 <div class="hero"><h1>Comece em minutos.</h1><p class="mut">Primeiro você cria sua conta. O pagamento vem depois, sem travar seu cadastro.</p></div>
 <div class="card"><h2>1. Escolha seu plano</h2>
 <div class="plans">${PLANS.map(([m,v,t])=>`<div class="plan ${m===plan.m?'on':''}" onclick="setPlan(${m},${v},this)"><span class="tag">${t}</span><br><b>${money(v)}</b><br><span class="mut">${m} ${m===1?'mês':'meses'}</span></div>`).join('')}</div>
 <button class="btn mt" onclick="register()">Criar minha conta</button>
 <button class="btn ghost mt" onclick="lojistaLogin()">Já tenho conta — entrar</button></div>
 <button class="btn ghost" onclick="home()">Voltar</button>`};
window.register=()=>{$('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i></div>
 <div class="card"><h2>2. Crie sua conta</h2><p class="mut">Plano escolhido: <b>${plan.m} mês(es) — ${money(plan.v)}</b> · <a href="#" onclick="sales();return false">trocar</a></p>
 <form onsubmit="signup(event)">
 <label>Nome da empresa<input name="company" required placeholder="Salão Super Vaidosa"></label>
 <label>Ramo<select name="segment" onchange="fillServices(this.value)">${Object.entries(THEMES).map(([k,t])=>`<option value="${k}">${t.label}</option>`).join('')}</select></label>
 <div class="row"><div><label>Responsável<input name="owner" required></label></div><div><label>WhatsApp<input name="whatsapp" required inputmode="tel" placeholder="61 99999-9999"></label></div></div>
 <label>Serviços (um por linha: nome - preço)<textarea name="services" id="svc" rows="4" required></textarea></label>
 <div class="row"><div><label>Usuário de acesso<input name="username" required autocomplete="username"></label></div>
 <div><label>Senha<input name="password" type="password" required minlength="8" autocomplete="new-password"></label></div></div>
 <label style="font-weight:400"><input type="checkbox" required style="width:auto"> Aceito os termos e o uso dos meus dados para operar a agenda (LGPD).</label>
 <button class="btn mt">Criar conta</button></form></div>
 <button class="btn ghost" onclick="sales()">Voltar</button>`;fillServices('salao')};
window.fillServices=k=>{$('#svc').value=theme(k).services.map(s=>s[0]+' - '+s[2]).join('\n')};
window.setPlan=(m,v,el)=>{plan={m,v};document.querySelectorAll('.plan').forEach(e=>e.classList.remove('on'));if(el)el.classList.add('on')};
function showPix(){const el=$('#pix');if(!el)return;
 if(!cfg.pixKey){el.innerHTML='<p class="mut">Chave Pix ainda não configurada pelo dono. Fale com o suporte.</p>';return}
 const code=pixPayload(cfg.pixKey,cfg.pixName||'Luiz Avelar',plan.v);
 if(!validatePixPayload(code,plan.v)){el.innerHTML='<p class="mut">Pix inválido: confira a chave/nome configurados.</p>';return}
 el.innerHTML=`<div class="ticket"><p>Pague <b>${money(plan.v)}</b> no Pix para <b>${esc(cfg.pixName||'Luiz Avelar')}</b></p>
 <div class="qr" id="qrcode" role="img" aria-label="QR Code Pix"></div>
 <textarea readonly rows="3">${code}</textarea>
 <button class="btn soft" onclick="navigator.clipboard.writeText('${code}');toast('Pix copiado')">Copiar Pix copia-e-cola</button>
 <button class="btn mt" onclick="paidNotice()">Já paguei</button>
 <p class="small">Após pagar, toque em “Já paguei”. A ativação é conferida pelo dono; você pode sair e voltar depois com seu login.</p></div>`;
 try{const qr=qrcode(0,'M');qr.addData(code);qr.make();$('#qrcode').innerHTML=qr.createSvgTag({cellSize:6,margin:8,scalable:true})}catch(e){$('#qrcode').innerHTML='<p class="mut">Use o copia-e-cola abaixo.</p>'}
 el.scrollIntoView({behavior:'smooth'})}
window.paidNotice=async()=>{try{await api('paidNotice',{plan_months:plan.m})}catch(err){return toast(err.message)}
 toast('Recebido! Aguardando confirmação do Pix.');
 if(cfg.supportWhatsapp)window.open('https://wa.me/'+cfg.supportWhatsapp+'?text='+encodeURIComponent('Olá! Paguei o AgendaGo ('+(comp?comp.name:'')+', '+money(plan.v)+'). Segue meu comprovante.'),'_blank');
 lojistaTab('assinatura')};
window.signup=async e=>{e.preventDefault();const f=new FormData(e.target);
 const slug=slugify(f.get('company')),services=f.get('services').split('\n').map(l=>l.trim()).filter(Boolean);
 let j;try{j=await api('signup',{slug,company:f.get('company'),segment:f.get('segment'),owner:f.get('owner'),whatsapp:f.get('whatsapp'),services,username:f.get('username'),password:f.get('password'),plan_months:plan.m})}
 catch(err){return toast(err.message)}
 comp=j.company;loj={username:String(f.get('username')).trim().toLowerCase(),company_slug:slug};
 sessionStorage.lojToken=j.token;setAcc(comp.segment);
 const link=location.origin+'/'+slug,protocol=j.protocol;
 $('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i></div>
 <div class="card" style="text-align:center"><h2>Conta criada ✅</h2>
 <p><b>${esc(comp.name)}</b><br>Plano ${plan.m} mês(es) — ${money(plan.v)}<br>Protocolo ${protocol}<br>
 Seu link: <b>${link}</b></p><p><span class="badge warn">assinatura aguardando pagamento</span></p>
 <button class="btn mt" onclick="lojistaTab('assinatura')">Ir para o pagamento</button>
 <button class="btn soft mt" onclick="lojistaTab('servicos')">Configurar serviços antes</button>
 <button class="btn ghost mt" onclick="home()">Continuar depois</button>
 <p class="small">Você já pode sair: volte quando quiser em “Sou lojista” com seu usuário e senha.</p></div>`};
// ---- Agenda do cliente /slug
let bk={company:null,services:[],bookings:[],blocks:[]};
async function bookingPage(slug){let j;try{j=await api('companyPage',{slug})}catch(err){$('#app').innerHTML=`<div class="card"><h2>Erro</h2><p class="mut">${esc(err.message)}</p></div>`;return}
 bk.company=j.company;
 if(!bk.company){$('#app').innerHTML=`<div class="card"><h2>Negócio não encontrado</h2><p class="mut">Confira o link recebido.</p><button class="btn ghost" onclick="go('/')">Voltar</button></div>`;return}
 setAcc(bk.company.segment);
 const c=bk.company,expired=c.paid_until&&new Date(c.paid_until+'T23:59')<new Date();
 if(c.status!=='active'||expired){$('#app').innerHTML=`<div class="card"><h2>${esc(c.name)}</h2><p><span class="badge ${c.status==='pending'?'warn':'bad'}">${c.status==='pending'?'aguardando ativação':'assinatura vencida'}</span></p>
 <p class="mut">${c.status==='pending'?'Estamos conferindo o pagamento. Volte em instantes.':'Agendamento pausado. Fale com o negócio para renovar.'}</p>
 ${c.whatsapp?`<a class="btn" target="_blank" rel="noopener" rel="noopener" href="https://wa.me/55${String(c.whatsapp).replace(/\D/g,'')}">Falar no WhatsApp</a>`:''}</div>`;return}
 bk.services=j.services;bk.bookings=j.bookings;bk.blocks=j.blocks;
 sel={service:bk.services[0],date:null,time:null};calCursor=new Date();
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
 return `<div class="calhead"><button class="btn ghost sm" onclick="calMove(-1)">‹</button>
 <b>${calCursor.toLocaleDateString('pt-BR',{month:'long',year:'numeric'})}</b>
 <button class="btn ghost sm" onclick="calMove(1)">›</button></div><div class="cal">${cells}</div>`}
window.calMove=n=>{calCursor.setMonth(calCursor.getMonth()+n);renderBooking()};
function renderBooking(){const c=bk.company;
 $('#app').innerHTML=`<div class="hero"><span class="badge">${theme(c.segment).label}</span><h1>${esc(c.name)}</h1>
 <p class="mut">Escolha serviço, dia e horário. Sem cadastro.</p></div>
 <div class="card"><h3>1. Serviço</h3><div class="chips">${bk.services.map((s,i)=>`<button class="chip ${sel.service&&sel.service.name===s.name?'on':''}" onclick="pickService(${i})">${esc(s.name)}${s.price?' · '+money(s.price):''}</button>`).join('')}</div>
 <h3>2. Dia</h3>${calendarHTML('pickDay')}
 <h3>3. Horário</h3><div class="chips">${sel.date?(freeTimes(sel.date).map(t=>`<button class="chip ${sel.time===t?'on':''}" onclick="pickTime('${t}')">${t}</button>`).join('')||'<span class="mut">Sem horários livres neste dia.</span>'):'<span class="mut">Escolha um dia acima.</span>'}</div></div>
 <div class="card"><h3>4. Seus dados</h3><form onsubmit="book(event)">
 <label>Seu nome<input name="name" required></label><label>WhatsApp<input name="whatsapp" required inputmode="tel" placeholder="61 99999-9999"></label>
 <label style="font-weight:400"><input type="checkbox" required style="width:auto"> Autorizo o uso dos meus dados para este agendamento (LGPD).</label>
 <button class="btn mt" ${sel.date&&sel.time?'':'disabled'}>Confirmar ${sel.date?br(sel.date):''} ${sel.time||''}</button></form><div id="done"></div></div>
 <div class="card"><details><summary>Já agendei — consultar / cancelar</summary>
 <form onsubmit="lookup(event)" class="mt"><label>Código do comprovante<input name="code" required></label>
 <label>WhatsApp<input name="whatsapp" required></label><button class="btn ghost">Consultar</button></form><div id="lk"></div></details></div>
 <footer><a class="footerlink" onclick="lojistaLogin()">Sou lojista</a></footer>`}
window.pickService=i=>{sel.service=bk.services[i];if(sel.date&&(!sel.time||!freeTimes(sel.date).includes(sel.time)))sel.time=null;renderBooking()};
window.pickDay=ds=>{sel.date=ds;sel.time=null;renderBooking()};
window.pickTime=t=>{sel.time=t;renderBooking()};
window.book=async e=>{e.preventDefault();const f=new FormData(e.target);let j;
 try{j=await api('book',{slug:bk.company.slug,service:sel.service.name,date:sel.date,time:sel.time,name:f.get('name'),whatsapp:f.get('whatsapp')})}
 catch(err){toast(err.message);return bookingPage(bk.company.slug)}
 const code=j.code,txt=`Agendamento confirmado — ${bk.company.name}\n${sel.service.name} · ${br(sel.date)} às ${sel.time}\nCódigo: ${code}`;
 $('#done').innerHTML=`<div class="ticket mt"><h3>✅ Agendado!</h3><p>${esc(sel.service.name)}<br><b>${br(sel.date)} às ${sel.time}</b><br>Código <b>${code}</b></p>
 <button class="btn soft" onclick="navigator.clipboard.writeText(${JSON.stringify(txt)});toast('Copiado')">Copiar comprovante</button>
 ${bk.company.whatsapp?`<a class="btn mt" target="_blank" rel="noopener" rel="noopener" href="https://wa.me/55${String(bk.company.whatsapp).replace(/\D/g,'')}?text=${encodeURIComponent(txt)}">Avisar no WhatsApp</a>`:''}</div>`;
 bk.bookings.push({booking_date:sel.date,booking_time:sel.time,status:'confirmed',service_name:sel.service.name})};
window.lookup=async e=>{e.preventDefault();const f=new FormData(e.target);window._lk={code:f.get('code'),whatsapp:f.get('whatsapp')};let b;
 try{b=(await api('lookup',{slug:bk.company.slug,...window._lk})).booking}catch(err){$('#lk').innerHTML='<p class="mut">'+esc(err.message)+'</p>';return}
 $('#lk').innerHTML=`<div class="item"><b>${esc(b.service_name)}</b> — ${br(b.booking_date)} às ${esc(b.booking_time)}<br><span class="badge ${b.status==='cancelled'?'bad':'ok'}">${esc(b.status)}</span>
 ${b.status!=='cancelled'?`<button class="btn danger sm mt" onclick="cancelBooking()">Cancelar agendamento</button>`:''}</div>`};
window.cancelBooking=async()=>{try{await api('cancelBooking',{slug:bk.company.slug,...window._lk})}catch(err){return toast(err.message)}toast('Cancelado');bookingPage(bk.company.slug)};
// ---- Lojista
window.lojistaLogin=()=>{$('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i></div>
 <div class="card"><h2>Sou lojista</h2><form onsubmit="doLogin(event)">
 <label>Usuário<input name="username" required autocomplete="username"></label>
 <label>Senha<input name="password" type="password" required autocomplete="current-password"></label>
 <button class="btn">Entrar</button></form>
 <button class="btn ghost mt" onclick="home()">Voltar</button>
 <p class="small mt">Ainda não tem conta? <a href="#" onclick="sales();return false">Contratar a partir de R$ 15/mês</a></p></div>`};
window.doLogin=async e=>{e.preventDefault();const f=new FormData(e.target);let j;
 try{j=await api('login',{username:f.get('username'),password:f.get('password')})}catch(err){return toast(err.message)}
 comp=j.company;loj={username:String(f.get('username')).trim().toLowerCase(),company_slug:comp.slug};
 sessionStorage.lojToken=j.token;setAcc(comp.segment);
 const active=comp.status==='active'&&!(comp.paid_until&&new Date(comp.paid_until+'T23:59')<new Date());
 lojistaTab(active?'agenda':'assinatura')};
window.lojOut=()=>{loj=null;comp=null;sessionStorage.removeItem('lojToken');home()};
function lojNav(tab){return `<nav class="nav">${[['assinatura','Assinatura'],['agenda','Agenda'],['servicos','Serviços'],['bloqueios','Bloqueios'],['ajustes','Ajustes']].map(([k,l])=>`<button class="${tab===k?'on':''}" onclick="lojistaTab('${k}')">${l}</button>`).join('')}<button onclick="lojOut()">Sair</button></nav>`}
window.lojistaTab=async tab=>{if(!loj)return lojistaLogin();
 try{comp=(await api('lojistaState')).company}catch(err){return lojistaLogin()}
 let body='';
 if(tab==='assinatura'){plan={m:comp.plan_months||1,v:+comp.plan_value||15};
  const active=comp.status==='active'&&!(comp.paid_until&&new Date(comp.paid_until+'T23:59')<new Date());
  body=`<div class="card"><h3>Status da assinatura</h3>
  <p><span class="badge ${active?'ok':'warn'}">${active?'ativa até '+br(comp.paid_until):comp.status==='pending'?'aguardando pagamento/confirmação':'vencida ou suspensa'}</span></p>
  <p class="mut">Seu link: <b>${location.origin}/${comp.slug}</b>${active?'':'<br>O link abre para clientes após a ativação. Enquanto isso, configure serviços e bloqueios à vontade.'}</p></div>
  <div class="card"><h3>Plano</h3><div class="plans">${PLANS.map(([m,v,t])=>`<div class="plan ${m===plan.m?'on':''}" onclick="setPlan(${m},${v},this);document.getElementById('pix').innerHTML=''"><span class="tag">${t}</span><br><b>${money(v)}</b><br><span class="mut">${m} ${m===1?'mês':'meses'}</span></div>`).join('')}</div>
  <h3>Forma de pagamento</h3><button class="btn" onclick="showPix()">Pagar com Pix</button>
  <div id="pix" class="mt"></div>
  <button class="btn ghost mt" onclick="home()">Continuar depois</button></div>`}
 if(tab==='agenda'){const list=(await api('agenda')).bookings||[];
  const today=list.filter(b=>b.booking_date===dstr(new Date())&&b.status!=='cancelled');
  body=`<div class="kpis"><div class="kpi"><b>${today.length}</b><span class="mut">hoje</span></div>
  <div class="kpi"><b>${list.filter(b=>b.status!=='cancelled').length}</b><span class="mut">próximos</span></div>
  <div class="kpi"><b>${br(comp.paid_until)}</b><span class="mut">vencimento</span></div></div>
  <div class="card"><h3>Próximos agendamentos</h3>${list.map(b=>`<div class="item"><b>${br(b.booking_date)} ${b.booking_time}</b> — ${esc(b.service_name)}<br>
  <span class="mut">${esc(b.client_name)} · ${esc(b.client_whatsapp)} · código ${esc(b.code||'')}</span>
  <span class="badge ${b.status==='cancelled'?'bad':'ok'}">${b.status}</span>
  ${b.status!=='cancelled'?`<div class="row mt"><a class="btn soft sm" target="_blank" rel="noopener" href="https://wa.me/55${String(b.client_whatsapp).replace(/\D/g,'')}">WhatsApp</a>
  <button class="btn danger sm" onclick="lojCancel('${b.id}')">Cancelar</button></div>`:''}</div>`).join('')||'<p class="mut">Nenhum agendamento ainda. Compartilhe seu link!</p>'}</div>
  <div class="card"><h3>Lançar manual (balcão/telefone)</h3><form onsubmit="manualBook(event)">
  <label>Cliente<input name="name" required></label><label>WhatsApp<input name="whatsapp" required></label>
  <label>Serviço<input name="service" required></label><div class="row"><div><label>Data<input type="date" name="date" required></label></div>
  <div><label>Hora<input type="time" name="time" required></label></div></div><button class="btn">Lançar</button></form></div>`}
 if(tab==='servicos'){const list=(await api('services')).services||[];
  body=`<div class="card"><h3>Serviços</h3>${list.map(s=>`<div class="item"><b>${esc(s.name)}</b> <span class="mut">${s.duration_min}min · ${money(s.price)}</span>
  <button class="btn danger sm" onclick="delService('${s.id}')">Excluir</button></div>`).join('')||'<p class="mut">Nenhum serviço. Adicione abaixo.</p>'}
  <form onsubmit="addService(event)" class="mt"><label>Nome<input name="name" required></label>
  <div class="row"><div><label>Duração (min)<input name="dur" type="number" value="60"></label></div>
  <div><label>Preço (R$)<input name="price" type="number" step="0.01"></label></div></div>
  <button class="btn">Adicionar serviço</button></form></div>`}
 if(tab==='bloqueios'){const list=(await api('blocks')).blocks||[];
  body=`<div class="card"><h3>Bloqueios (folga, feriado, almoço)</h3>
  ${list.map(b=>`<div class="item"><b>${br(b.block_date)}</b> ${b.start_time?b.start_time+'–'+(b.end_time||''):''} ${b.weekly?'(toda semana)':''} <span class="mut">${esc(b.reason||'')}</span>
  <button class="btn danger sm" onclick="delBlock('${b.id}')">Remover</button></div>`).join('')||'<p class="mut">Nenhum bloqueio.</p>'}
  <form onsubmit="addBlock(event)" class="mt"><label>Data<input type="date" name="date" required></label>
  <div class="row"><div><label>Das (opcional)<input type="time" name="start"></label></div>
  <div><label>Até<input type="time" name="end"></label></div></div>
  <label>Motivo<input name="reason" placeholder="Folga"></label>
  <label style="font-weight:400"><input type="checkbox" name="weekly" style="width:auto"> Repetir toda semana</label>
  <button class="btn mt">Bloquear</button></form></div>`}
 if(tab==='ajustes'){body=`<div class="card"><h3>Ajustes</h3>
  <p class="mut">Seu link da bio:<br><b>${location.origin}/${comp.slug}</b></p>
  <button class="btn soft" onclick="navigator.clipboard.writeText('${location.origin}/${comp.slug}');toast('Link copiado')">Copiar link</button>
  <form onsubmit="saveSettings(event)" class="mt"><label>Nome do negócio<input name="name" value="${esc(comp.name)}" required></label>
  <label>WhatsApp<input name="whatsapp" value="${esc(comp.whatsapp||'')}"></label>
  <label>Tema / ramo<select name="segment">${Object.entries(THEMES).map(([k,t])=>`<option value="${k}" ${comp.segment===k?'selected':''}>${t.label}</option>`).join('')}</select></label>
  <button class="btn">Salvar</button></form>
  <details><summary>Trocar senha</summary><form onsubmit="changePass(event)" class="mt">
  <label>Nova senha<input name="password" type="password" minlength="8" required></label><button class="btn ghost">Trocar</button></form></details>
  <p class="small">Agenda de 1 profissional por empresa. Lembrete automático no WhatsApp: fase 2 — por enquanto use o botão WhatsApp em cada agendamento.</p></div>`}
 $('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i></div><h1>${esc(comp.name)}</h1>
 <p class="mut">${theme(comp.segment).label} · plano até ${br(comp.paid_until)}</p>${body}${lojNav(tab)}`};
window.lojCancel=async id=>{try{await api('lojCancel',{id})}catch(err){return toast(err.message)}lojistaTab('agenda')};
window.manualBook=async e=>{e.preventDefault();const f=new FormData(e.target);
 try{await api('manualBook',{name:f.get('name'),whatsapp:f.get('whatsapp'),service:f.get('service'),date:f.get('date'),time:f.get('time')});toast('Lançado');lojistaTab('agenda')}catch(err){toast(err.message)}};
window.addService=async e=>{e.preventDefault();const f=new FormData(e.target);
 try{await api('addService',{name:f.get('name'),dur:f.get('dur'),price:f.get('price')});lojistaTab('servicos')}catch(err){toast(err.message)}};
window.delService=async id=>{try{await api('delService',{id})}catch(err){return toast(err.message)}lojistaTab('servicos')};
window.addBlock=async e=>{e.preventDefault();const f=new FormData(e.target);
 try{await api('addBlock',{date:f.get('date'),start:f.get('start'),end:f.get('end'),reason:f.get('reason'),weekly:!!f.get('weekly')});lojistaTab('bloqueios')}catch(err){toast(err.message)}};
window.delBlock=async id=>{try{await api('delBlock',{id})}catch(err){return toast(err.message)}lojistaTab('bloqueios')};
window.saveSettings=async e=>{e.preventDefault();const f=new FormData(e.target);
 try{await api('saveSettings',{name:f.get('name'),whatsapp:f.get('whatsapp'),segment:f.get('segment')});setAcc(f.get('segment'));toast('Salvo');lojistaTab('ajustes')}catch(err){toast(err.message)}};
window.changePass=async e=>{e.preventDefault();const f=new FormData(e.target);
 try{await api('changePass',{password:f.get('password')});toast('Senha trocada')}catch(err){toast(err.message)}};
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
window.masterTab=async tab=>{if(!sessionStorage.masterToken)return masterGate();let body='';try{
 if(tab==='empresas'){const _j=await api('masterEmpresas'),companies=_j.companies||[],signups=_j.signups||[];
  body=`<div class="card"><h3>Empresas (${companies.length})</h3>${companies.map(c=>{const s=signups.find(x=>x.slug===c.slug);
   return `<div class="item"><b>${esc(c.name)}</b> <span class="mut">/${c.slug} · ${theme(c.segment).label}</span><br>
   <span class="badge ${c.status==='active'?'ok':c.status==='pending'?'warn':'bad'}">${c.status}</span>
   <span class="mut">plano ${c.plan_months}m ${money(c.plan_value)} · até ${br(c.paid_until)}${s?' · protocolo '+esc(s.protocol):''}</span>
   <div class="row mt">${c.status!=='active'?`<button class="btn sm" onclick="approvePix('${c.slug}')">Aprovar Pix</button>`:''}
   ${c.status==='active'?`<button class="btn soft sm" onclick="renewCo('${c.slug}')">Renovar</button>
   <button class="btn danger sm" onclick="setCoStatus('${c.slug}','suspended')">Suspender</button>`:''}
   ${c.status==='suspended'?`<button class="btn soft sm" onclick="setCoStatus('${c.slug}','active')">Reativar</button>`:''}
   ${c.whatsapp?`<a class="btn ghost sm" target="_blank" rel="noopener" href="https://wa.me/55${String(c.whatsapp).replace(/\D/g,'')}">WhatsApp</a>`:''}</div></div>`}).join('')||'<p class="mut">Nenhuma empresa ainda.</p>'}</div>`}
 if(tab==='financeiro'){const fin=(await api('masterFinanceiro')).entries||[];
  const ent=fin.filter(x=>x.kind==='entrada').reduce((a,x)=>a+ +x.amount,0),sai=fin.filter(x=>x.kind==='saida').reduce((a,x)=>a+ +x.amount,0);
  body=`<div class="kpis"><div class="kpi"><b>${money(ent-sai)}</b><span class="mut">saldo</span></div>
  <div class="kpi"><b>${money(ent)}</b><span class="mut">entradas</span></div>
  <div class="kpi"><b>${money(sai)}</b><span class="mut">saídas</span></div></div>
  <div class="card"><h3>Lançar</h3><form onsubmit="finAdd(event)"><div class="row">
  <div><label>Tipo<select name="kind"><option value="entrada">Entrada</option><option value="saida">Saída</option></select></label></div>
  <div><label>Valor<input name="amount" type="number" step="0.01" required></label></div></div>
  <label>Descrição<input name="description" required></label><button class="btn">Lançar</button></form></div>
  <div class="card"><h3>Histórico</h3>${fin.map(x=>`<div class="item"><span class="badge ${x.kind==='entrada'?'ok':'bad'}">${x.kind}</span>
  <b>${money(x.amount)}</b> <span class="mut">${esc(x.description)} ${x.company_slug?'· /'+esc(x.company_slug):''} · ${new Date(x.created_at).toLocaleDateString('pt-BR')}</span></div>`).join('')||'<p class="mut">Sem lançamentos.</p>'}</div>`}
 if(tab==='suporte'){const sup=(await api('masterSuporte')).support||[];
  body=`<div class="card"><h3>Suporte (${sup.length})</h3>${sup.map(s=>`<div class="item"><b>${esc(s.name)}</b>
  <span class="badge ${s.status==='open'?'warn':'ok'}">${s.status}</span><br><span class="mut">${esc(s.message)} · ${esc(s.protocol||'')}</span>
  <div class="row mt"><a class="btn soft sm" target="_blank" rel="noopener" href="https://wa.me/55${String(s.whatsapp).replace(/\D/g,'')}">Responder</a>
  ${s.status==='open'?`<button class="btn ghost sm" onclick="resolveSup('${s.id}')">Resolver</button>`:''}</div></div>`).join('')||'<p class="mut">Sem chamados.</p>'}</div>`}
 }catch(err){body='<div class="card"><p class="mut">'+esc(err.message)+'</p></div>'} $('#app').innerHTML=`<div class="logo">Agenda<b>Go</b><i>.</i> <span class="badge">Master</span></div><h1>Controle</h1>${body}${masterNav(tab)}`};
window.approvePix=async slug=>{try{const j=await api('approvePix',{slug});toast('Aprovado até '+br(j.paid_until));masterTab('empresas')}catch(err){toast(err.message)}};
window.renewCo=async slug=>{try{const j=await api('renewCo',{slug});toast('Renovado até '+br(j.paid_until));masterTab('empresas')}catch(err){toast(err.message)}};
window.setCoStatus=async(slug,status)=>{try{await api('setCoStatus',{slug,status})}catch(err){return toast(err.message)}masterTab('empresas')};
window.finAdd=async e=>{e.preventDefault();const f=new FormData(e.target);
 try{await api('finAdd',{kind:f.get('kind'),description:f.get('description'),amount:f.get('amount')});masterTab('financeiro')}catch(err){toast(err.message)}};
window.resolveSup=async id=>{try{await api('resolveSup',{id})}catch(err){return toast(err.message)}masterTab('suporte')};
if(typeof document!=='undefined')init();
if(typeof module!=='undefined')module.exports={crc16,pixPayload,validatePixPayload,slugify,esc};