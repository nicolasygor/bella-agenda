const {spawn}=require('child_process');const fs=require('fs');const os=require('os');const path=require('path');const http=require('http');
const db=path.join(os.tmpdir(),'bella-test-'+Date.now()+'.db');const PORT=3479;const base=`http://127.0.0.1:${PORT}`;
let pass=0,fail=0;const ok=(c,m)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',m);};
function comAceite(p,opt={}){
 if(opt.body&&/\/(api\/auth\/signup|api\/cliente\/cadastro|book|waitlist)$/.test(p)){
  try{const b=JSON.parse(opt.body);
   if(b.aceite_termos===undefined)b.aceite_termos=true;
   opt={...opt,body:JSON.stringify(b)};}catch{}}
 return opt;}
async function req(p,opt={}){opt=comAceite(p,opt);const r=await fetch(base+p,{...opt,headers:{'Content-Type':'application/json',...(opt.headers||{})}});return{status:r.status,body:await r.json().catch(()=>({}))};}
(async()=>{
 // conta admin pré-existente (como em produção): cadastro por senha do
 // e-mail admin é travado, então ela é semeada direto no banco de teste
 const {DatabaseSync:SeedDb}=require('node:sqlite');
 const seedDb=new SeedDb(db);
 seedDb.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,pass TEXT NOT NULL,role TEXT DEFAULT 'owner',created TEXT DEFAULT (datetime('now')));`);
 seedDb.prepare('INSERT INTO users(email,pass,role) VALUES(?,?,?)')
  .run('dona@teste.com',require('bcryptjs').hashSync('senha12345',10),'owner');
 seedDb.close();
 let serverLog='';
 const srv=spawn('node',['server.js'],{cwd:__dirname,env:{...process.env,PORT,DB_PATH:db,SESSION_SECRET:'test-secret',ADMIN_EMAIL:'dona@teste.com',GOOGLE_CLIENT_ID:'',GOOGLE_CLIENT_SECRET:''},stdio:['ignore','pipe','pipe']});
 srv.stdout.on('data',d=>serverLog+=d);srv.stderr.on('data',d=>serverLog+=d);
 try{
  for(let i=0;i<50;i++){try{const r=await fetch(base+'/api/health');if(r.ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
  let r=await req('/api/public/s/studio-bella');ok(r.status===200&&r.body.services.length>=5,'demo salon with services');
  r=await req('/api/public/s/sa-natural-beauty');
  const saraNames=(r.body.services||[]).map(s=>s.name);
  ok(r.status===200&&/demonstra/i.test(r.body.name)&&/exemplo/i.test(r.body.description),'sara demo clearly marked, example prices');
  ok(['Maquiagem para noiva','Maquiagem para evento','Brow','Nano Fios','Design de sobrancelhas'].every(n=>saraNames.includes(n)),'sara demo has her 5 services');
  ok(r.body.professionals.length===1&&r.body.professionals[0].name==='Sara Oliveira','sara demo professional');
  ok(r.body.services.every(s=>/exemplo/i.test(s.description)&&s.photo_url.startsWith('https://images.unsplash.com/')),'sara prices example, theme photos not instagram');
  const css=await (await fetch(base+'/style.css')).text();
  ok(css.includes('prefers-reduced-motion')&&css.includes('@keyframes screenIn')&&css.includes('@keyframes checkDraw'),'smooth transitions + reduced motion in css');
  // troca de tela da cliente: deslize só lateral, macio, sem elástico/
  // overshoot (sem diagonal, sem escala, sem passar do ponto)
  ok(css.includes('.screen{animation:screenSlideIn .45s var(--ease-tela) both}')
   &&css.includes('--ease-tela:cubic-bezier(.32,.72,0,1)')
   &&css.includes('transform:translateX(32px)')&&css.includes('transform:translateX(-32px)')
   &&css.includes('.screen.back{animation-name:screenSlideInBack}')&&css.includes('.screen.parada{animation:none}')
   &&!css.includes('.screen{animation:screenIn')&&!css.includes('@keyframes screenInBack'),
   'client screen slide lateral smooth no overshoot both directions + no replay on same position');
  const salaoDiag=await (await fetch(base+'/salao.html?r=sa-natural-beauty')).text();
  ok(salaoDiag.includes('function classeTela(pos)')&&salaoDiag.includes('classeTela(1.5)')
   &&salaoDiag.includes('classeTela(3)')&&salaoDiag.includes("classeTela(tab==='servicos'?1:0)"),
   'client screens pick slide direction by tab/flow position');
  const salao=await (await fetch(base+'/salao.html?r=sa-natural-beauty')).text();
  ok(salao.includes('renderLists')&&salao.includes('loadSlots')&&!salao.includes("selTime='${t}';renderBook()"),'booking updates in place, no full re-render');
  ok(salao.includes('salon-head')&&salao.includes('logo light')&&salao.includes('h1 class="light"'),'salon header photo with light logo/greeting');
  ok(salao.includes('bottomNav')&&salao.includes('Agendamentos')&&salao.includes('Perfil')&&salao.includes('ba_client_profile')&&salao.includes('ba_my_appointments'),'bottom nav inicio/servicos/agendamentos/perfil + profile saved on device');
  ok(salao.includes('Receber aviso no WhatsApp')&&salao.includes('recordNotice'),'confirmation whatsapp notice button');
  const dash=await (await fetch(base+'/dashboard.html')).text();
  ok(dash.includes('Lembretes de hoje/amanhã')&&dash.includes('Enviar confirmação')&&dash.includes('Enviar lembrete')&&dash.includes('notice-sent'),'panel reminders today/tomorrow with whatsapp buttons');
  ok(['Início','Agenda','Clientes','Serviços','Perfil','Fluxo de caixa','Tabela completa','Marcar como pago','Relatórios','Folgas','Visual do salão','Agendar manualmente'].every(t=>dash.includes(t)),'panel tabs: inicio/agenda/clientes/servicos/perfil + fluxo/tabela/pagamento');
  ok(css.includes('.stats')&&css.includes('table.appts')&&css.includes('.flow'),'panel css stats/table/cashflow');
  // avisos bonitos: nenhuma caixinha branca do navegador em nenhuma página
  const avisos=await (await fetch(base+'/avisos.js')).text();
  const paginas={};
  for(const nome of ['index.html','auth.html','salao.html','dashboard.html','meu-agendamento.html'])
    paginas[nome]=await (await fetch(base+'/'+nome)).text();
  const nativo=/\b(alert|confirm|prompt)\s*\(/;
  ok(Object.values(paginas).every(h=>h.includes('avisos.js')&&!nativo.test(h))&&!nativo.test(avisos),'no native alert/confirm/prompt in any page, avisos.js everywhere');
  ok(avisos.includes('toastAviso')&&avisos.includes('confirmarAviso')&&avisos.includes('Cancelar')&&avisos.includes('Escape'),'toast + own confirm modal with cancel/esc');
  ok(css.includes('.toast-aviso')&&css.includes('.confirm-modal')&&css.includes('.confirm-flor'),'toast/confirm css cream-wine rounded');
  ok(dash.includes("toastAviso('Visual salvo ✓')")&&dash.includes('pedirConfirmacao')&&paginas['meu-agendamento.html'].includes('confirmarAviso'),'visual salvo toast + delete/cancel confirm modal');
  ok(css.includes('.nav button.on')&&css.includes('safe-area-inset-bottom'),'bottom nav active tab wine + safe area');
  // vidro tipo Apple na barra (cliente e painel usam a mesma .nav):
  // translúcido com desfoque, brilho na borda e fallback sem desfoque
  ok(css.includes('backdrop-filter:blur(12px) saturate(1.35)')
   &&css.includes('-webkit-backdrop-filter:blur(12px)')
   &&css.includes('inset 0 1px 0 rgba(255,255,255,.95)')
   &&css.includes('.nav::before')&&css.includes('@supports not ((backdrop-filter:blur(1px))')
   &&css.includes('prefers-reduced-transparency')
   &&salao.includes('class="nav"')&&dash.includes('class="nav"'),
   'liquid glass bottom nav on client + panel, blur fallback opaque');
  // forma elástica: telinha sobe com impulso e assenta, fecha com molinha no fim
  ok(css.includes('--ease-elastico')&&css.includes('@keyframes sheetIn')&&css.includes('@keyframes sheetOut')
   &&css.includes('.modal-back.saindo')&&css.includes('pointer-events:none')
   &&css.includes('@keyframes tabOn')&&css.includes('@keyframes toastOut')&&css.includes('.help-panel.saindo'),
   'elastic sheet/tab/toast/help motion in css, closing sheet takes no taps');
  ok(salao.includes("b.classList.add('saindo')")&&salao.includes('closeWelcome(true)')
   &&dash.includes("panel.classList.add('saindo')")&&dash.includes("b.classList.add('saindo')")
   &&avisos.includes("el.classList.add('saindo')")&&avisos.includes('prefers-reduced-motion'),
   'welcome/help/transfer/toast close elastically, reduced motion closes at once');
  // principios de movimento: numeros rolando, esqueleto, elemento
  // compartilhado, encaixe, esmagar/esticar, destaque do que mudou
  const movimento=await (await fetch(base+'/movimento.js')).text();
  ok(movimento.includes('animarNumeros')&&movimento.includes('elementoCompartilhado')
   &&movimento.includes('destacar')&&movimento.includes('prefers-reduced-motion')
   &&movimento.includes('cancelAnimationFrame'),
   'movimento.js: rolling numbers, shared element, highlight, interruptible, reduced motion');
  ok(css.includes('scroll-snap-type:x proximity')&&css.includes('@keyframes skelBrilho')
   &&css.includes('.skel-head')&&css.includes('.mudou')&&css.includes('@keyframes mudouPulso')
   &&css.includes('scale(.975,.94)')&&css.includes('touch-action:manipulation')
   &&css.includes('[data-roll]')&&css.includes('.voando'),
   'css: scroll snap, skeleton, squash-stretch, fast tap, changed-item pulse');
  ok(salao.includes('movimento.js')&&salao.includes('skel-head')&&salao.includes('skel-time')
   &&salao.includes('elementoCompartilhado(origem')&&salao.includes('book(')&&salao.includes('this,event')&&salao.includes('slotsSeq'),
   'client page: skeleton home/slots, card grows into booking, stale slots interrupted');
  ok(dash.includes('movimento.js')&&dash.includes('skel-stat')&&dash.includes('rollMoney')
   &&dash.includes("rollMoney('recebido-hoje'")&&dash.includes("rollMoney('rel-recebido'")
   &&dash.includes("rollMoney('comanda-recebido'")&&dash.includes('animarNumeros')
   &&dash.includes('destaquePendente')&&dash.includes('data-destaque'),
   'panel: skeleton, cash/report/comanda numbers roll, changed item highlights');
  ok(paginas['auth.html'].includes('movimento.js')&&paginas['meu-agendamento.html'].includes('skel-panel')
   &&paginas['meu-agendamento.html'].includes("classList.toggle('on',on)"),
   'entry + my-appointment: motion helpers, skeleton, stars fill in sequence');
  ok(css.includes('.salon-head-shade')&&css.includes('linear-gradient(180deg,rgba(43,10,16'),'wine/brown gradient over header photo');
  ok(css.includes('--r-xl:38px')&&css.includes('border-radius:var(--r-lg)')&&css.includes('border-radius:32px')&&!css.includes('border-radius:14px')&&!css.includes('border-radius:18px'),'rounded corners everywhere, floating bottom nav');
  // A1: cadastro por senha do e-mail admin é travado (genérico), mesmo
  // com a conta já existindo; a conta admin pré-existente entra normal
  r=await req('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'dona@teste.com',password:'outrasenha123'})});
  ok(r.status===400&&!r.body.token&&/Não foi possível/.test(r.body.error),'admin email password signup blocked, generic error');
  r=await req('/api/auth/login',{method:'POST',body:JSON.stringify({email:'dona@teste.com',password:'senha12345'})});
  ok(r.status===200&&r.body.role==='admin','pre-existing ADMIN_EMAIL account logs in as admin');const tok=r.body.token;const H={Authorization:'Bearer '+tok};
  r=await req('/api/salons',{method:'POST',headers:H,body:JSON.stringify({name:'Studio Teste',slug:'studio-teste'})});ok(r.status===200,'create salon');const sid=r.body.id;
  r=await req(`/api/salons/${sid}/services`,{method:'POST',headers:H,body:JSON.stringify({name:'Manicure',price:45,duration:60,category:'Unhas'})});ok(r.status===200,'create service');const svc=r.body.id;
  r=await req(`/api/salons/${sid}/professionals`,{method:'POST',headers:H,body:JSON.stringify({name:'Ana',specialty:'Unhas'})});const prof=r.body.id;ok(r.status===200,'create professional');
  // next Monday
  const d=new Date();do{d.setDate(d.getDate()+1);}while(d.getDay()!==1);const date=d.toISOString().slice(0,10);
  r=await req(`/api/public/s/studio-teste/availability?service_id=${svc}&date=${date}`);ok(r.body.slots.includes('09:00'),'09:00 free');
  r=await req('/api/public/s/studio-teste/book',{method:'POST',body:JSON.stringify({service_id:svc,professional_id:prof,date,time:'09:00',client_name:'Maria',client_phone:'41999998888'})});
  ok(r.status===200&&r.body.token,'book 09:00 with cancel token');const appt=r.body;
  r=await req('/api/public/s/studio-teste/book',{method:'POST',body:JSON.stringify({service_id:svc,professional_id:prof,date,time:'09:30',client_name:'Outra',client_phone:'41999997777'})});
  ok(r.status===409,'overlap during 60min service refused');
  r=await req('/api/public/s/studio-teste/book',{method:'POST',body:JSON.stringify({service_id:svc,professional_id:prof,date,time:'10:00',client_name:'Outra',client_phone:'41999997777'})});
  ok(r.status===200,'10:00 after duration ok');
  r=await req(`/api/salons/${sid}/appointments`,{headers:H});ok(r.body.length===2,'panel sees appointments');
  r=await req('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'outra@teste.com',password:'senha12345'})});
  const tok2=r.body.token;ok(r.body.role==='owner','non-ADMIN_EMAIL user is owner, never admin');
  r=await req(`/api/salons/${sid}/appointments`,{headers:{Authorization:'Bearer '+tok2}});ok(r.status===403,'other owner cannot see appointments');
  r=await req(`/api/public/appointment/${appt.id}?t=${appt.token}`);ok(r.status===200&&!r.body.client_phone,'client link hides phone');
  r=await req(`/api/public/appointment/${appt.id}/reschedule`,{method:'POST',body:JSON.stringify({token:appt.token,date,time:'11:00'})});ok(r.status===200,'client reschedules');
  r=await req(`/api/public/appointment/${appt.id}/cancel`,{method:'POST',body:JSON.stringify({token:appt.token})});ok(r.status===200,'client cancels');
  r=await req(`/api/public/s/studio-teste/availability?service_id=${svc}&date=${date}`);ok(r.body.slots.includes('11:00'),'cancelled slot free again');
  // avisos WhatsApp: registro de envio, sem fingir automático
  r=await req('/api/public/s/studio-teste/book',{method:'POST',body:JSON.stringify({service_id:svc,professional_id:prof,date,time:'13:00',client_name:'Aviso',client_phone:'41999996666'})});
  const appt2=r.body;ok(r.status===200&&'salon_phone' in r.body,'book returns salon phone for whatsapp');
  r=await req(`/api/public/appointment/${appt2.id}/notice`,{method:'POST',body:JSON.stringify({token:appt2.token,kind:'confirmation'})});
  ok(r.status===200,'client records confirmation notice');
  r=await req(`/api/public/appointment/${appt2.id}/notice`,{method:'POST',body:JSON.stringify({token:'errado',kind:'confirmation'})});
  ok(r.status===403,'notice with wrong token refused');
  r=await req(`/api/salons/${sid}/appointments/${appt2.id}/notice-sent`,{method:'POST',headers:H,body:JSON.stringify({kind:'reminder'})});
  ok(r.status===200,'owner records reminder sent');
  r=await req(`/api/salons/${sid}/appointments/${appt2.id}/notice-sent`,{method:'POST',headers:{Authorization:'Bearer '+tok2},body:JSON.stringify({kind:'reminder'})});
  ok(r.status===403,'other owner cannot record reminder');
  r=await req(`/api/salons/${sid}/appointments`,{headers:H});
  const rec=r.body.find(a=>a.id===appt2.id);
  ok(rec&&rec.confirmation_sent_at&&rec.reminder_sent_at,'confirmation+reminder timestamps stored');
  r=await req(`/api/public/appointment/${appt2.id}/reschedule`,{method:'POST',body:JSON.stringify({token:appt2.token,date,time:'14:00'})});
  ok(r.status===200,'reschedule for notice reset');
  r=await req(`/api/salons/${sid}/appointments`,{headers:H});
  const rec2=r.body.find(a=>a.id===appt2.id);
  ok(rec2&&!rec2.confirmation_sent_at&&!rec2.reminder_sent_at,'reschedule clears notice timestamps');
  // painel completo: resumo, clientes, relatórios, fluxo de caixa
  r=await req(`/api/salons/${sid}/panel?today=${date}`,{headers:H});
  ok(r.status===200&&r.body.summary&&r.body.clients&&r.body.reports&&r.body.cashflow,'panel endpoint summary/clients/reports/cashflow');
  ok(r.body.clients.some(c=>c.phone==='41999996666'),'clients aggregated by whatsapp');
  ok(r.body.cashflow.days.length===14,'cashflow last 14 days');
  r=await req(`/api/salons/${sid}/panel?today=${date}`,{headers:{Authorization:'Bearer '+tok2}});
  ok(r.status===403,'other owner cannot see panel');
  // pagamento registrado pela dona
  r=await req(`/api/salons/${sid}/appointments/${appt2.id}/payment`,{method:'POST',headers:H,body:JSON.stringify({status:'pago',method:'pix'})});
  ok(r.status===200&&r.body.paid_cents===4500,'mark paid pix with service price');
  r=await req(`/api/salons/${sid}/appointments/${appt2.id}/payment`,{method:'POST',headers:H,body:JSON.stringify({status:'pago'})});
  ok(r.status===400,'paid without method refused');
  r=await req(`/api/salons/${sid}/appointments/${appt2.id}/payment`,{method:'POST',headers:{Authorization:'Bearer '+tok2},body:JSON.stringify({status:'pago',method:'pix'})});
  ok(r.status===403,'other owner cannot record payment');
  r=await req(`/api/salons/${sid}/panel?today=${date}`,{headers:H});
  ok(r.body.cashflow.by_method.pix>=4500&&r.body.reports.month.paid_cents>=4500,'payment falls into cashflow and report');
  // agendamento manual + remarcar pela dona
  r=await req(`/api/salons/${sid}/appointments`,{method:'POST',headers:H,body:JSON.stringify({service_id:svc,professional_id:prof,date,time:'16:00',client_name:'Manual',client_phone:'41999995555'})});
  ok(r.status===200,'owner manual booking');const manualId=r.body.id;
  r=await req(`/api/salons/${sid}/appointments`,{method:'POST',headers:H,body:JSON.stringify({service_id:svc,professional_id:prof,date,time:'16:30',client_name:'Choque',client_phone:'41999994444'})});
  ok(r.status===409,'manual booking conflict refused');
  r=await req(`/api/salons/${sid}/appointments/${manualId}/reschedule`,{method:'POST',headers:H,body:JSON.stringify({date,time:'17:00'})});
  ok(r.status===200,'owner reschedules');
  // folga bloqueia disponibilidade
  const d2=new Date(date+'T12:00:00');d2.setDate(d2.getDate()+7);const date2=d2.toISOString().slice(0,10);
  r=await req(`/api/salons/${sid}/time-off`,{method:'POST',headers:H,body:JSON.stringify({date:date2,reason:'feriado'})});
  ok(r.status===200,'create salon day off');const tid=r.body.id;
  r=await req(`/api/public/s/studio-teste/availability?service_id=${svc}&date=${date2}`);
  ok(r.body.slots.length===0,'day off blocks all slots');
  r=await req(`/api/salons/${sid}/time-off/${tid}`,{method:'DELETE',headers:H});ok(r.status===200,'delete day off');
  r=await req(`/api/public/s/studio-teste/availability?service_id=${svc}&date=${date2}`);
  ok(r.body.slots.length>0,'slots back after day off removed');
  // editar serviço/profissional e pausar
  r=await req(`/api/salons/${sid}/services/${svc}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Manicure',price:50,duration:60,category:'Unhas',active:false})});
  ok(r.status===200,'edit service and pause');
  r=await req('/api/public/s/studio-teste');ok(!r.body.services.some(v=>v.id===svc),'paused service hidden from clients');
  r=await req(`/api/salons/${sid}/professionals/${prof}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Ana',specialty:'Unhas e spa',active:true})});
  ok(r.status===200,'edit professional');
  // transferência de salão para outra conta (igual ao MenuFlixx)
  ok(dash.includes('openTransfer')&&dash.includes('transferModal')===false&&dash.includes('id="transferEmail"')&&dash.includes('Transferir salão')&&dash.includes('De:')&&dash.includes('Para:'),'dashboard transfer button + own modal de/para');
  ok(css.includes('.modal-back')&&css.includes('.transfer-summary'),'transfer modal css rounded');
  r=await req('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'sara@teste.com',password:'senha12345'})});
  ok(r.status===200&&r.body.role==='owner','sara fictional account created');const tokSara=r.body.token;
  const HSara={Authorization:'Bearer '+tokSara};
  r=await req('/api/admin/salons',{headers:H});
  const saraSalon=r.body.find(s=>s.slug==='sa-natural-beauty');
  ok(!!saraSalon&&saraSalon.owner_email==='sara-demo@bellaagenda.local','admin list shows sara demo + current owner');
  r=await req('/api/public/s/sa-natural-beauty');
  const saraSvc=r.body.services[0],saraProf=r.body.professionals[0];
  r=await req('/api/public/s/sa-natural-beauty/book',{method:'POST',body:JSON.stringify({service_id:saraSvc.id,professional_id:saraProf.id,date,time:'09:00',client_name:'Cliente Sara',client_phone:'41999993333'})});
  ok(r.status===200,'book appointment on sara demo before transfer');
  r=await req(`/api/salons/${saraSalon.id}/upload`,{method:'POST',headers:H,body:JSON.stringify({data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII='})});
  ok(r.status===200&&r.body.url.startsWith(`/uploads/${saraSalon.id}/`),'upload photo to sara salon before transfer');const saraPhoto=r.body.url;
  r=await req(`/api/admin/salons/${saraSalon.id}/transfer`,{method:'POST',headers:{Authorization:'Bearer '+tok2},body:JSON.stringify({email:'sara@teste.com'})});
  ok(r.status===403,'common owner cannot transfer salon');
  r=await req(`/api/admin/salons/${saraSalon.id}/transfer`,{method:'POST',body:JSON.stringify({email:'sara@teste.com'})});
  ok(r.status===401,'transfer without login refused');
  r=await req(`/api/admin/salons/${saraSalon.id}/transfer`,{method:'POST',headers:H,body:JSON.stringify({email:'ninguem@teste.com'})});
  ok(r.status===404&&/Nenhuma conta/.test(r.body.error),'transfer to nonexistent account clear 404');
  r=await req(`/api/admin/salons/${saraSalon.id}/transfer`,{method:'POST',headers:H,body:JSON.stringify({email:'invalido'})});
  ok(r.status===400,'transfer invalid email refused');
  r=await req(`/api/admin/salons/${saraSalon.id}/transfer`,{method:'POST',headers:H,body:JSON.stringify({email:'sara-demo@bellaagenda.local'})});
  ok(r.status===400,'transfer to same owner refused');
  r=await req('/api/admin/salons',{headers:H});
  ok(r.body.find(s=>s.id===saraSalon.id).owner_email==='sara-demo@bellaagenda.local','failed transfers change nothing');
  r=await req(`/api/admin/salons/${saraSalon.id}/transfer`,{method:'POST',headers:H,body:JSON.stringify({email:'Sara@Teste.com'})});
  ok(r.status===200&&r.body.from_email==='sara-demo@bellaagenda.local'&&r.body.to_email==='sara@teste.com','admin transfers sara demo to her account');
  r=await req('/api/salons/mine',{headers:HSara});
  const mineSara=r.body.find(s=>s.slug==='sa-natural-beauty');
  ok(!!mineSara&&mineSara.services.length===5&&mineSara.professionals.length===1,'new owner panel: salon + services + professional follow');
  r=await req(`/api/salons/${saraSalon.id}/panel?today=${date}`,{headers:HSara});
  ok(r.status===200&&r.body.appointments.length===1&&r.body.clients.some(c=>c.phone==='41999993333'),'new owner panel: appointments/clients/reports follow');
  r=await req(saraPhoto);ok(r.status===200,'salon photo still served after transfer');
  r=await req('/api/admin/salons',{headers:H});
  ok(r.body.find(s=>s.id===saraSalon.id).owner_email==='sara@teste.com','admin still sees salon with new owner');
  r=await req(`/api/salons/${saraSalon.id}/panel?today=${date}`,{headers:H});
  ok(r.status===200,'admin still opens transferred salon panel');
  // dono antigo perde acesso de dono
  r=await req('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'antiga@teste.com',password:'senha12345'})});
  const tokAntiga=r.body.token,HAntiga={Authorization:'Bearer '+tokAntiga};
  r=await req('/api/salons',{method:'POST',headers:HAntiga,body:JSON.stringify({name:'Salão da Antiga',slug:'salao-da-antiga'})});
  ok(r.status===403&&/administrador/.test(r.body.error),'common owner cannot create salon, only admin');
  r=await req('/api/salons',{method:'POST',body:JSON.stringify({name:'Sem Login',slug:'sem-login'})});
  ok(r.status===401,'create salon without login refused');
  r=await req('/api/salons',{method:'POST',headers:H,body:JSON.stringify({name:'Salão da Antiga',slug:'salao-da-antiga'})});
  const antigaSalon=r.body.id;ok(r.status===200,'admin creates salon');
  r=await req(`/api/admin/salons/${antigaSalon}/transfer`,{method:'POST',headers:H,body:JSON.stringify({email:'antiga@teste.com'})});
  ok(r.status===200&&r.body.to_email==='antiga@teste.com','admin transfers created salon to its owner');
  r=await req(`/api/admin/salons/${antigaSalon}/transfer`,{method:'POST',headers:H,body:JSON.stringify({email:'sara@teste.com'})});
  ok(r.status===200&&r.body.from_email==='antiga@teste.com','admin transfers old owner salon');
  r=await req('/api/salons/mine',{headers:HAntiga});ok(r.body.length===0,'old owner no longer has salon');
  r=await req(`/api/salons/${antigaSalon}/panel?today=${date}`,{headers:HAntiga});ok(r.status===403,'old owner cannot open transferred panel');
  r=await req('/api/salons/mine',{headers:HSara});ok(r.body.length===2,'sara now has both salons, only hers');
  r=await req('/api/admin/salons',{headers:H});ok(r.body.length>=2,'admin sees all salons');
  // métricas do administrador: só agendamento, nada de dinheiro dos
  // salões, com último login da dona por salão
  r=await req('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'metricas@teste.com',password:'senha12345'})});
  const tokMet=r.body.token,HMet={Authorization:'Bearer '+tokMet};
  ok(r.status===200,'metrics owner account created');
  r=await req('/api/salons',{method:'POST',headers:H,body:JSON.stringify({name:'Salão Métricas',slug:'salao-metricas'})});
  const metSalon=r.body.id;ok(r.status===200,'metrics salon created by admin');
  r=await req(`/api/admin/salons/${metSalon}/transfer`,{method:'POST',headers:H,body:JSON.stringify({email:'metricas@teste.com'})});
  ok(r.status===200,'metrics salon transferred to its owner');
  r=await req(`/api/salons/${metSalon}/services`,{method:'POST',headers:HMet,body:JSON.stringify({name:'Corte',price:50,duration:60,category:'Cabelo'})});
  const metSvc=r.body.id;ok(r.status===200,'metrics service created');
  const metAppt=async(dia,hora,status)=>{
   const rr=await req(`/api/salons/${metSalon}/appointments`,{method:'POST',headers:HMet,
    body:JSON.stringify({service_id:metSvc,date:dia,time:hora,client_name:'Cliente Métrica',client_phone:'41999990000'})});
   if(status)await req(`/api/salons/${metSalon}/appointments/${rr.body.id}/status`,
    {method:'POST',headers:HMet,body:JSON.stringify({status})});
   return rr;};
  // "hoje" fixo da métrica: 2026-12-14 (segunda); semana desde 08, mês desde 01
  ok((await metAppt('2026-12-14','09:00')).status===200,'metrics appt today confirmed');
  ok((await metAppt('2026-12-14','10:00','concluido')).status===200,'metrics appt today completed');
  ok((await metAppt('2026-12-14','11:00','cancelado')).status===200,'metrics appt today cancelled');
  ok((await metAppt('2026-12-10','09:00')).status===200,'metrics appt in week');
  ok((await metAppt('2026-12-02','09:00','concluido')).status===200,'metrics appt in month only');
  ok((await metAppt('2026-11-25','09:00')).status===200,'metrics appt before month');
  r=await req('/api/public/s/salao-metricas/waitlist',{method:'POST',body:JSON.stringify({service_id:metSvc,desired_date:date,client_name:'Fila Um',client_phone:'41988881111'})});
  ok(r.status===200,'metrics waitlist first joins');
  r=await req('/api/public/s/salao-metricas/waitlist',{method:'POST',body:JSON.stringify({service_id:metSvc,desired_date:date,client_name:'Fila Dois',client_phone:'41988882222'})});
  ok(r.status===200,'metrics waitlist second joins');
  r=await req(`/api/salons/${metSalon}/panel?today=${date}`,{headers:HMet});
  const filaDois=r.body.waitlist.find(w=>w.client_name==='Fila Dois');
  r=await req(`/api/salons/${metSalon}/waitlist/${filaDois.id}/status`,{method:'POST',headers:HMet,body:JSON.stringify({status:'chamada'})});
  ok(r.status===200,'metrics waitlist second marked called');
  r=await req('/api/admin/metrics?today=2026-12-14',{headers:HMet});
  ok(r.status===403,'common owner cannot see admin metrics');
  r=await req('/api/admin/metrics?today=2026-12-14');
  ok(r.status===401,'admin metrics without login refused');
  r=await req('/api/auth/login',{method:'POST',body:JSON.stringify({email:'metricas@teste.com',password:'senha12345'})});
  ok(r.status===200,'metrics owner logs in again (last login recorded)');
  r=await req('/api/admin/metrics?today=2026-12-14',{headers:H});
  const met=r.body,metRow=(met.salons||[]).find(x=>x.slug==='salao-metricas');
  ok(r.status===200&&met.today==='2026-12-14'&&met.week_from==='2026-12-08'&&met.month_from==='2026-12-01',
   'admin metrics periods: today, last 7 days, month from day 1');
  ok(!!metRow&&metRow.total===6&&metRow.hoje===2&&metRow.semana===3&&metRow.mes===4
   &&metRow.concluidos===2&&metRow.cancelados===1,
   'admin metrics per salon: total/today/week/month/completed/cancelled');
  ok(!!metRow&&metRow.fila===2&&metRow.fila_aguardando===1&&metRow.fila_chamada===1,
   'admin metrics per salon: waitlist waiting + called');
  ok(['total','hoje','semana','mes','concluidos','cancelados','fila'].every(k=>
   met[k]===met.salons.reduce((t,x)=>t+x[k],0)),'admin metrics totals sum the salons');
  ok(!/cents|price|paid|revenue|money|R\$/i.test(JSON.stringify(met)),
   'admin metrics carry no money field at all');
  ok(!!metRow&&metRow.owner_email==='metricas@teste.com'&&!!metRow.owner_last_login_at
   &&Date.now()-Date.parse(metRow.owner_last_login_at)<10*60e3,
   'admin metrics show owner last login per salon');
  r=await req('/api/admin/salons',{headers:H});
  ok(!!r.body.find(x=>x.slug==='salao-metricas').owner_last_login_at,
   'admin salon list also shows owner last login');
  const dashMet=await (await fetch(base+'/dashboard.html')).text();
  const trechoMet=dashMet.slice(dashMet.indexOf('function adminMetricsHtml'),dashMet.indexOf('function perfilHtml'));
  ok(dashMet.includes('/api/admin/metrics')&&trechoMet.includes('Agendamentos na plataforma')
   &&trechoMet.includes('Fila de espera')&&trechoMet.includes('Por salão')
   &&dashMet.includes('dona entrou por último')&&dashMet.includes('sem entrar há')
   &&!trechoMet.includes('money(')&&!trechoMet.includes('R$'),
   'dashboard admin metrics ui: scheduling only, last login, no money');

  // bloqueio do administrador vale de verdade: dona fora do painel
  // daquele salão, página pública fechada, admin vendo tudo, nada apagado
  r=await req('/api/salons',{method:'POST',headers:H,body:JSON.stringify({name:'Salão Livre',slug:'salao-livre'})});
  const livreSalon=r.body.id;ok(r.status===200,'second salon created by admin');
  r=await req(`/api/admin/salons/${livreSalon}/transfer`,{method:'POST',headers:H,body:JSON.stringify({email:'metricas@teste.com'})});
  ok(r.status===200,'second salon transferred to same owner');
  r=await req('/api/public/s/salao-metricas/book',{method:'POST',body:JSON.stringify({service_id:metSvc,date,time:'13:00',client_name:'Cliente Bloqueio',client_phone:'41999991111'})});
  ok(r.status===200&&r.body.token,'public booking before block');const bloqueioAppt=r.body;
  r=await req(`/api/admin/salons/${metSalon}/block`,{method:'POST',headers:HMet,body:JSON.stringify({blocked:1})});
  ok(r.status===403,'owner herself cannot block/unblock salon');
  r=await req(`/api/admin/salons/${metSalon}/block`,{method:'POST',body:JSON.stringify({blocked:1})});
  ok(r.status===401,'block without login refused');
  r=await req('/api/admin/salons/999999/block',{method:'POST',headers:H,body:JSON.stringify({blocked:1})});
  ok(r.status===404,'admin block nonexistent salon 404');
  r=await req(`/api/admin/salons/${metSalon}/block`,{method:'POST',headers:H,body:JSON.stringify({blocked:1})});
  ok(r.status===200&&r.body.blocked===1,'admin blocks salon');
  r=await req(`/api/salons/${metSalon}/panel?today=${date}`,{headers:HMet});
  ok(r.status===403&&r.body.blocked===true&&/bloqueado/.test(r.body.error)&&/regularizar/.test(r.body.error)&&/guardados/.test(r.body.error),
   'blocked owner panel refused with clear message');
  r=await req(`/api/salons/${metSalon}/appointments`,{headers:HMet});
  ok(r.status===403&&r.body.blocked===true,'blocked owner appointments refused');
  r=await req(`/api/salons/${metSalon}`,{method:'PUT',headers:HMet,body:JSON.stringify({name:'Tentativa'})});
  ok(r.status===403&&r.body.blocked===true,'blocked owner cannot edit salon');
  r=await req(`/api/salons/${metSalon}/services`,{method:'POST',headers:HMet,body:JSON.stringify({name:'Novo',price:10})});
  ok(r.status===403&&r.body.blocked===true,'blocked owner cannot create service');
  r=await req(`/api/salons/${metSalon}/appointments`,{method:'POST',headers:HMet,body:JSON.stringify({service_id:metSvc,date,time:'12:00',client_name:'Manual',client_phone:'41999990000'})});
  ok(r.status===403&&r.body.blocked===true,'blocked owner cannot book manually');
  r=await req('/api/salons/mine',{headers:HMet});
  const mineBloqueado=r.body.find(s=>s.id===metSalon),mineLivre=r.body.find(s=>s.id===livreSalon);
  ok(!!mineBloqueado&&mineBloqueado.blocked===1&&mineBloqueado.name==='Salão Métricas'
   &&mineBloqueado.services.length===0&&mineBloqueado.professionals.length===0
   &&mineBloqueado.packages.length===0&&mineBloqueado.hero_videos.length===0,
   'blocked owner mine is only the notice stub, no panel data');
  r=await req(`/api/salons/${livreSalon}/panel?today=${date}`,{headers:HMet});
  ok(r.status===200&&!!mineLivre&&!mineLivre.blocked,'other salon of same owner stays open');
  r=await req('/api/public/s/salao-metricas');
  ok(r.status===403&&r.body.blocked===true&&/temporariamente indisponível/.test(r.body.error)&&!r.body.services,
   'blocked public salon page data refused with clear message');
  r=await req(`/api/public/s/salao-metricas/availability?service_id=${metSvc}&date=${date}`);
  ok(r.status===403&&r.body.blocked===true,'blocked availability refused');
  r=await req('/api/public/s/salao-metricas/validate-discount',{method:'POST',body:JSON.stringify({service_id:metSvc,date,coupon_code:'QUALQUER1'})});
  ok(r.status===403&&r.body.blocked===true,'blocked discount validation refused');
  r=await req('/api/public/s/salao-metricas/waitlist',{method:'POST',body:JSON.stringify({service_id:metSvc,desired_date:date,client_name:'Fila Bloqueio',client_phone:'41988883333'})});
  ok(r.status===403&&r.body.blocked===true,'blocked waitlist refused');
  r=await req('/api/public/s/salao-metricas/book',{method:'POST',body:JSON.stringify({service_id:metSvc,date,time:'15:00',client_name:'Nova Cliente',client_phone:'41999992222'})});
  ok(r.status===403&&r.body.blocked===true,'blocked new booking refused');
  r=await req(`/api/public/appointment/${bloqueioAppt.id}?t=${bloqueioAppt.token}`);
  ok(r.status===200,'existing client still sees her appointment while blocked');
  r=await req(`/api/public/appointment/${bloqueioAppt.id}/reschedule`,{method:'POST',body:JSON.stringify({token:bloqueioAppt.token,date,time:'14:00'})});
  ok(r.status===403&&r.body.blocked===true,'existing client cannot reschedule into blocked salon');
  r=await req(`/api/public/appointment/${bloqueioAppt.id}/cancel`,{method:'POST',body:JSON.stringify({token:bloqueioAppt.token})});
  ok(r.status===200,'existing client can still cancel while blocked');
  r=await req('/api/admin/salons',{headers:H});
  ok(r.body.find(s=>s.id===metSalon).blocked===1,'admin list shows salon blocked');
  r=await req(`/api/salons/${metSalon}/panel?today=${date}`,{headers:H});
  ok(r.status===200&&r.body.appointments.length>=7&&r.body.waitlist.length===2,
   'admin still opens blocked salon panel, nothing deleted');
  r=await req('/api/admin/metrics?today=2026-12-14',{headers:H});
  ok(r.status===200&&!!r.body.salons.find(x=>x.slug==='salao-metricas'),'admin metrics still include blocked salon');
  const dashBloq=await (await fetch(base+'/dashboard.html')).text();
  ok(dashBloq.includes('bloqueadoHtml')&&dashBloq.includes('está bloqueado')
   &&dashBloq.includes('Fale com o administrador')&&dashBloq.includes('nada foi apagado')
   &&dashBloq.includes('🔒 bloqueado')&&dashBloq.includes('Desbloquear'),
   'dashboard blocked owner screen + admin blocked badge/unblock');
  const salaoBloq=await (await fetch(base+'/salao.html?r=salao-metricas')).text();
  ok(salaoBloq.includes('Salão temporariamente indisponível')&&salaoBloq.includes('d.blocked')
   &&salaoBloq.includes("$('bottomNav').hidden=true"),
   'client page blocked screen without nav/welcome');
  r=await req(`/api/admin/salons/${metSalon}/block`,{method:'POST',headers:H,body:JSON.stringify({blocked:0})});
  ok(r.status===200&&r.body.blocked===0,'admin unblocks salon');
  r=await req(`/api/salons/${metSalon}/panel?today=${date}`,{headers:HMet});
  ok(r.status===200&&r.body.appointments.length>=7&&r.body.waitlist.length===2,
   'unblocked owner panel back, data intact');
  r=await req('/api/public/s/salao-metricas');
  ok(r.status===200&&r.body.services.length===1,'unblocked public page back, service intact');
  // salão do próprio administrador bloqueado: admin continua vendo tudo
  r=await req('/api/salons',{method:'POST',headers:H,body:JSON.stringify({name:'Salão do Admin',slug:'salao-do-admin'})});
  const adminSalon=r.body.id;ok(r.status===200,'admin own salon created');
  r=await req(`/api/admin/salons/${adminSalon}/block`,{method:'POST',headers:H,body:JSON.stringify({blocked:1})});
  ok(r.status===200&&r.body.blocked===1,'admin blocks own salon');
  r=await req(`/api/salons/${adminSalon}/panel?today=${date}`,{headers:H});
  ok(r.status===200,'admin still opens own blocked salon panel');
  r=await req('/api/salons/mine',{headers:H});
  ok(!!r.body.find(s=>s.id===adminSalon&&s.blocked===1),'admin mine keeps blocked salon');
  r=await req('/api/public/s/salao-do-admin');
  ok(r.status===403&&r.body.blocked===true,'admin salon public page still closed while blocked');
  r=await req(`/api/admin/salons/${adminSalon}/block`,{method:'POST',headers:H,body:JSON.stringify({blocked:0})});
  ok(r.status===200&&r.body.blocked===0,'admin unblocks own salon');

  // pacotes de exemplo + whatsapp flutuante + pacotes na página da cliente
  r=await req('/api/public/s/sa-natural-beauty');
  ok((r.body.packages||[]).length===1&&/Pacote Noiva/.test(r.body.packages[0].name)&&/exemplo/i.test(r.body.packages[0].description),'sara example package seeded once');
  ok(r.body.packages[0].service_names.length===2,'package lists included services');
  r=await req('/api/public/s/studio-bella');
  ok((r.body.packages||[]).length===1,'studio bella example package');
  ok(salao.includes('side-actions')&&salao.includes('showSideActions')&&salao.includes('waNumber')&&salao.includes("d.length<10")&&!salao.includes('wa-float'),'side floating icons replace whatsapp float, no duplicate');
  ok(salao.includes('google.com/maps/search')&&salao.includes('instagram.com/')&&salao.includes('instagramHandle'),'side icons: map + whatsapp + instagram links');
  ok(dash.includes('Instagram do salão')&&dash.includes('sinsta'),'panel visual has instagram field');
  ok(salao.includes('Pacotes em destaque')&&salao.includes('bookPackage')&&salao.includes('package_id'),'packages highlighted + bookable on client page');
  ok(salao.includes('cbirth')&&salao.includes('client_birthday'),'birthday optional in booking');
  ok(css.includes('.side-actions')&&css.includes('flex-direction:column')&&css.includes('bottom:calc(96px')&&css.includes('.side-action{width:42px;height:42px')&&!css.includes('padding-right:82px')&&!css.includes('.wa-float'),'side icons small, floating over content, no side padding shrinking page, above bottom nav');
  ok(css.includes('.side-action.whats{background:linear-gradient(160deg,#fdf0e9,var(--rosa))}')&&css.includes('.side-action.whats svg{fill:var(--vinho)}'),'whatsapp side icon in page colors, not whatsapp green');
  ok(css.includes('.pack{')&&css.includes('.comanda-row'),'package card + comanda css');
  ok(['Comanda do dia','Fechar o caixa do dia','Aniversariantes do mês','Clientes sumidas','Chamar de volta','Pacotes','Serviços inclusos'].every(t=>dash.includes(t)),'panel comanda/birthdays/missing/packages ui');
  // ícones laterais: endereço/whatsapp/instagram cadastrados pela dona
  r=await req('/api/public/s/sa-natural-beauty');
  ok(r.body.instagram==='sa.naturalbeauty','sara demo instagram seeded for side icon');
  const salonBody={name:'Studio Teste',description:'',phone:'41 99999-8888',address:'Rua das Flores, 123 - Curitiba',instagram:'https://www.instagram.com/Studio.Teste/',logo_url:'',open_time:'09:00',close_time:'19:00',work_days:[1,2,3,4,5,6],slot_minutes:30};
  r=await req(`/api/salons/${sid}`,{method:'PUT',headers:{Authorization:'Bearer '+tok2},body:JSON.stringify(salonBody)});
  ok(r.status===403,'other owner cannot set salon instagram/address');
  r=await req(`/api/salons/${sid}`,{method:'PUT',headers:H,body:JSON.stringify({...salonBody,instagram:'https://exemplo.com/studio'})});
  ok(r.status===400,'instagram other-domain link refused');
  r=await req(`/api/salons/${sid}`,{method:'PUT',headers:H,body:JSON.stringify(salonBody)});
  ok(r.status===200,'owner saves address/whatsapp/instagram');
  r=await req('/api/public/s/studio-teste');
  ok(r.body.instagram==='studio.teste'&&r.body.address.includes('Rua das Flores')&&r.body.phone.includes('99999'),'public salon exposes normalized instagram + address + phone for side icons');
  // salvar horários sem mandar instagram não apaga o cadastrado
  const {instagram:_drop,...noInsta}=salonBody;
  r=await req(`/api/salons/${sid}`,{method:'PUT',headers:H,body:JSON.stringify(noInsta)});
  ok(r.status===200,'save without instagram ok');
  r=await req('/api/public/s/studio-teste');
  ok(r.body.instagram==='studio.teste','instagram preserved when field omitted');
  // logo e foto da profissional: só https ou upload deste salão
  const pngOk='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  r=await req(`/api/salons/${sid}/upload`,{method:'POST',headers:H,body:JSON.stringify({data:pngOk})});
  ok(r.status===200&&r.body.url.startsWith(`/uploads/${sid}/`),'valid png upload accepted');const ownPhoto=r.body.url;
  const urlsRuins=['javascript:alert(1)','JaVaScRiPt:alert(1)','data:image/svg+xml,<svg onload=alert(1)>',
   'http://exemplo.com/foto.jpg','//exemplo.com/foto.jpg','https://user:pass@exemplo.com/foto.jpg',
   '/uploads/999999/abcdef.jpg','/uploads/'+sid+'/../abcdef.jpg','https://exemplo.com/foto com espaco.jpg'];
  let logoRecusadas=0,profRecusadas=0;
  for(const u of urlsRuins){
   r=await req(`/api/salons/${sid}`,{method:'PUT',headers:H,body:JSON.stringify({...salonBody,logo_url:u})});
   if(r.status===400)logoRecusadas++;
   r=await req(`/api/salons/${sid}/professionals`,{method:'POST',headers:H,body:JSON.stringify({name:'Ruim',photo_url:u})});
   if(r.status===400)profRecusadas++;
   r=await req(`/api/salons/${sid}/professionals/${prof}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Ana',photo_url:u,active:true})});
   if(r.status===400)profRecusadas++;}
  ok(logoRecusadas===urlsRuins.length,'dangerous logo urls all refused (javascript/data/http/other upload)');
  ok(profRecusadas===urlsRuins.length*2,'dangerous professional photo urls refused on create+edit');
  r=await req(`/api/salons/${sid}`,{method:'PUT',headers:H,body:JSON.stringify({...salonBody,logo_url:ownPhoto})});
  ok(r.status===200,'own upload accepted as logo');
  r=await req(`/api/salons/${sid}/professionals/${prof}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Ana',specialty:'Unhas',photo_url:'https://exemplo.com/ana.jpg',active:true})});
  ok(r.status===200,'https accepted as professional photo');
  r=await req(`/api/salons/${sid}`,{method:'PUT',headers:H,body:JSON.stringify(salonBody)});
  ok(r.status===200,'logo cleared back for later tests');
  // upload: assinatura truncada / só começo / tamanho mínimo recusados
  const truncados=[
   'data:image/jpeg;base64,'+Buffer.from([0xff,0xd8]).toString('base64'),
   'data:image/jpeg;base64,'+Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3,4]).toString('base64'),
   'data:image/png;base64,'+Buffer.from([0x89,0x50]).toString('base64'),
   'data:image/png;base64,iVBORw0KGgo=',
   'data:image/webp;base64,'+Buffer.from('RIFFxxxxWEBP').toString('base64'),
   'data:image/gif;base64,'+Buffer.from('GIF89a').toString('base64'),
   'data:image/png;base64,'+Buffer.from('isto nao e png, so texto comprido pra passar do tamanho minimo........').toString('base64')];
  let truncRecusados=0;
  for(const d of truncados){
   r=await req(`/api/salons/${sid}/upload`,{method:'POST',headers:H,body:JSON.stringify({data:d})});
   if(r.status===400)truncRecusados++;}
  ok(truncRecusados===truncados.length,'truncated/tiny image signatures all refused');
  // JSON quebrado: erro JSON limpo, sem HTML/stack
  const badJson=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{quebrado'});
  const badTxt=await badJson.text();
  ok(badJson.status===400&&/application\/json/.test(badJson.headers.get('content-type')||'')
   &&JSON.parse(badTxt).error==='Dados inválidos.'&&!badTxt.includes('<html')&&!badTxt.includes('SyntaxError'),
   'malformed JSON returns clean JSON error');
  const nullJson=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'null'});
  ok(nullJson.status===400&&(await nullJson.json()).error==='Dados inválidos.','non-object JSON body refused cleanly');
  // pacote cadastrado pela dona, agendado como serviço
  r=await req(`/api/salons/${sid}/services`,{method:'POST',headers:H,body:JSON.stringify({name:'Esmaltação',price:30,duration:30,category:'Unhas'})});
  const svc2=r.body.id;ok(r.status===200,'second service for package');
  r=await req(`/api/salons/${sid}/packages`,{method:'POST',headers:H,body:JSON.stringify({name:'Pacote Unhas',description:'Manicure + esmaltação',price:100,duration:90,service_ids:[svc,svc2]})});
  ok(r.status===200,'owner creates package');const packId=r.body.id;
  r=await req(`/api/salons/${sid}/packages`,{method:'POST',headers:{Authorization:'Bearer '+tok2},body:JSON.stringify({name:'X',price:10,duration:30,service_ids:[svc]})});
  ok(r.status===403,'other owner cannot create package');
  r=await req(`/api/salons/${sid}/packages`,{method:'POST',headers:H,body:JSON.stringify({name:'Sem serviço',price:10,duration:30,service_ids:[99999]})});
  ok(r.status===400,'package without valid included service refused');
  r=await req('/api/public/s/studio-teste');
  ok(r.body.packages.some(pk=>pk.id===packId&&pk.service_names.length===2),'package public with included names');
  const birth='2000-'+date.slice(5);
  r=await req(`/api/public/s/studio-teste/availability?package_id=${packId}&date=${date2}`);
  ok(r.body.slots.includes('09:00'),'package availability');
  r=await req('/api/public/s/studio-teste/book',{method:'POST',body:JSON.stringify({package_id:packId,professional_id:prof,date:date2,time:'09:00',client_name:'Aniversariante',client_phone:'41999992222',client_birthday:birth})});
  ok(r.status===200&&r.body.is_package&&r.body.service==='Pacote Unhas'&&r.body.price_cents===10000,'book package with own price');const packAppt=r.body;
  r=await req('/api/public/s/studio-teste/book',{method:'POST',body:JSON.stringify({service_id:svc2,professional_id:prof,date:date2,time:'10:00',client_name:'Choque',client_phone:'41999991111'})});
  ok(r.status===409,'package duration blocks overlap');
  r=await req('/api/public/s/studio-teste/book',{method:'POST',body:JSON.stringify({service_id:svc2,professional_id:prof,date:date2,time:'10:30',client_name:'Depois',client_phone:'41999991111'})});
  ok(r.status===200,'free after package duration');
  r=await req(`/api/public/appointment/${packAppt.id}?t=${packAppt.token}`);
  ok(r.status===200&&r.body.service_name==='Pacote Unhas'&&r.body.price_cents===10000&&!r.body.client_birthday,'client link package name/price, birthday hidden');
  // aniversariantes + edição no painel
  r=await req(`/api/salons/${sid}/panel?today=${date}`,{headers:H});
  ok(r.body.birthdays.some(c=>c.phone==='41999992222'&&c.is_today),'birthday today listed');
  ok(r.body.clients.find(c=>c.phone==='41999992222').birthday===birth,'client birthday stored from booking');
  r=await req(`/api/salons/${sid}/clients/41999992222`,{method:'PUT',headers:H,body:JSON.stringify({name:'Aniversariante',birthday:'1990-13-40'})});
  ok(r.status===400,'invalid birthday refused in panel');
  r=await req(`/api/salons/${sid}/clients/41999992222`,{method:'PUT',headers:{Authorization:'Bearer '+tok2},body:JSON.stringify({birthday:birth})});
  ok(r.status===403,'other owner cannot edit client birthday');
  // clientes sumidas 30/60 dias
  const past=(n)=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()-n);while(d.getDay()===0)d.setDate(d.getDate()-1);return d.toISOString().slice(0,10);};
  for(const [name,phone,n] of [['Sumida Trinta','41988880001',45],['Sumida Sessenta','41988880002',75],['Recente','41988880003',10]]){
   r=await req(`/api/salons/${sid}/appointments`,{method:'POST',headers:H,body:JSON.stringify({service_id:svc2,professional_id:prof,date:past(n),time:'09:00',client_name:name,client_phone:phone})});
   ok(r.status===200,'past manual booking '+name);}
  r=await req(`/api/salons/${sid}/panel?today=${date}`,{headers:H});
  const miss=r.body.missing||[];
  ok(miss.some(c=>c.phone==='41988880001'&&c.bucket===30&&c.days_since>=30),'missing 30 days listed');
  ok(miss.some(c=>c.phone==='41988880002'&&c.bucket===60),'missing 60 days listed');
  ok(!miss.some(c=>c.phone==='41988880003'),'recent client not missing');
  ok(!miss.some(c=>c.phone==='41999992222'),'client with upcoming booking not missing');
  // comanda do dia + fechar caixa
  r=await req(`/api/salons/${sid}/appointments/${packAppt.id}/payment`,{method:'POST',headers:H,body:JSON.stringify({status:'pago',method:'pix'})});
  ok(r.status===200&&r.body.paid_cents===10000,'package payment uses package price');
  r=await req(`/api/salons/${sid}/panel?today=${date2}`,{headers:H});
  ok(r.body.day_bill&&r.body.day_bill.count===2&&r.body.day_bill.expected_cents===13000&&r.body.day_bill.received_cents===10000&&r.body.day_bill.pending_cents===3000,'day bill totals');
  ok(r.body.day_bill.by_method.pix===10000&&!r.body.day_bill.closing,'day bill by method, not closed yet');
  r=await req(`/api/salons/${sid}/cash-close`,{method:'POST',headers:{Authorization:'Bearer '+tok2},body:JSON.stringify({date:date2})});
  ok(r.status===403,'other owner cannot close cash');
  r=await req(`/api/salons/${sid}/cash-close`,{method:'POST',headers:H,body:JSON.stringify({date:date2})});
  ok(r.status===200&&r.body.day_bill.closing&&r.body.day_bill.closing.received_cents===10000,'close cash snapshots totals');
  r=await req(`/api/salons/${sid}/cash-close?date=${date2}`,{method:'DELETE',headers:H});
  ok(r.status===200&&!r.body.day_bill.closing,'reopen cash');
  // pausar/excluir pacote
  r=await req(`/api/salons/${sid}/packages/${packId}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Pacote Unhas',description:'Manicure + esmaltação',price:110,duration:90,service_ids:[svc,svc2],active:false})});
  ok(r.status===200,'edit and pause package');
  r=await req('/api/public/s/studio-teste');
  ok(!r.body.packages.some(pk=>pk.id===packId),'paused package hidden from clients');
  r=await req('/api/public/s/studio-teste/book',{method:'POST',body:JSON.stringify({package_id:packId,date:date2,time:'13:00',client_name:'X',client_phone:'41999990000'})});
  ok(r.status===400,'paused package cannot be booked');

  // vídeos de fundo tipo story: vários, sequência, reordenar, excluir
  const salaoHtml=await (await fetch(base+'/salao.html?r=studio-teste')).text();
  ok(salaoHtml.includes('heroVideo')&&salaoHtml.includes('startHeroVideos')&&salaoHtml.includes('story-bars'),'salon header story video sequence');
  ok(salaoHtml.includes('prefers-reduced-motion')&&!salaoHtml.includes('c.saveData')&&!salaoHtml.includes('effectiveType'),'hero video respects reduced motion, data saver does not kill it');
  const dashHtml=await (await fetch(base+'/dashboard.html')).text();
  ok(dashHtml.includes('Vídeos de fundo (tipo story)')&&dashHtml.includes('multiple')&&dashHtml.includes('addHeroVideos')&&dashHtml.includes('moveHeroVideo'),'panel adds several hero videos at once, reorder');
  const css2=await (await fetch(base+'/style.css')).text();
  ok(css2.includes('.salon-head-video')&&css2.includes('.story-bars')&&css2.includes('.hero-video-card'),'hero video css behind gradient');
  r=await req('/api/public/s/sa-natural-beauty');
  ok(Array.isArray(r.body.hero_videos)&&r.body.hero_videos.length===0,'sara demo no hero video yet, cover photo fallback');
  const fakeMp4=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(2048,7)]);
  const mp4Data='data:video/mp4;base64,'+fakeMp4.toString('base64');
  r=await req(`/api/salons/${sid}/hero-videos`,{method:'POST',body:JSON.stringify({data:mp4Data})});
  ok(r.status===401,'hero video upload without login refused');
  r=await req(`/api/salons/${sid}/hero-videos`,{method:'POST',headers:{Authorization:'Bearer '+tok2},body:JSON.stringify({data:mp4Data})});
  ok(r.status===403,'other owner cannot add hero video');
  r=await req(`/api/salons/${sid}/hero-videos`,{method:'POST',headers:H,body:JSON.stringify({data:'data:video/mp4;base64,'+Buffer.from('isto nao e video de verdade, so texto comprido pra passar do tamanho minimo................................').toString('base64')})});
  ok(r.status===400,'fake mp4 bytes refused');
  r=await req(`/api/salons/${sid}/hero-videos`,{method:'POST',headers:H,body:JSON.stringify({data:'data:image/png;base64,iVBORw0KGgo='})});
  ok(r.status===400,'image as hero video refused');
  r=await req(`/api/salons/${sid}/hero-videos`,{method:'POST',headers:H,body:JSON.stringify({url:'javascript:alert(1).mp4'})});
  ok(r.status===400,'javascript hero video url refused');
  r=await req(`/api/salons/${sid}/hero-videos`,{method:'POST',headers:H,body:JSON.stringify({url:'https://exemplo.com/video.txt'})});
  ok(r.status===400,'non-video url refused');
  r=await req(`/api/salons/${sid}/hero-videos`,{method:'POST',headers:H,body:JSON.stringify({data:mp4Data})});
  ok(r.status===200&&/\.mp4$/.test(r.body.url),'owner uploads hero mp4');const hero1=r.body;
  const vf=await fetch(base+hero1.url);
  ok(vf.status===200&&/video\/mp4/.test(vf.headers.get('content-type')||''),'hero video file served as video/mp4');
  r=await req(`/api/salons/${sid}/hero-videos`,{method:'POST',headers:H,body:JSON.stringify({url:'https://exemplo.com/make.mp4'})});
  ok(r.status===200,'owner adds hero video by url');const hero2=r.body;
  r=await req('/api/public/s/studio-teste');
  ok(r.body.hero_videos.length===2&&r.body.hero_videos[0].id===hero1.id&&!('owner_id' in r.body),'public hero videos in order, no owner leak');
  r=await req(`/api/salons/${sid}/hero-videos/order`,{method:'PUT',headers:{Authorization:'Bearer '+tok2},body:JSON.stringify({ids:[hero2.id,hero1.id]})});
  ok(r.status===403,'other owner cannot reorder hero videos');
  r=await req(`/api/salons/${sid}/hero-videos/order`,{method:'PUT',headers:H,body:JSON.stringify({ids:[hero2.id,hero1.id]})});
  ok(r.status===200&&r.body.hero_videos[0].id===hero2.id,'owner reorders hero videos');
  r=await req(`/api/salons/${sid}/hero-videos/order`,{method:'PUT',headers:H,body:JSON.stringify({ids:[hero1.id]})});
  ok(r.status===400,'incomplete hero order refused');
  // teto de 6 vídeos
  for(let i=0;i<4;i++){r=await req(`/api/salons/${sid}/hero-videos`,{method:'POST',headers:H,body:JSON.stringify({url:`https://exemplo.com/v${i}.webm`})});
   ok(r.status===200,'hero video up to limit '+(i+3));}
  r=await req(`/api/salons/${sid}/hero-videos`,{method:'POST',headers:H,body:JSON.stringify({url:'https://exemplo.com/extra.mp4'})});
  ok(r.status===400,'seventh hero video refused');
  r=await req(`/api/salons/${sid}/hero-videos/${hero1.id}`,{method:'DELETE',headers:{Authorization:'Bearer '+tok2}});
  ok(r.status===403,'other owner cannot delete hero video');
  r=await req(`/api/salons/${sid}/hero-videos/${hero1.id}`,{method:'DELETE',headers:H});
  ok(r.status===200&&r.body.hero_videos.length===5,'owner deletes hero video');
  const vf2=await fetch(base+hero1.url);
  ok(vf2.status===404,'deleted hero video file gone from volume');
  r=await req('/api/salons/mine',{headers:H});
  ok(r.body.find(x=>x.id===sid).hero_videos.length===5,'panel mine lists hero videos');
  // vídeo do produto (serviço/pacote): subir, URL, excluir, isolamento
  ok(salaoHtml.includes('itemMedia')&&salaoHtml.includes('item-video')&&salaoHtml.includes('observeItemVideos'),'client page item video in cards, pauses offscreen');
  ok(dashHtml.includes('Vídeo do produto')&&dashHtml.includes('itemVideoFields')&&dashHtml.includes('clearItemVideo')&&dashHtml.includes('uploadItemVideo'),'panel item video fields + delete');
  const css3=await (await fetch(base+'/style.css')).text();
  ok(css3.includes('.item-media')&&css3.includes('.card-media')&&css3.includes('.pack-media')&&css3.includes('.item-video-prev'),'item video css rounded cards + panel preview');
  r=await req(`/api/salons/${sid}/item-video`,{method:'POST',body:JSON.stringify({data:mp4Data})});
  ok(r.status===401,'item video upload without login refused');
  r=await req(`/api/salons/${sid}/item-video`,{method:'POST',headers:{Authorization:'Bearer '+tok2},body:JSON.stringify({data:mp4Data})});
  ok(r.status===403,'other owner cannot upload item video');
  r=await req(`/api/salons/${sid}/item-video`,{method:'POST',headers:H,body:JSON.stringify({data:'data:video/mp4;base64,'+Buffer.from('isto nao e video de verdade, so texto comprido pra passar do tamanho minimo................................').toString('base64')})});
  ok(r.status===400,'fake item mp4 bytes refused');
  r=await req(`/api/salons/${sid}/item-video`,{method:'POST',headers:H,body:JSON.stringify({data:'data:image/png;base64,iVBORw0KGgo='})});
  ok(r.status===400,'image as item video refused');
  r=await req(`/api/salons/${sid}/item-video`,{method:'POST',headers:H,body:JSON.stringify({data:mp4Data})});
  ok(r.status===200&&/\.mp4$/.test(r.body.url),'owner uploads item mp4');const itemVid=r.body.url;
  const ivf=await fetch(base+itemVid);
  ok(ivf.status===200&&/video\/mp4/.test(ivf.headers.get('content-type')||''),'item video file served as video/mp4');
  // serviço com vídeo enviado + foto de reserva, público sem dono
  r=await req(`/api/salons/${sid}/services/${svc2}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Esmaltação',price:30,duration:30,category:'Unhas',photo_url:'https://exemplo.com/foto.jpg',video_url:itemVid,active:true})});
  ok(r.status===200&&r.body.video_url===itemVid,'service saved with uploaded video');
  r=await req('/api/public/s/studio-teste');
  const pubSvc=r.body.services.find(v=>v.id===svc2);
  ok(pubSvc&&pubSvc.video_url===itemVid&&pubSvc.photo_url.includes('foto.jpg')&&!('owner_id' in r.body),'public service video + photo fallback, no owner leak');
  // editar sem mandar video_url mantém; URL inválida recusada
  r=await req(`/api/salons/${sid}/services/${svc2}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Esmaltação',price:32,duration:30,category:'Unhas',photo_url:'https://exemplo.com/foto.jpg',active:true})});
  ok(r.status===200&&r.body.video_url===itemVid,'edit without video_url keeps video');
  r=await req(`/api/salons/${sid}/services/${svc2}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Esmaltação',price:32,duration:30,category:'Unhas',video_url:'javascript:alert(1).mp4',active:true})});
  ok(r.status===400,'javascript service video url refused');
  r=await req(`/api/salons/${sid}/services/${svc2}`,{method:'PUT',headers:{Authorization:'Bearer '+tok2},body:JSON.stringify({name:'X',price:1,duration:30,video_url:''})});
  ok(r.status===403,'other owner cannot edit service video');
  // pacote com vídeo por URL
  r=await req(`/api/salons/${sid}/packages`,{method:'POST',headers:H,body:JSON.stringify({name:'Pacote Vídeo',description:'Com vídeo',price:120,duration:90,photo_url:'https://exemplo.com/pack.jpg',video_url:'https://exemplo.com/pacote.mp4',service_ids:[svc,svc2]})});
  ok(r.status===200&&r.body.video_url==='https://exemplo.com/pacote.mp4','package created with video url');const packVid=r.body.id;
  r=await req(`/api/salons/${sid}/packages`,{method:'POST',headers:H,body:JSON.stringify({name:'Pacote Ruim',price:10,duration:30,video_url:'https://exemplo.com/video.txt',service_ids:[svc]})});
  ok(r.status===400,'package non-video url refused');
  r=await req('/api/public/s/studio-teste');
  ok(r.body.packages.some(pk=>pk.id===packVid&&pk.video_url==='https://exemplo.com/pacote.mp4'),'public package video');
  // excluir vídeo do serviço apaga o arquivo do volume
  r=await req(`/api/salons/${sid}/services/${svc2}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Esmaltação',price:32,duration:30,category:'Unhas',photo_url:'https://exemplo.com/foto.jpg',video_url:'',active:true})});
  ok(r.status===200&&r.body.video_url==='','delete service video by clearing');
  const ivf2=await fetch(base+itemVid);
  ok(ivf2.status===404,'deleted item video file gone from volume');
  // excluir pacote com vídeo enviado também apaga o arquivo
  r=await req(`/api/salons/${sid}/item-video`,{method:'POST',headers:H,body:JSON.stringify({data:mp4Data})});
  const packVidUrl=r.body.url;
  r=await req(`/api/salons/${sid}/packages/${packVid}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Pacote Vídeo',description:'Com vídeo',price:120,duration:90,photo_url:'https://exemplo.com/pack.jpg',video_url:packVidUrl,service_ids:[svc,svc2],active:true})});
  ok(r.status===200&&r.body.video_url===packVidUrl,'package saved with uploaded video');
  r=await req(`/api/salons/${sid}/packages/${packVid}`,{method:'DELETE',headers:H});
  ok(r.status===200,'delete package with video');
  const ivf3=await fetch(base+packVidUrl);
  ok(ivf3.status===404,'deleted package video file gone from volume');

  // conta da cliente + boas-vindas + segurança (igual ao Nobre)
  const salaoCli=await (await fetch(base+'/salao.html?r=studio-teste')).text();
  ok(salaoCli.includes('Ver sem entrar')&&salaoCli.includes('showHome();maybeWelcome();')&&salaoCli.includes('welcomeClosedThisLoad')&&!salaoCli.includes("sessionStorage.setItem('ba_welcome")&&!salaoCli.includes('localStorage.setItem(\'ba_welcome')&&!salaoCli.includes('14*864e5')&&salaoCli.includes('welcome-x')&&salaoCli.includes('Fechar e ver sem entrar'),'welcome opens on every load, big X, dismissal kept only in memory');
  ok(salaoCli.includes('plausibleClientToken')&&salaoCli.includes('plausibleOwnerToken')&&salaoCli.includes('isOwnerOfThisSalon')&&salaoCli.includes("mine.some(x=>x.slug===slug)"),'welcome hidden only for valid client or owner of this salon, stale/other tokens do not block');
  const salaoHead=await fetch(base+'/salao.html?r=studio-teste');
  ok(/no-cache/.test(salaoHead.headers.get('cache-control')||''),'html revalidates, no stale page cache');
  ok(salaoCli.includes('ba_client_token')&&salaoCli.includes('clientLogout')&&salaoCli.includes('deleteCustomerAccount')&&salaoCli.includes('privacidade.html'),'client account ui: token, logout, delete, privacy link');
  const cssCli=await (await fetch(base+'/style.css')).text();
  ok(cssCli.includes('.welcome-modal')&&cssCli.includes('.entry-btn')&&cssCli.includes('.entry-art')&&cssCli.includes('.last-tag')&&cssCli.includes('.account-card')&&cssCli.includes('.welcome-x')&&cssCli.includes('width:48px;height:48px'),'welcome/account css cream-wine, big visible X');
  // entrada limpa (ideia do reel): arte própria, botões grandes sem abas,
  // etiqueta do último usado, privacidade/termos embaixo, sem fingir Google/Apple
  const authCli=paginas['auth.html'];
  ok(authCli.includes('Continuar com e-mail')&&authCli.includes('Criar conta')&&authCli.includes('entry-art')&&authCli.includes('Último usado')&&authCli.includes('ba_ultimo_uso_dona')&&authCli.includes('termos.html')&&authCli.includes('privacidade.html'),'owner entry: art, big email/create buttons, last-used tag, terms+privacy');
  ok(salaoCli.includes('Continuar com e-mail')&&salaoCli.includes('entry-art')&&salaoCli.includes('Último usado')&&salaoCli.includes('ba_ultimo_uso_cliente')&&salaoCli.includes('termos.html')&&!salaoCli.includes('welcome-tabs')&&!salaoCli.includes('wTab'),'client welcome: art, big buttons, no tabs, last-used tag, terms');
  // tela de abertura (dona e cliente): logo se desenha,
  // igual app. Fundo claro e só o calendário vazado no
  // centro, sem nome nem nada: o traço se desenha, os
  // dias nascem um a um e o check fecha por último.
  // Sem flor, sem coruja, sem vídeo.
  // Logo pronta espera um pouco (check fecha ~1,7s,
  // desmancha só aos 2,5s): cada peça se solta pra
  // fora e some, centro some até 94% e só depois o
  // fundo desvanece (93%->99%) e descobre a página.
  // Total 3,4s. Calendário é a logo nas páginas.
  // Leve pra não travar: sem filtro/sombra animada, só traço, transform e
  // opacity. Toque/tecla pula; quem já entrou, retorno
  // do Google e menos movimento nem veem; sem JS
  // termina invisível e sem pegar toque.
  const aberturaCss=cssCli.slice(cssCli.indexOf('tela de abertura'),
   cssCli.indexOf('.entry-title'));
  ok(cssCli.includes('.abertura{position:fixed;inset:0;z-index:90')
   &&cssCli.includes('animation:aberturaTela 3.4s var(--ease) both')
   &&cssCli.includes('.abertura-fundo{position:absolute;inset:0;z-index:0;')
   &&cssCli.includes('background:linear-gradient(180deg,#fffaf3,#fbeef0 60%,#f4e0e4)')
   &&cssCli.includes('animation:aberturaFundo 3.4s var(--ease) both')
   &&!cssCli.includes('.abertura-rosa')
   &&!cssCli.includes('@keyframes aberturaRosa')
   &&!aberturaCss.includes('pétala')
   &&cssCli.includes('.abertura-centro{position:relative;z-index:2;display:flex;')
   &&cssCli.includes('align-items:center;justify-content:center;padding:0 20px;')
   &&cssCli.includes('animation:aberturaCentro 3.4s var(--ease) both')
   &&cssCli.includes('.abertura-logo{flex:none;width:clamp(150px,44vw,200px);aspect-ratio:6/5;')
   &&cssCli.includes('.abertura-calendario{display:block;width:100%;height:100%;pointer-events:none}')
   &&!cssCli.includes('.abertura-flor')
   &&!cssCli.includes('.abertura-corujinha')
   &&!cssCli.includes('.abertura-entrada')
   &&cssCli.includes('.abertura-traco{stroke-dasharray:1;stroke-dashoffset:1;')
   &&cssCli.includes('animation:aberturaDesenha .55s var(--ease) both,\n  aberturaDesmancha .55s var(--ease) forwards;')
   &&cssCli.includes('animation-delay:calc(.05s + var(--i,0)*.09s),\n  calc(2.5s + var(--s,0)*.015s)}')
   &&cssCli.includes('@keyframes aberturaDesmancha{\n 0%{opacity:1;transform:translate(0,0) rotate(0deg) scale(1)}')
   &&cssCli.includes('100%{opacity:0;transform:translate(var(--dx),var(--dy)) rotate(var(--r)) scale(.82)}}')
   &&(aberturaCss.match(/\.abertura-calendario>:nth-child\(/g)||[]).length===16
   &&cssCli.includes('@keyframes aberturaDesenha{\n 0%{stroke-dashoffset:1;fill-opacity:0}\n 70%{fill-opacity:0}\n 100%{stroke-dashoffset:0;fill-opacity:1}}')
   &&cssCli.includes('.abertura-dia{transform-box:fill-box;transform-origin:center;opacity:0;')
   &&cssCli.includes('animation:aberturaDia .35s var(--ease) both,\n  aberturaDesmancha .55s var(--ease) forwards;')
   &&cssCli.includes('animation-delay:calc(.65s + var(--i)*.05s),\n  calc(2.5s + var(--s,0)*.015s)}')
   &&cssCli.includes('@keyframes aberturaDia{\n 0%{opacity:0;transform:scale(.3)}\n 70%{opacity:1;transform:scale(1.15)}\n 100%{opacity:1;transform:scale(1)}}')
   &&cssCli.includes('.abertura-check-circulo{animation-duration:.45s,.55s;\n animation-delay:1.05s,calc(2.5s + var(--s,0)*.015s)}')
   &&cssCli.includes('.abertura-check{animation-duration:.35s,.55s;\n animation-delay:1.35s,calc(2.5s + var(--s,0)*.015s)}')
   &&!cssCli.includes('.abertura-peca')
   &&!cssCli.includes('.abertura-miolo')
   &&!cssCli.includes('@keyframes aberturaMonta')
   &&!cssCli.includes('@keyframes aberturaMiolo')
   &&!cssCli.includes('.abertura-cabecinha')
   &&!cssCli.includes('.abertura-pe-')
   &&!cssCli.includes('@keyframes aberturaAndando')
   &&!cssCli.includes('@keyframes aberturaCorpinho')
   &&!cssCli.includes('@keyframes aberturaCabecinha')
   &&!cssCli.includes('@keyframes aberturaPeEsquerdo')
   &&!cssCli.includes('@keyframes aberturaPeDireito')
   &&!aberturaCss.includes('mask-image')
   &&!aberturaCss.includes('rotateY')
   &&!cssCli.includes('.abertura-video')
   &&!cssCli.includes('@keyframes aberturaVideo')
   &&!cssCli.includes('.corujinha-viva')
   &&!cssCli.includes('.corujinha-asa')
   &&!cssCli.includes('.corujinha-peito')
   &&!cssCli.includes('.corujinha-olho')
   &&!cssCli.includes('.corujinha-palpebra')
   &&!cssCli.includes('.corujinha-sorriso')
   &&!cssCli.includes('@keyframes corujinhaViva')
   &&!cssCli.includes('.abertura-nome')
   &&!cssCli.includes('.abertura-letra')
   &&!cssCli.includes('@keyframes aberturaLetra')
   &&!cssCli.includes('@keyframes aberturaEntrada')
   &&(aberturaCss.match(/@keyframes/g)||[]).length===7
   &&!aberturaCss.includes('filter:')
   &&!aberturaCss.includes('box-shadow')
   &&!aberturaCss.includes('elastico')
   &&!aberturaCss.includes('will-change')
   &&!cssCli.includes('@keyframes aberturaPetala{')
   &&!cssCli.includes('@keyframes aberturaBrilhoFlor')
   &&!cssCli.includes('@keyframes aberturaFaiscaFlor')
   &&!cssCli.includes('@keyframes aberturaArco')
   &&!cssCli.includes('@keyframes aberturaCirculo')
   &&!cssCli.includes('@keyframes aberturaRespira')
   &&cssCli.includes('100%{opacity:1;visibility:hidden;pointer-events:none}')
   &&cssCli.includes('@keyframes aberturaCentro{\n 0%,92%{opacity:1;visibility:visible}\n 94%,100%{opacity:0;visibility:hidden}}')
   &&cssCli.includes('@keyframes aberturaFundo{\n 0%,93%{opacity:1}\n 99%,100%{opacity:0}}')
   &&cssCli.includes('.abertura.saindo .abertura-centro{opacity:0!important;visibility:hidden!important;animation:none}')
   &&cssCli.includes('.abertura{display:none!important}')
   &&cssCli.includes('.logo-calendario{width:36px;height:30px')
   &&cssCli.includes('.logo.light .logo-calendario{background:#fff8f0')
   &&!cssCli.includes('.logo-flor')
   &&!cssCli.includes('.logo-corujinha'),
   'app-like opening: hollow calendar draws itself, waits, dismantles piece by piece, no name, light, gone before page shows');
  ok(authCli.includes('id="abertura"')&&salaoCli.includes('id="abertura"')
   &&authCli.includes('<span class="abertura-fundo"></span>')
   &&salaoCli.includes('<span class="abertura-fundo"></span>')
   &&!authCli.includes('abertura-rosa')&&!salaoCli.includes('abertura-rosa')
   &&!authCli.includes('pétalas')&&!salaoCli.includes('pétalas')
   &&!authCli.includes('abertura-petala')&&!salaoCli.includes('abertura-petala')
   &&authCli.includes('<div class="abertura-logo">')
   &&salaoCli.includes('<div class="abertura-logo">')
   &&authCli.includes('<svg class="abertura-calendario" viewBox="0 0 120 100" aria-hidden="true">')
   &&salaoCli.includes('<svg class="abertura-calendario" viewBox="0 0 120 100" aria-hidden="true">')
   &&(authCli.match(/class="abertura-traco/g)||[]).length===8
   &&(salaoCli.match(/class="abertura-traco/g)||[]).length===8
   &&(authCli.match(/class="abertura-dia"/g)||[]).length===8
   &&(salaoCli.match(/class="abertura-dia"/g)||[]).length===8
   &&(authCli.match(/pathLength="1"/g)||[]).length===8
   &&(salaoCli.match(/pathLength="1"/g)||[]).length===8
   &&authCli.includes('abertura-check-circulo')&&authCli.includes('abertura-check"')
   &&salaoCli.includes('abertura-check-circulo')&&salaoCli.includes('abertura-check"')
   &&!authCli.includes('abertura-flor')&&!salaoCli.includes('abertura-flor')
   &&!authCli.includes('abertura-peca')&&!salaoCli.includes('abertura-peca')
   &&!authCli.includes('abertura-miolo')&&!salaoCli.includes('abertura-miolo')
   &&authCli.includes('style="--i:0"')&&authCli.includes('style="--i:7"')
   &&salaoCli.includes('style="--i:0"')&&salaoCli.includes('style="--i:7"')
   &&!authCli.includes('corujinha')&&!salaoCli.includes('corujinha')
   &&!authCli.includes('abertura-cabecinha')&&!salaoCli.includes('abertura-cabecinha')
   &&!authCli.includes('abertura-pe-')&&!salaoCli.includes('abertura-pe-')
   &&!authCli.includes('<video')&&!salaoCli.includes('<video class="abertura')
   &&!authCli.includes('corujinha-abertura.mp4')&&!salaoCli.includes('corujinha-abertura.mp4')
   &&!authCli.includes('corujinha-viva')&&!salaoCli.includes('corujinha-viva')
   &&!authCli.includes('corujinha-asa')&&!salaoCli.includes('corujinha-asa')
   &&authCli.includes('class="logo-calendario" src="calendario-bella.svg"')
   &&salaoCli.includes('class="logo-calendario" src="calendario-bella.svg"')
   &&authCli.includes('calendario-bella.svg')&&salaoCli.includes('calendario-bella.svg')
   &&!authCli.includes('flor-bella.svg')&&!salaoCli.includes('flor-bella.svg')
   &&!authCli.includes('abertura-nome')&&!salaoCli.includes('abertura-nome')
   &&!authCli.includes('abertura-letra')&&!salaoCli.includes('abertura-letra')
   &&!authCli.includes('abertura-brilho')&&!salaoCli.includes('abertura-brilho')
   &&!authCli.includes('abertura-faisca')&&!salaoCli.includes('abertura-faisca')
   &&!authCli.includes('abertura-circulo')&&!salaoCli.includes('abertura-circulo')
   &&!authCli.includes('abertura-sub')&&!salaoCli.includes('abertura-sub')
   &&!authCli.includes('abertura-anel')&&!salaoCli.includes('abertura-anel')
   &&authCli.includes("valido(sessionStorage.getItem('ba_token'),false)")
   &&salaoCli.includes("valido(localStorage.getItem('ba_client_token'),true)")
   &&salaoCli.includes("valido(sessionStorage.getItem('ba_token'),false)")
   &&authCli.includes('google_(token|erro)=')&&salaoCli.includes('google_(token|erro)=')
   &&authCli.includes("addEventListener('pointerdown',sair)")
   &&salaoCli.includes("addEventListener('pointerdown',sair)")
   &&authCli.includes("addEventListener('keydown'")
   &&salaoCli.includes("addEventListener('keydown'")
   &&authCli.includes('},3400);')&&salaoCli.includes('},3400);')
   &&authCli.includes("addEventListener('animationend'")&&salaoCli.includes("addEventListener('animationend'"),
   'calendar drawing opening on owner+client, no name/flower/owl/video, calendar logo on pages, tap/key skips');
  // tudo liso no celular, não só a abertura: vídeo só depois dela e
  // só visível (máx. 3), foto preguiçosa, busca com espera, sem sombra
  // animada, sem desfoque pesado fora da barra, fora da tela não pinta
  ok(salaoCli.includes('depoisDaAbertura(startHeroVideos)')
   &&salaoCli.includes('depoisDaAbertura(observeItemVideos)')
   &&salaoCli.includes('preload="none"')&&!salaoCli.includes('autoplay preload')
   &&salaoCli.includes('tocando<3')&&salaoCli.includes("'lazy'")&&salaoCli.includes("'eager'")
   &&salaoCli.includes('service_ids.includes')&&salaoCli.includes('preload="metadata"')
   &&salaoCli.includes('},3600);')
   &&salaoCli.includes('buscaTimer')&&salaoCli.includes('<noscript>')
   &&authCli.includes('<noscript>')
   &&!cssCli.includes('transition:transform .35s var(--ease),box-shadow')
   &&!cssCli.includes('backdrop-filter:blur(22px)')
   &&!cssCli.includes('backdrop-filter:blur(14px)')
   &&!cssCli.includes('backdrop-filter:blur(8px)')
   &&!cssCli.includes('backdrop-filter:blur(6px)')
   &&cssCli.includes('content-visibility:auto')
   &&cssCli.includes('@media(hover:none)')
   &&cssCli.includes('@keyframes skelBrilho{0%,100%{opacity:.55}50%{opacity:1}}')
   &&!cssCli.includes('animation:heroZoom')
   &&!cssCli.includes('html{scroll-behavior:smooth}'),
   'smooth everywhere: video after opening, max 3 playing, lazy photos, light glass, no animated shadow');
  const calendarioLogo=await (await fetch(base+'/calendario-bella.svg')).text();
  const privLogo=await (await fetch(base+'/privacidade.html')).text();
  const termosLogo=await (await fetch(base+'/termos.html')).text();
  ok(calendarioLogo.includes('<svg')&&calendarioLogo.includes('viewBox="0 0 120 100"')
   &&calendarioLogo.includes('stroke="#7a2436"')&&calendarioLogo.includes('stroke="#c98a2d"')
   &&calendarioLogo.length>500&&calendarioLogo.length<10000
   &&['auth.html','index.html','dashboard.html','meu-agendamento.html','salao.html']
     .every(n=>paginas[n].includes('class="logo-calendario" src="calendario-bella.svg"'))
   &&privLogo.includes('class="logo-calendario" src="calendario-bella.svg"')
   &&termosLogo.includes('class="logo-calendario" src="calendario-bella.svg"')
   &&Object.values(paginas).join('').includes('calendario-bella.svg')
   &&privLogo.includes('calendario-bella.svg')&&termosLogo.includes('calendario-bella.svg')
   &&!Object.values(paginas).join('').includes('flor-bella.svg')
   &&!privLogo.includes('flor-bella.svg')&&!termosLogo.includes('flor-bella.svg')
   &&!Object.values(paginas).join('').includes('logo-flor')
   &&!Object.values(paginas).join('').includes('corujinha')
   &&!privLogo.includes('corujinha')&&!termosLogo.includes('corujinha')
   &&!Object.values(paginas).join('').includes('corujinha-abertura.mp4')
   &&!privLogo.includes('corujinha-abertura.mp4')&&!termosLogo.includes('corujinha-abertura.mp4')
   &&!Object.values(paginas).join('').includes('"corujinha-bella.webp"')
   &&!Object.values(paginas).join('').includes('logo-corujinha'),
   'calendar svg served; calendar is the Bella logo on every page, flower/owl/video gone');
  ok(authCli.includes('Continuar com Google')&&salaoCli.includes('Continuar com Google')
   &&authCli.includes('/api/auth/opcoes')&&salaoCli.includes('/api/auth/opcoes')
   &&authCli.includes('id="btnGoogle"')&&authCli.includes('hidden')
   &&salaoCli.includes('wGoogleBtn')&&salaoCli.includes('googleEnabled')
   &&authCli.includes("ultimo==='google'")&&salaoCli.includes("ultimo==='google'")
   &&!authCli.includes('Continuar com Apple')&&!salaoCli.includes('Continuar com Apple'),
   'google button above email both entries, last-used tag, no apple');
  const perfilCli=salaoCli.slice(salaoCli.indexOf('async function showProfile'));
  ok(perfilCli.includes('class="btn entry-btn google" id="pGoogleBtn"')
   &&perfilCli.includes("ultimoPerfil==='google'")
   &&perfilCli.indexOf('pGoogleBtn')<perfilCli.indexOf('Continuar com e-mail')
   &&salaoCli.includes('#wGoogleBtn,#pGoogleBtn'),
   'google big button in logged-out profile entry, above email, last-used tag');
  // cartão da dona no perfil: cliente logada nunca vê (mesmo com token
  // antigo de dona no aparelho); sem cliente, só com o servidor
  // confirmando que a conta logada é dona deste salão
  const perfilFn=salaoCli.slice(salaoCli.indexOf('async function showProfile'),
   salaoCli.indexOf('async function saveProfileUI'));
  ok(perfilFn.indexOf('if(customer||plausibleClientToken())return;')>-1
   &&perfilFn.indexOf('if(customer||plausibleClientToken())return;')<perfilFn.indexOf('Você é a dona deste salão')
   &&perfilFn.includes('await isOwnerOfThisSalon()')
   &&perfilFn.includes('if(isOwner)b.innerHTML')
   &&!perfilFn.includes('Área do salão'),
   'owner card in profile: hidden for logged client, only server-confirmed owner of this salon');
  // URGENTE painel: sessão da dona não fica guardada no aparelho.
  // Token antigo em localStorage é apagado em salão/login/painel e
  // nunca basta; só sessionStorage da aba, conferido no servidor.
  ok(salaoCli.includes("localStorage.removeItem('ba_token')")
   &&authCli.includes("localStorage.removeItem('ba_token')")
   &&dash.includes("localStorage.removeItem('ba_token')")
   &&!salaoCli.includes("localStorage.setItem('ba_token'")
   &&!authCli.includes("localStorage.setItem('ba_token'")
   &&!salaoCli.includes("localStorage.getItem('ba_token'")
   &&!dash.includes("localStorage.getItem('ba_token'")
   &&salaoCli.includes("sessionStorage.getItem('ba_token')")
   &&authCli.includes("sessionStorage.setItem('ba_token'")
   &&dash.includes("sessionStorage.getItem('ba_token')")
   &&dash.includes('function sairParaLogin()')
   &&dash.includes("sessionStorage.removeItem('ba_token')"),
   'owner session only in tab sessionStorage, legacy device token purged everywhere');
  // perfil em grupos (ideia da referência) é SÓ da cliente logada:
  // cartão com inicial/nome/e-mail, Conta/Preferências/Suporte, itens
  // com ícone+seta e só funções reais — nada de idioma, tema ou
  // notificações fingidas. Sem logar, entrada limpa igual à geral:
  // arte, título curto, botões grandes e legal embaixo, sem lista
  // de itens nem formulário solto.
  const perfilDeslogada=perfilFn.slice(perfilFn.indexOf('if(!customer){'),
   perfilFn.indexOf('const prof='));
  const perfilLogada=perfilFn.slice(perfilFn.indexOf('const prof='));
  ok(perfilDeslogada.includes('profile-entry-screen')
   &&perfilDeslogada.includes('${ENTRY_ART}')
   &&perfilDeslogada.includes('entry-title')
   &&perfilDeslogada.includes('Continuar com Google')
   &&perfilDeslogada.includes('Continuar com e-mail')
   &&perfilDeslogada.includes('>Criar conta')
   &&perfilDeslogada.includes("welcomeForm('entrar')")
   &&perfilDeslogada.includes("welcomeForm('criar')")
   &&perfilDeslogada.includes('entry-legal')
   &&perfilDeslogada.includes('href="termos.html"')
   &&perfilDeslogada.includes('href="privacidade.html"')
   &&!perfilDeslogada.includes('profile-group')
   &&!perfilDeslogada.includes('profile-list')
   &&!perfilDeslogada.includes('profile-item')
   &&!perfilDeslogada.includes('profileDataForm')
   &&!perfilDeslogada.includes('id="pname"'),
   'logged-out profile: clean entry only, no item list, no loose form');
  ok(perfilLogada.includes('profile-head')&&perfilLogada.includes('profile-avatar')
   &&perfilLogada.includes('profileName')&&perfilLogada.includes('customer.email')
   &&perfilLogada.includes('>Conta<')&&perfilLogada.includes('>Preferências<')
   &&perfilLogada.includes('>Suporte<')&&perfilLogada.includes('profile-item-icon')
   &&perfilLogada.includes('profile-arrow')&&perfilLogada.includes('→')
   &&perfilLogada.includes('Meus dados')&&perfilLogada.includes('Meus agendamentos')
   &&perfilLogada.includes('href="privacidade.html"')&&perfilLogada.includes('href="termos.html"')
   &&perfilLogada.includes('Sair da minha conta')&&perfilLogada.includes('Apagar minha conta')
   &&perfilLogada.includes("toggleProfileSection('profileDataForm',this)")
   &&perfilLogada.includes('id="pname"')&&perfilLogada.includes('id="pphone"')
   &&perfilLogada.includes('id="pbirth"')&&perfilLogada.includes('saveProfileUI()')
   &&!perfilLogada.includes('pGoogleBtn')
   &&!perfilLogada.includes('Continuar com e-mail')
   &&!perfilFn.includes('>Idioma<')&&!perfilFn.includes('>Tema<')
   &&!perfilFn.includes('>Notificações<'),
   'logged client profile groups: head card, conta/preferencias/suporte, real items only');
  ok(cssCli.includes('.profile-entry-screen')&&cssCli.includes('.profile-head')
   &&cssCli.includes('.profile-group-title')
   &&cssCli.includes('.profile-list')&&cssCli.includes('.profile-item:active')
   &&cssCli.includes('.profile-expand.open')&&cssCli.includes('--ease-elastico-suave'),
   'client profile css: clean entry + rounded group cards, elastic expand, soft touch');
  ok(authCli.includes('google_token')&&salaoCli.includes('google_token')
   &&salaoCli.includes('google_tipo')&&salaoCli.includes('ba_client_token')
   &&authCli.includes('history.replaceState')&&salaoCli.includes('history.replaceState'),
   'google return: token from fragment stored, fragment wiped');
  // sem variáveis do Google: botão escondido e rota fechada
  r=await req('/api/auth/opcoes');ok(r.status===200&&r.body.google===false,'google off without env vars');
  const gOff=await fetch(base+'/api/auth/google?para=dona',{redirect:'manual'});
  ok(gOff.status===404,'google start closed without env vars');
  const priv=await (await fetch(base+'/privacidade.html')).text();
  ok(priv.includes('Sua privacidade')&&priv.includes('Apagar sua conta')&&priv.includes('sem conta')
   &&priv.includes('O que a gente coleta')&&priv.includes('Para que serve')
   &&priv.includes('Com quem compartilha')&&priv.includes('Google')&&priv.includes('hospedagem')
   &&priv.includes('Por quanto tempo guarda')&&priv.includes('Seus direitos')
   &&priv.includes('ver')&&priv.includes('corrigir')&&priv.includes('apagar')
   &&priv.includes('salão onde você agenda')&&priv.includes('responsável pelos dados das clientes dele')
   &&priv.includes('só fornece o sistema')&&priv.includes('controlador')&&priv.includes('operadora')
   &&priv.includes('WhatsApp que aparece na página dele')
   &&priv.includes('não autoriza propaganda')&&priv.includes('não coleta dados de cartão')
   &&!priv.includes('CNPJ')&&!/[\w.]+@[\w.]+\.[a-z]{2,}/i.test(priv),
   'privacy complete simple portuguese: collect/purpose/share/retention/rights/salon controller/platform operator, no invented company or email');
  const termos=await (await fetch(base+'/termos.html')).text();
  ok(termos.includes('Termos de uso')&&termos.includes('não cobra nada online')&&termos.includes('privacidade.html')
   &&termos.includes('Cancelar, remarcar, atraso e falta')
   &&termos.includes('responsável pela conta dela, pela senha')
   &&termos.includes('proibido spam')&&termos.includes('não é aceite de propaganda')
   &&termos.includes('sem o aceite necessário da cliente')
   &&termos.includes('só fornece o sistema')&&termos.includes('WhatsApp que aparece na página dele')
   &&termos.includes('Mensalidade do salão e bloqueio por falta de pagamento')
   &&termos.includes('bloquear o acesso da dona ao painel e a página do salão')
   &&termos.includes('até o pagamento ser regularizado')
   &&termos.includes('não fixam valor nem prazo')
   &&!termos.includes('CNPJ')&&!/[\w.]+@[\w.]+\.[a-z]{2,}/i.test(termos),
   'terms complete simple portuguese: booking/cancel/late/no-show/owner password/monthly fee block until paid/no online charging/no spam/no marketing without acceptance');
  // aceite visível: caixa desmarcada e obrigatória criando conta
  // (dona, cliente e Google) e agendando/fila, com links dos textos
  ok(authCli.includes('id="aceiteGoogle" type="checkbox"')
   &&authCli.includes('id="aceiteConta" type="checkbox"')
   &&authCli.includes('aceiteGoogle(event)')&&authCli.includes('&aceite=1')
   &&authCli.includes('aceite_termos')&&authCli.includes('legal-check'),
   'owner signup + google: visible unchecked acceptance checkbox');
  ok(salaoCli.includes('id="wAceiteGoogle" type="checkbox"')
   &&salaoCli.includes('id="pAceiteGoogle" type="checkbox"')
   &&salaoCli.includes('id="wAceiteConta" type="checkbox"')
   &&salaoCli.includes('id="aceiteAgendamento" type="checkbox"')
   &&salaoCli.includes('aceiteGoogleCliente')&&salaoCli.includes('&aceite=1')
   &&salaoCli.includes('aceite_termos')&&salaoCli.includes('não autoriza propaganda')
   &&cssCli.includes('.legal-check input')&&cssCli.includes('accent-color:var(--vinho)'),
   'client signup + google + booking/waitlist: visible unchecked acceptance checkbox');
  // servidor recusa sem aceite, mesmo chamando a API direto
  r=await req('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'sem-aceite@teste.com',password:'senha12345',aceite_termos:false})});
  ok(r.status===400&&/aceite/.test(r.body.error),'owner signup without acceptance refused');
  r=await req('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'Sem Aceite',email:'sem-aceite-cli@teste.com',password:'senha12345',phone:'41977770020',aceite_termos:false})});
  ok(r.status===400&&/aceite/.test(r.body.error),'client signup without acceptance refused');
  r=await req('/api/public/s/studio-teste/book',{method:'POST',body:JSON.stringify({service_id:svc,professional_id:prof,date,time:'18:00',client_name:'Sem Aceite',client_phone:'41977770021',aceite_termos:false})});
  ok(r.status===400&&/aceite/.test(r.body.error),'booking without acceptance refused');
  r=await req('/api/public/s/studio-teste/waitlist',{method:'POST',body:JSON.stringify({service_id:svc,desired_date:date,client_name:'Sem Aceite',client_phone:'41977770022',aceite_termos:false})});
  ok(r.status===400&&/aceite/.test(r.body.error),'waitlist without acceptance refused');
  // aceite do agendamento fica registrado com versão e data no painel,
  // mas não vaza no link público da cliente
  r=await req(`/api/salons/${sid}/appointments`,{headers:H});
  const comAceiteReg=r.body.find(a=>a.client_name==='Maria');
  ok(comAceiteReg&&comAceiteReg.terms_version==='2026-12-13'&&!!comAceiteReg.terms_accepted_at,
   'booking acceptance recorded with version and date');
  const headRes=await fetch(base+'/api/health');
  ok(headRes.headers.get('x-content-type-options')==='nosniff'&&/default-src 'self'/.test(headRes.headers.get('content-security-policy')||'')&&headRes.headers.get('cache-control')==='no-store'&&!headRes.headers.get('x-powered-by'),'security headers + api no-store');
  r=await req('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'Cliente Um',email:'cliente1@teste.com',password:'curta',phone:'41977770001'})});
  ok(r.status===400,'client weak password refused');
  r=await req('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'Cliente Um',email:'cliente1@teste.com',password:'senha12345',phone:'41977770001',birthday:birth})});
  ok(r.status===200&&r.body.token&&r.body.customer.email==='cliente1@teste.com'&&!('pass' in r.body.customer),'client signup, no hash leak');
  const tokCli=r.body.token,HCli={Authorization:'Bearer '+tokCli};
  r=await req('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'Outra',email:'cliente1@teste.com',password:'senha12345',phone:'41977770002'})});
  ok(r.status===400&&/Não foi possível/.test(r.body.error),'client duplicate email generic error');
  r=await req('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'Dona',email:'dona@teste.com',password:'senha12345',phone:'41977770003'})});
  ok(r.status===400,'owner email cannot become client account');
  r=await req('/api/cliente/entrar',{method:'POST',body:JSON.stringify({email:'cliente1@teste.com',password:'errada123'})});
  ok(r.status===401,'client wrong password refused');
  r=await req('/api/cliente/entrar',{method:'POST',body:JSON.stringify({email:'ninguem@teste.com',password:'senha12345'})});
  ok(r.status===401&&/incorretos/.test(r.body.error),'client unknown email same generic error');
  // limite de tentativas: 10 erradas, a 11ª trava mesmo com a senha certa
  for(let i=0;i<10;i++)await req('/api/cliente/entrar',{method:'POST',body:JSON.stringify({email:'trava@teste.com',password:'errada123'})});
  r=await req('/api/cliente/entrar',{method:'POST',body:JSON.stringify({email:'trava@teste.com',password:'senha12345'})});
  ok(r.status===429,'client login rate limit');
  // token da cliente não abre painel; token da dona não abre conta da cliente
  r=await req('/api/salons/mine',{headers:HCli});ok(r.status===401,'client token cannot open owner panel');
  r=await req('/api/salons',{method:'POST',headers:HCli,body:JSON.stringify({name:'Hack',slug:'hack'})});
  ok(r.status===401,'client token cannot create salon');
  // painel sem login / token de cliente / vencido / adulterado: nunca abre
  r=await req(`/api/salons/${sid}/panel?today=${date}`);ok(r.status===401,'panel without login refused');
  r=await req('/api/auth/me');ok(r.status===401,'owner me without login refused');
  r=await req('/api/salons/mine');ok(r.status===401,'mine without login refused');
  r=await req(`/api/salons/${sid}/panel?today=${date}`,{headers:HCli});ok(r.status===401,'client token cannot open panel data');
  const cryptoT=require('crypto');
  const forge=(payload,secret='test-secret')=>{const b=Buffer.from(JSON.stringify(payload)).toString('base64url');
   return b+'.'+cryptoT.createHmac('sha256',secret).update(b).digest('base64url');};
  const expiredTok=forge({id:1,exp:Date.now()-1000});
  r=await req('/api/auth/me',{headers:{Authorization:'Bearer '+expiredTok}});ok(r.status===401,'expired owner token refused');
  r=await req(`/api/salons/${sid}/panel?today=${date}`,{headers:{Authorization:'Bearer '+expiredTok}});ok(r.status===401,'expired owner token cannot open panel');
  const forgedTok=forge({id:1,exp:Date.now()+864e5},'segredo-errado');
  r=await req(`/api/salons/${sid}/panel?today=${date}`,{headers:{Authorization:'Bearer '+forgedTok}});ok(r.status===401,'tampered owner token cannot open panel');
  // token antigo sem versão de sessão não vale mais (sessão revogável)
  const semVersaoTok=forge({id:1,exp:Date.now()+864e5});
  r=await req('/api/auth/me',{headers:{Authorization:'Bearer '+semVersaoTok}});ok(r.status===401,'owner token without session version refused');
  // sessão da cliente encurtada para 7 dias
  const cliPayload=JSON.parse(Buffer.from(tokCli.split('.')[0],'base64url'));
  ok(cliPayload.exp-Date.now()>6.9*864e5&&cliPayload.exp-Date.now()<=7*864e5,'client session lasts 7 days, not 30');
  // senha gigante recusada no cadastro (dona e cliente), sem hash caro
  const senhaGigante='a'.repeat(129);
  r=await req('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'gigante@teste.com',password:senhaGigante})});
  ok(r.status===400,'owner password over 128 refused');
  r=await req('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'Gigante',email:'gigante-cli@teste.com',password:senhaGigante,phone:'41977770021'})});
  ok(r.status===400,'client password over 128 refused');
  // corpo grande fora de upload: 413 (limite pequeno na API comum)
  const bigBody=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({email:'dona@teste.com',password:'senha12345',lixo:'x'.repeat(300*1024)})});
  ok(bigBody.status===413,'oversized JSON outside upload routes refused 413');
  // foto/vídeo de serviço, pacote e fundo: mesma validação estrita
  r=await req(`/api/salons/${sid}/services`,{method:'POST',headers:H,body:JSON.stringify({name:'Foto Http',price:10,duration:30,photo_url:'http://exemplo.com/foto.jpg'})});
  ok(r.status===400,'service http photo refused');
  r=await req(`/api/salons/${sid}/services`,{method:'POST',headers:H,body:JSON.stringify({name:'Foto Alheia',price:10,duration:30,photo_url:'/uploads/999999/abcdef.jpg'})});
  ok(r.status===400,'service other salon upload photo refused');
  r=await req(`/api/salons/${sid}/packages`,{method:'POST',headers:H,body:JSON.stringify({name:'Pacote Http',price:10,duration:30,photo_url:'http://exemplo.com/foto.jpg',service_ids:[svc2]})});
  ok(r.status===400,'package http photo refused');
  r=await req(`/api/salons/${sid}/services/${svc2}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Esmaltação',price:32,duration:30,category:'Unhas',video_url:'http://exemplo.com/video.mp4',active:true})});
  ok(r.status===400,'service http video refused');
  r=await req(`/api/salons/${sid}/hero-videos`,{method:'POST',headers:H,body:JSON.stringify({url:'http://exemplo.com/fundo.mp4'})});
  ok(r.status===400,'hero http video url refused');
  // log de autenticação: evento registrado, sem senha e com e-mail mascarado
  await new Promise(r2=>setTimeout(r2,150));
  ok(serverLog.includes('"evento":"login_cliente_falha"')&&serverLog.includes('c***@teste.com')
   &&!serverLog.includes('errada123')&&!serverLog.includes('senha12345'),
   'auth events logged masked, no password in log');
  r=await req('/api/cliente/eu',{headers:H});ok(r.status===401,'owner token cannot open client account');
  r=await req('/api/cliente/eu');ok(r.status===401,'client account without login refused');
  // agendar logada liga à conta; visita continua agendando sem login
  r=await req('/api/public/s/studio-teste/book',{method:'POST',headers:HCli,body:JSON.stringify({service_id:svc2,professional_id:prof,date:date2,time:'15:00',client_name:'Cliente Um',client_phone:'41977770001',client_birthday:birth})});
  ok(r.status===200&&r.body.linked===true,'logged booking linked to account');const cliAppt=r.body;
  r=await req('/api/cliente/eu',{headers:HCli});
  ok(r.status===200&&r.body.customer.birthday===birth&&r.body.appointments.some(a=>a.id===cliAppt.id&&a.slug==='studio-teste'&&a.token===cliAppt.token),'account profile+appointments on any phone');
  r=await req('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'Cliente Dois',email:'cliente2@teste.com',password:'senha12345',phone:'41977770009'})});
  const tokCli2=r.body.token;
  r=await req('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'cliente2@teste.com',password:'senha12345'})});
  ok(r.status===400&&/Não foi possível/.test(r.body.error),'owner signup with client email refused, generic error');
  r=await req('/api/cliente/eu',{headers:{Authorization:'Bearer '+tokCli2}});
  ok(r.status===200&&r.body.appointments.length===0,'other client sees none of her appointments');
  // sair revoga a sessão da cliente no servidor: token antigo morre
  r=await req('/api/cliente/sair',{method:'POST',headers:{Authorization:'Bearer '+tokCli2},body:JSON.stringify({})});
  ok(r.status===200,'client logout ok');
  r=await req('/api/cliente/eu',{headers:{Authorization:'Bearer '+tokCli2}});
  ok(r.status===401,'client token revoked after logout');
  r=await req('/api/cliente/entrar',{method:'POST',body:JSON.stringify({email:'cliente2@teste.com',password:'senha12345'})});
  ok(r.status===200&&r.body.token!==tokCli2,'client logs in again after logout');
  // sair revoga a sessão da dona no servidor também
  r=await req('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'sair@teste.com',password:'senha12345'})});
  const tokSair=r.body.token;
  r=await req('/api/auth/me',{headers:{Authorization:'Bearer '+tokSair}});
  ok(r.status===200,'owner session alive before logout');
  r=await req('/api/auth/logout',{method:'POST',headers:{Authorization:'Bearer '+tokSair},body:JSON.stringify({})});
  ok(r.status===200,'owner logout ok');
  r=await req('/api/auth/me',{headers:{Authorization:'Bearer '+tokSair}});
  ok(r.status===401,'owner token revoked after logout');
  r=await req('/api/auth/login',{method:'POST',body:JSON.stringify({email:'sair@teste.com',password:'senha12345'})});
  ok(r.status===200,'owner logs in again after logout');
  r=await req(`/api/public/appointment/${cliAppt.id}?t=${cliAppt.token}`);
  ok(r.status===200&&!('customer_id' in r.body)&&!('client_name' in r.body)&&!('payment_status' in r.body),'public appointment link exposes minimum');
  // editar perfil da conta
  r=await req('/api/cliente/eu',{method:'PUT',headers:HCli,body:JSON.stringify({name:'Cliente Um Silva',phone:'41977770001',birthday:birth})});
  ok(r.status===200&&r.body.customer.name==='Cliente Um Silva','client updates own profile');
  // apagar a própria conta: senha errada não apaga; certa anonimiza
  r=await req('/api/cliente/eu',{method:'DELETE',headers:HCli,body:JSON.stringify({password:'errada123'})});
  ok(r.status===401,'delete account wrong password refused');
  r=await req('/api/cliente/eu',{method:'DELETE',headers:HCli,body:JSON.stringify({password:'senha12345'})});
  ok(r.status===200,'client deletes own account');
  r=await req('/api/cliente/eu',{headers:HCli});ok(r.status===401,'deleted account token dead');
  r=await req('/api/cliente/entrar',{method:'POST',body:JSON.stringify({email:'cliente1@teste.com',password:'senha12345'})});
  ok(r.status===401,'deleted account cannot login');
  r=await req(`/api/salons/${sid}/appointments`,{headers:H});
  const anon=r.body.find(a=>a.id===cliAppt.id);
  ok(anon&&anon.client_name==='Cliente excluída'&&anon.client_phone===''&&!anon.customer_id,'old appointment anonymized, report kept');

  // avaliações, cupons, vale-presente e fila de espera
  const d3=new Date(date2+'T12:00:00');d3.setDate(d3.getDate()+7);const date3=d3.toISOString().slice(0,10);
  const H2={Authorization:'Bearer '+tok2};
  r=await req(`/api/salons/${sid}/services/${svc}`,{method:'PUT',headers:H,body:JSON.stringify({name:'Manicure',price:45,duration:60,category:'Unhas',active:true})});
  ok(r.status===200,'reactivate manicure for promo tests');
  r=await req(`/api/salons/${sid}/coupons`,{method:'POST',headers:H2,body:JSON.stringify({code:'HACK1000',kind:'percent',value:10})});
  ok(r.status===403,'other owner cannot create coupon in salon');
  r=await req(`/api/salons/${sid}/coupons`,{method:'POST',headers:H,body:JSON.stringify({code:'bella100',kind:'percent',value:10,max_uses:1})});
  ok(r.status===200&&r.body.code==='BELLA100','owner creates percent coupon');const couponId=r.body.id;
  r=await req(`/api/salons/${sid}/coupons`,{method:'POST',headers:H,body:JSON.stringify({code:'BELLA100',kind:'percent',value:20})});
  ok(r.status===400,'duplicate coupon code refused');
  r=await req(`/api/salons/${sid}/coupons`,{method:'POST',headers:H,body:JSON.stringify({code:'VENCIDO1',kind:'fixed',value:5,expires_date:'2020-01-01'})});
  ok(r.status===200,'owner creates fixed coupon');
  r=await req(`/api/salons/${sid}/gift-vouchers`,{method:'POST',headers:H2,body:JSON.stringify({amount:100})});
  ok(r.status===403,'other owner cannot create voucher');
  r=await req(`/api/salons/${sid}/gift-vouchers`,{method:'POST',headers:H,body:JSON.stringify({amount:30,recipient_name:'Maria Presente',buyer_name:'Joana'})});
  ok(r.status===200&&r.body.balance_cents===3000&&/^VALE-[A-Z2-9]{10}$/.test(r.body.code),'owner creates gift voucher with long generated code');
  const voucher=r.body;
  r=await req(`/api/salons/${sid}/coupons`,{method:'POST',headers:H,body:JSON.stringify({code:'CURTO',kind:'percent',value:10})});
  ok(r.status===400&&/pelo menos 8/.test(r.body.error),'short manual coupon code refused');
  r=await req(`/api/salons/${sid}/gift-vouchers`,{method:'POST',headers:H,body:JSON.stringify({amount:10,code:'VALE1'})});
  ok(r.status===400&&/pelo menos 8/.test(r.body.error),'short manual voucher code refused');
  r=await req(`/api/salons/${sid}/coupons`,{method:'POST',headers:H,body:JSON.stringify({kind:'percent',value:5})});
  ok(r.status===200&&/^CUPOM-[A-Z2-9]{10}$/.test(r.body.code),'generated coupon code is long');
  r=await req('/api/public/s/studio-teste/validate-discount',{method:'POST',body:JSON.stringify({service_id:svc,date:date3,coupon_code:'BELLA100',voucher_code:voucher.code})});
  ok(r.status===200&&r.body.original_price_cents===4500&&r.body.coupon_discount_cents===450&&r.body.voucher_cents===3000&&r.body.final_cents===1050&&!('voucher_balance_after' in r.body),'validate coupon+voucher breakdown, no remaining balance revealed');
  r=await req('/api/public/s/studio-teste/validate-discount',{method:'POST',body:JSON.stringify({service_id:svc,date:date3,coupon_code:'VENCIDO1'})});
  ok(r.status===400&&/venceu/.test(r.body.error),'expired coupon refused with clear message');
  r=await req('/api/public/s/studio-teste/validate-discount',{method:'POST',body:JSON.stringify({service_id:svc,date:date3,voucher_code:'VALE-NAOEXISTE'})});
  ok(r.status===400&&/não encontrado/.test(r.body.error),'unknown voucher refused');
  r=await req('/api/public/s/studio-bella/validate-discount',{method:'POST',body:JSON.stringify({service_id:svc,date:date3,coupon_code:'BELLA100'})});
  ok(r.status===400,'coupon from another salon refused');
  r=await req('/api/public/s/studio-teste/book',{method:'POST',body:JSON.stringify({service_id:svc,professional_id:prof,date:date3,time:'09:00',client_name:'Maria Presente',client_phone:'41988887777',coupon_code:'bella100',voucher_code:voucher.code})});
  ok(r.status===200&&r.body.price_cents===1050&&r.body.discount_cents===3450,'booking with coupon+voucher final price');
  const discAppt=r.body;
  r=await req(`/api/salons/${sid}/panel?today=${date3}`,{headers:H});
  const discRow=r.body.appointments.find(a=>a.id===discAppt.id);
  ok(discRow&&discRow.price_cents===1050&&discRow.original_price_cents===4500&&discRow.coupon_code==='BELLA100'&&discRow.voucher_cents===3000,'discount recorded on appointment');
  ok(r.body.coupons.find(c=>c.id===couponId).used_count===1,'coupon use counted');
  ok(r.body.gift_vouchers.find(v=>v.id===voucher.id).balance_cents===0,'voucher balance spent');
  ok(r.body.reports.month.discount_cents>=3450||r.body.reports.next7.discount_cents>=3450,'discount in reports');
  r=await req('/api/public/s/studio-teste/validate-discount',{method:'POST',body:JSON.stringify({service_id:svc,date:date3,coupon_code:'BELLA100'})});
  ok(r.status===400&&/todo usado/.test(r.body.error),'exhausted coupon refused');
  // cancelar devolve cupom e saldo do vale
  r=await req(`/api/public/appointment/${discAppt.id}/cancel`,{method:'POST',body:JSON.stringify({token:discAppt.token})});
  ok(r.status===200,'cancel discounted booking');
  r=await req(`/api/salons/${sid}/panel?today=${date3}`,{headers:H});
  ok(r.body.coupons.find(c=>c.id===couponId).used_count===0,'cancel returns coupon use');
  const vAfter=r.body.gift_vouchers.find(v=>v.id===voucher.id);
  ok(vAfter.balance_cents===3000&&vAfter.uses.some(u=>u.reversed===1),'cancel returns voucher balance, use marked reversed');
  // vale parcial: sobra saldo guardado
  r=await req(`/api/salons/${sid}/gift-vouchers`,{method:'POST',headers:H,body:JSON.stringify({amount:100,code:'VALE1000'})});
  const voucher2=r.body;
  r=await req('/api/public/s/studio-teste/book',{method:'POST',body:JSON.stringify({service_id:svc,professional_id:prof,date:date3,time:'10:00',client_name:'Presenteada',client_phone:'41988886666',voucher_code:'VALE1000'})});
  ok(r.status===200&&r.body.price_cents===0&&r.body.voucher_balance_after===5500,'voucher covers all, balance remains');
  const revAppt=r.body;
  // avaliação: só depois de concluído, uma vez
  r=await req(`/api/public/appointment/${revAppt.id}/review`,{method:'POST',body:JSON.stringify({token:revAppt.token,rating:5,comment:'Amei!'})});
  ok(r.status===400&&/concluído/.test(r.body.error),'review before completion refused');
  r=await req(`/api/salons/${sid}/appointments/${revAppt.id}/status`,{method:'POST',headers:H,body:JSON.stringify({status:'concluido'})});
  ok(r.status===200,'owner completes appointment');
  r=await req(`/api/public/appointment/${revAppt.id}?t=${revAppt.token}`);
  ok(r.body.can_review===true&&!r.body.review,'completed appointment can review');
  r=await req(`/api/public/appointment/${revAppt.id}/review`,{method:'POST',body:JSON.stringify({token:'errado',rating:5})});
  ok(r.status===403,'review wrong token refused');
  r=await req(`/api/public/appointment/${revAppt.id}/review`,{method:'POST',body:JSON.stringify({token:revAppt.token,rating:5,comment:'Amei, super capricho!'})});
  ok(r.status===200,'client reviews 5 stars with comment');
  r=await req(`/api/public/appointment/${revAppt.id}/review`,{method:'POST',body:JSON.stringify({token:revAppt.token,rating:1})});
  ok(r.status===400&&/já avaliou/.test(r.body.error),'second review refused');
  r=await req('/api/public/s/studio-teste');
  ok(r.body.reviews.count===1&&r.body.reviews.average===5&&r.body.reviews.reviews[0].comment.includes('capricho')&&r.body.reviews.reviews[0].display_name==='Presenteada','public salon shows real review + average');
  r=await req(`/api/salons/${sid}/panel?today=${date3}`,{headers:H});
  ok(r.body.reviews.count===1&&r.body.gift_vouchers.find(v=>v.id===voucher2.id).balance_cents===5500,'panel reviews + voucher balance kept');
  // apagar conta anonimiza a avaliação dela (nome e comentário somem)
  r=await req('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'Avalia Dora',email:'avalia@teste.com',password:'senha12345',phone:'41988884444'})});
  const HAv={Authorization:'Bearer '+r.body.token};
  r=await req('/api/public/s/studio-teste/book',{method:'POST',headers:HAv,body:JSON.stringify({service_id:svc,professional_id:prof,date:date3,time:'11:00',client_name:'Avalia Dora',client_phone:'41988884444'})});
  const avAppt=r.body;ok(r.status===200&&r.body.linked===true,'reviewer booking linked to account');
  r=await req(`/api/salons/${sid}/appointments/${avAppt.id}/status`,{method:'POST',headers:H,body:JSON.stringify({status:'concluido'})});
  r=await req(`/api/public/appointment/${avAppt.id}/review`,{method:'POST',body:JSON.stringify({token:avAppt.token,rating:4,comment:'Sou a Avalia, meu whats é 41988884444'})});
  ok(r.status===200,'linked client reviews with identifying comment');
  r=await req('/api/public/s/studio-teste');
  ok(r.body.reviews.reviews.some(x=>x.display_name==='Avalia D.'),'review shows first name before deletion');
  r=await req('/api/cliente/eu',{method:'DELETE',headers:HAv,body:JSON.stringify({password:'senha12345'})});
  ok(r.status===200,'reviewer deletes own account');
  r=await req('/api/public/s/studio-teste');
  const anonRev=r.body.reviews.reviews.find(x=>x.rating===4);
  ok(r.body.reviews.count===2&&anonRev&&anonRev.display_name==='Cliente'&&anonRev.comment===''
   &&!JSON.stringify(r.body.reviews).includes('Avalia')&&!JSON.stringify(r.body.reviews).includes('41988884444'),
   'review anonymized on account deletion: name+comment gone, rating kept');
  // link do agendamento expira 7 dias depois do atendimento
  r=await req(`/api/salons/${sid}/appointments`,{method:'POST',headers:H,body:JSON.stringify({service_id:svc2,professional_id:prof,date:past(30),time:'15:00',client_name:'Link Velho',client_phone:'41988883333'})});
  ok(r.status===200,'old manual booking for expired link test');const oldApptId=r.body.id;
  r=await req(`/api/salons/${sid}/appointments?all=1`,{headers:H});
  const oldRow=r.body.find(a=>a.id===oldApptId);
  r=await req(`/api/public/appointment/${oldApptId}?t=${oldRow.cancel_token}`);
  ok(r.status===403&&/expirou/.test(r.body.error),'appointment link expired after attendance + 7 days');
  r=await req(`/api/public/appointment/${oldApptId}/cancel`,{method:'POST',body:JSON.stringify({token:oldRow.cancel_token})});
  ok(r.status===403,'expired link cannot cancel');
  // fila de espera
  r=await req('/api/public/s/studio-teste/waitlist',{method:'POST',body:JSON.stringify({service_id:svc,desired_date:date3,preferred_time:'09:00',client_name:'Esperando Um',client_phone:'41988885555'})});
  ok(r.status===200&&r.body.position===1,'client joins waitlist');
  const waitId=r.body.id;
  r=await req('/api/public/s/studio-teste/waitlist',{method:'POST',body:JSON.stringify({service_id:svc,desired_date:date3,client_name:'Esperando Um',client_phone:'41988885555'})});
  ok(r.status===200&&r.body.already===true,'duplicate waitlist entry not duplicated');
  r=await req('/api/public/s/studio-teste/waitlist',{method:'POST',body:JSON.stringify({service_id:svc,desired_date:'2020-01-01',client_name:'Passado',client_phone:'41988884444'})});
  ok(r.status===400,'waitlist past date refused');
  r=await req(`/api/salons/${sid}/panel?today=${date3}`,{headers:H});
  ok(r.body.waitlist.length===1&&r.body.waitlist[0].client_name==='Esperando Um','panel sees waitlist');
  r=await req(`/api/salons/${sid}/waitlist/${waitId}/status`,{method:'POST',headers:H2,body:JSON.stringify({status:'chamada'})});
  ok(r.status===403,'other owner cannot touch waitlist');
  r=await req(`/api/salons/${sid}/waitlist/${waitId}/status`,{method:'POST',headers:H,body:JSON.stringify({status:'chamada'})});
  ok(r.status===200,'owner marks waitlist contacted');
  r=await req(`/api/salons/${sid}/panel?today=${date3}`,{headers:H});
  ok(r.body.waitlist[0].status==='chamada'&&r.body.waitlist[0].contacted_at,'contacted recorded, no fake auto-send');
  r=await req(`/api/salons/${sid}/waitlist/${waitId}/status`,{method:'POST',headers:H,body:JSON.stringify({status:'agendou'})});
  r=await req(`/api/salons/${sid}/panel?today=${date3}`,{headers:H});
  ok(r.body.waitlist.length===0,'booked waitlist client leaves queue');
  const salaoPromo=await (await fetch(base+'/salao.html?r=studio-teste')).text();
  ok(salaoPromo.includes('reviewsHtml')&&salaoPromo.includes('couponCode')&&salaoPromo.includes('voucherCode')&&salaoPromo.includes('joinWaitlist')&&salaoPromo.includes('checkDiscount'),'salon page: reviews, coupon/voucher, waitlist ui');
  const dashPromo=await (await fetch(base+'/dashboard.html')).text();
  ok(dashPromo.includes('couponsHtml')&&dashPromo.includes('vouchersHtml')&&dashPromo.includes('waitlistHtml')&&dashPromo.includes('reviewsDashHtml'),'dashboard: coupons, vouchers, waitlist, reviews ui');
  // área de Serviços minimizável: cada bloco abre/minimiza pelo título,
  // tela abre limpa e a escolha fica guardada no aparelho por salão
  const cssMin=await (await fetch(base+'/style.css')).text();
  ok(['servicos','pacotes','profissionais','horarios','folgas','cupons','vale-presente']
   .every(k=>dashPromo.includes(`secaoHtml('${k}'`)),'servicos area: all 7 blocks minimizable');
  ok(dashPromo.includes('toggleSecao')&&dashPromo.includes('ba_servicos_minimizados_')
   &&dashPromo.includes('aria-expanded')&&dashPromo.includes('min-seta')
   &&dashPromo.includes("minState(area)[key]!==false"),'minimize: title toggle, arrow, stored on device, clean by default');
  // área Perfil minimizável igual à de Serviços: visual, vídeos de fundo,
  // link, relatórios, administração, criar salão e sua conta
  ok(['perfil-visual','perfil-videos','perfil-link','perfil-relatorios',
    'perfil-administracao','perfil-criar-salao','perfil-conta']
   .every(k=>dashPromo.includes(`secaoHtml('${k}'`)),'perfil area: all 7 blocks minimizable');
  ok(dashPromo.includes('ba_perfil_minimizados_')&&dashPromo.includes("data-area=")
   &&dashPromo.includes("!!flashMsg,'perfil'")&&dashPromo.includes("!salon,'perfil'")
   &&dashPromo.includes('de 6 vídeo(s) no topo da página')
   &&dashPromo.includes('Toque no título de cada bloco para abrir ou minimizar'),
   'perfil minimize: own storage per salon, flash/no-salon opens alone, summaries');
  ok(cssMin.includes('.min-section.minimizada .min-body')&&cssMin.includes('.min-section.minimizada .min-body{display:none}')&&!cssMin.includes('transition:grid-template-rows')
   &&cssMin.includes('.min-seta')&&cssMin.includes('rotate(180deg)'),'minimize css: smooth height, chevron rotates, rounded');
  // compartilhar o link do salão: botão no Início e no Perfil, compartilhamento
  // nativo do celular, copiar (com jeito antigo de reserva) e WhatsApp
  ok(dashPromo.includes('${linkHtml()}')&&dashPromo.includes('linkInnerHtml(),false')
   &&dashPromo.includes('Compartilhar meu link')&&dashPromo.includes('shareSalonLink()')
   &&dashPromo.includes('navigator.share')&&dashPromo.includes('navigator.canShare')
   &&dashPromo.includes("e.name==='AbortError'"),'share link: native share in inicio+perfil, cancel does not copy');
  ok(dashPromo.includes('copySalonLink(this)')&&dashPromo.includes('navigator.clipboard.writeText')
   &&dashPromo.includes("document.execCommand('copy')")
   &&dashPromo.includes('Link copiado — cole na bio do Instagram')
   &&dashPromo.includes('https://wa.me/?text=')&&dashPromo.includes('Mandar no WhatsApp')
   &&dashPromo.includes('Agende seu horário no'),'share link: copy fallback + toast + whatsapp ready text');
  ok(cssMin.includes('.share-panel')&&cssMin.includes('.share-link')
   &&cssMin.includes('border-radius:var(--r-pill)')&&cssMin.includes('.share-actions'),
   'share link css: cream/wine, rounded, actions grid');
  const meuPromo=await (await fetch(base+'/meu-agendamento.html')).text();
  ok(meuPromo.includes('starPick')&&meuPromo.includes('sendReview'),'my appointment star review ui');
  // ajuda/assistente no painel: botão flutuante só para dona logada
  // (confirmada pelo servidor), chat creme/vinho, perguntas rápidas,
  // palavras-chave sem acento/caixa e limites atuais honestos
  ok(dashPromo.includes('💬 Ajuda / Assistente')&&dashPromo.includes('id="helpFab"')
   &&dashPromo.includes('aria-expanded="false"')&&dashPromo.includes('aria-controls="helpPanel"')
   &&dashPromo.includes("fetch('/api/auth/me'")&&dashPromo.includes('fab.hidden=false')
   &&dashPromo.includes('não acessa os dados do seu salão'),
   'help: floating button, only server-confirmed owner, generic no salon data');
  ok(['Como cadastrar um serviço?','Como colocar foto ou vídeo?','Cupom e vale-presente',
    'Como compartilhar meu link?','Como funciona a fila de espera?','Fluxo de caixa e comanda',
    'Aniversariantes e clientes sumidas','Folga e horários','Esqueci minha senha']
   .every(q=>dashPromo.includes(q))&&dashPromo.includes('quick:true'),
   'help: the 9 quick questions');
  ok(dashPromo.includes("normalize('NFD')")&&dashPromo.includes('findTopic')
   &&dashPromo.includes('Ainda não sei responder isso por aqui')
   &&dashPromo.includes('ainda não há cobrança online')
   &&dashPromo.includes('WhatsApp ainda não é automático')
   &&dashPromo.includes('não há recuperação de senha por e-mail')
   &&dashPromo.includes('Nunca passe sua senha em chat'),
   'help: accent/case-insensitive keywords, unknown honest, current limits honest');
  ok(dashPromo.includes('Quero um assistente pessoal ↗')
   &&dashPromo.includes('href="https://muse.ai" target="_blank" rel="noopener noreferrer"')
   &&dashPromo.includes('conta, separada do Bella Agenda'),
   'help: personal assistant button, new tab, separate account');
  ok(cssMin.includes('.help-fab')&&cssMin.includes('.help-panel')
   &&cssMin.includes('.help-msg.assistant')&&cssMin.includes('.help-msg.user')
   &&cssMin.includes('border-radius:var(--r-xl)')&&cssMin.includes('.help-quick-list button'),
   'help css: cream/wine rounded chat above bottom bar');

  // ---- login com Google: segunda instância, variáveis falsas e
  // Google mockado em 127.0.0.1 (nenhuma chamada ao Google real) ----
  const perfis={
   'dona-existente':{sub:'sub-dona',email:'dona-google@teste.com',email_verified:true,name:'Dona Google'},
   'dona-nova':{sub:'sub-dona2',email:'nova-dona@teste.com',email_verified:true,name:'Nova Dona'},
   'cliente-existente':{sub:'sub-cli',email:'cliente-google@teste.com',email_verified:true,name:'Cliente Google'},
   'cliente-nova':{sub:'sub-cli2',email:'nova-cliente@teste.com',email_verified:true,name:'Nova Cliente'},
   'cliente-dona':{sub:'sub-dona',email:'dona-google@teste.com',email_verified:true,name:'Dona Google'},
   'nao-verificado':{sub:'sub-x',email:'x@teste.com',email_verified:false,name:'X'},
   'dona-email-cliente':{sub:'sub-novo',email:'cliente-google@teste.com',email_verified:true,name:'Cliente Google'},
   'admin-google':{sub:'sub-admin',email:'dona-google@teste.com',email_verified:true,name:'Dona Google'},
   'dona-impostor':{sub:'sub-impostora',email:'impostora@teste.com',email_verified:true,name:'Dona Real'},
   'cliente-impostor':{sub:'sub-cli-impostora',email:'cliente-impostora@teste.com',email_verified:true,name:'Cliente Real'}};
  let ultimaTroca=null;
  const mockGoogle=http.createServer((rq,rs)=>{
   let corpo='';rq.on('data',c=>corpo+=c);rq.on('end',()=>{
    rs.setHeader('Content-Type','application/json');
    if(rq.url==='/token'){
     ultimaTroca=new URLSearchParams(corpo);
     const code=ultimaTroca.get('code');
     if(!perfis[code]){rs.statusCode=400;return rs.end('{}');}
     return rs.end(JSON.stringify({access_token:'at-'+code,token_type:'Bearer'}));}
    if(rq.url==='/userinfo'){
     const code=String(rq.headers.authorization||'').replace('Bearer at-','');
     if(!perfis[code]){rs.statusCode=401;return rs.end('{}');}
     return rs.end(JSON.stringify(perfis[code]));}
    rs.statusCode=404;rs.end('{}');});});
  await new Promise(r=>mockGoogle.listen(0,'127.0.0.1',r));
  const mockPort=mockGoogle.address().port;
  const db2=path.join(os.tmpdir(),'bella-test-google-'+Date.now()+'.db');
  const PORT2=3480,base2=`http://127.0.0.1:${PORT2}`;
  const srv2=spawn('node',['server.js'],{cwd:__dirname,stdio:'ignore',env:{...process.env,
   PORT:PORT2,DB_PATH:db2,SESSION_SECRET:'test-secret-2',ADMIN_EMAIL:'dona-google@teste.com',
   GOOGLE_CLIENT_ID:'cliente-falso.apps.googleusercontent.com',
   GOOGLE_CLIENT_SECRET:'segredo-falso',
   GOOGLE_TOKEN_URL:`http://127.0.0.1:${mockPort}/token`,
   GOOGLE_USERINFO_URL:`http://127.0.0.1:${mockPort}/userinfo`}});
  const req2=async(p,opt={})=>{opt=comAceite(p,opt);const rr=await fetch(base2+p,{...opt,headers:{'Content-Type':'application/json',...(opt.headers||{})}});
   return{status:rr.status,body:await rr.json().catch(()=>({}))};};
  try{
   for(let i=0;i<50;i++){try{const rr=await fetch(base2+'/api/health');if(rr.ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
   r=await req2('/api/auth/opcoes');ok(r.body.google===true,'google on with env vars');
   const iniSemAceite=await fetch(base2+'/api/auth/google?para=dona',{redirect:'manual'});
   ok((iniSemAceite.headers.get('location')||'').includes('google_erro=aceite'),
    'google start without visible acceptance refused');
   // A1: e-mail do admin não cadastra por senha (dona nem cliente);
   // a conta admin só nasce pelo Google verificado, mais abaixo
   r=await req2('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'dona-google@teste.com',password:'senha12345'})});
   ok(r.status===400&&!r.body.token,'admin email password signup blocked before account exists');
   r=await req2('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'Admin',email:'dona-google@teste.com',password:'senha12345',phone:'41977770010'})});
   ok(r.status===400&&!r.body.token,'admin email cannot become client account by password');
   let idDonaOrig=null;
   // cliente que já existe para vincular pelo e-mail
   r=await req2('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'Cliente Google',email:'cliente-google@teste.com',password:'senha12345',phone:'41977770011'})});
   const idCliOrig=r.body.customer.id,tokCliOrig=r.body.token;
   ok(r.body.customer.has_password===true,'password customer has_password true');
   const fluxoGoogle=async(para,code,salao)=>{
    const ini=await fetch(base2+'/api/auth/google?para='+para+(salao?'&salao='+salao:'')+'&aceite=1',{redirect:'manual'});
    const loc=ini.headers.get('location')||'',cookie=(ini.headers.get('set-cookie')||'').split(';')[0];
    const state=new URL(loc).searchParams.get('state');
    const volta=await fetch(base2+'/api/auth/google/callback?code='+code+'&state='+encodeURIComponent(state),
     {redirect:'manual',headers:{Cookie:cookie}});
    const destino=volta.headers.get('location')||'';
    return{ini,loc,cookie,state,volta,destino,
     frag:new URLSearchParams(destino.split('#')[1]||'')};}
   const iniDona=await fetch(base2+'/api/auth/google?para=dona&aceite=1',{redirect:'manual'});
   const locDona=new URL(iniDona.headers.get('location'));
   ok(iniDona.status===302&&locDona.origin+locDona.pathname==='https://accounts.google.com/o/oauth2/v2/auth'
    &&locDona.searchParams.get('client_id')==='cliente-falso.apps.googleusercontent.com'
    &&locDona.searchParams.get('redirect_uri')===base2+'/api/auth/google/callback'
    &&locDona.searchParams.get('scope')==='openid email profile'
    &&locDona.searchParams.get('code_challenge_method')==='S256'
    &&!!locDona.searchParams.get('code_challenge')&&!!locDona.searchParams.get('state')
    &&!iniDona.headers.get('location').includes('segredo-falso'),
    'google start: auth url, pkce, state, no secret in browser');
   ok(/ba_google_nonce=/.test(iniDona.headers.get('set-cookie')||'')
    &&/HttpOnly/.test(iniDona.headers.get('set-cookie'))&&/SameSite=Lax/.test(iniDona.headers.get('set-cookie')),
    'google start: nonce cookie httponly samesite=lax');
   // state adulterado e cookie de outro navegador: recusados
   let f=await fluxoGoogle('dona','dona-existente');
   const voltaRuim=await fetch(base2+'/api/auth/google/callback?code=dona-existente&state='+encodeURIComponent(f.state+'x'),
    {redirect:'manual',headers:{Cookie:f.cookie}});
   ok((voltaRuim.headers.get('location')||'').includes('google_erro=falhou'),'google tampered state refused');
   f=await fluxoGoogle('dona','dona-existente');
   const voltaSemCookie=await fetch(base2+'/api/auth/google/callback?code=dona-existente&state='+encodeURIComponent(f.state),
    {redirect:'manual'});
   ok((voltaSemCookie.headers.get('location')||'').includes('google_erro=falhou'),'google callback without browser cookie refused (login csrf)');
   // cancelou no Google
   const iniCanc=await fetch(base2+'/api/auth/google?para=cliente&salao=studio-bella&aceite=1',{redirect:'manual'});
   const stCanc=new URL(iniCanc.headers.get('location')).searchParams.get('state');
   const voltaCanc=await fetch(base2+'/api/auth/google/callback?error=access_denied&state='+encodeURIComponent(stCanc),
    {redirect:'manual',headers:{Cookie:(iniCanc.headers.get('set-cookie')||'').split(';')[0]}});
   ok((voltaCanc.headers.get('location')||'').startsWith('/salao.html?r=studio-bella#')
    &&(voltaCanc.headers.get('location')||'').includes('google_erro=cancelado'),'google cancel returns to salon with friendly error');
   // A1: conta admin nasce pelo Google verificado (senha foi travada)
   f=await fluxoGoogle('dona','dona-existente');
   ok(f.destino.startsWith('/auth.html#')&&f.frag.get('google_tipo')==='dona'&&!!f.frag.get('google_token')
    &&!f.destino.includes('segredo-falso'),'google admin: token fragment back to entry');
   r=await req2('/api/auth/me',{headers:{Authorization:'Bearer '+f.frag.get('google_token')}});
   idDonaOrig=r.body.id;
   ok(r.body.email==='dona-google@teste.com'&&r.body.role==='admin','google verified ADMIN_EMAIL creates admin account');
   r=await req2('/api/auth/login',{method:'POST',body:JSON.stringify({email:'dona-google@teste.com',password:'senha12345'})});
   ok(r.status===401,'google-created admin has no password login');
   const replay=await fetch(base2+'/api/auth/google/callback?code=dona-existente&state='+encodeURIComponent(f.state),
    {redirect:'manual',headers:{Cookie:f.cookie}});
   ok((replay.headers.get('location')||'').includes('google_erro=falhou')
    &&!(replay.headers.get('location')||'').includes('google_token'),'google state single-use: replay refused');
   ok(ultimaTroca&&ultimaTroca.get('client_secret')==='segredo-falso'
    &&!!ultimaTroca.get('code_verifier')&&ultimaTroca.get('grant_type')==='authorization_code'
    &&ultimaTroca.get('redirect_uri')===base2+'/api/auth/google/callback',
    'google token exchange: secret+pkce verifier server-side only');
   // dona nova pelo Google: cria sem senha, repetir não duplica
   f=await fluxoGoogle('dona','dona-nova');
   r=await req2('/api/auth/me',{headers:{Authorization:'Bearer '+f.frag.get('google_token')}});
   const idNovaDona=r.body.id;
   ok(r.body.email==='nova-dona@teste.com'&&r.body.role==='owner','google owner new: account created');
   f=await fluxoGoogle('dona','dona-nova');
   r=await req2('/api/auth/me',{headers:{Authorization:'Bearer '+f.frag.get('google_token')}});
   ok(r.body.id===idNovaDona,'google owner again: no duplicate');
   r=await req2('/api/auth/login',{method:'POST',body:JSON.stringify({email:'nova-dona@teste.com',password:'senha12345'})});
   ok(r.status===401,'google-only owner cannot password-login');
   // cliente que já existe pelo e-mail: mesma conta
   f=await fluxoGoogle('cliente','cliente-existente','studio-bella');
   ok(f.destino.startsWith('/salao.html?r=studio-bella#')&&f.frag.get('google_tipo')==='cliente',
    'google client existing: back to salon as client');
   r=await req2('/api/cliente/eu',{headers:{Authorization:'Bearer '+f.frag.get('google_token')}});
   ok(r.body.customer.id===idCliOrig&&r.body.customer.has_password===false,'google client existing: same account, old password invalidated');
   r=await req2('/api/cliente/eu',{headers:{Authorization:'Bearer '+tokCliOrig}});
   ok(r.status===401,'client session before google link revoked');
   r=await req2('/api/cliente/entrar',{method:'POST',body:JSON.stringify({email:'cliente-google@teste.com',password:'senha12345'})});
   ok(r.status===401,'client old password no longer logs in after google link');
   // cliente nova pelo Google: cria sem senha/whatsapp, apaga sem senha
   f=await fluxoGoogle('cliente','cliente-nova','studio-bella');
   const tokNovaCli=f.frag.get('google_token');
   r=await req2('/api/cliente/eu',{headers:{Authorization:'Bearer '+tokNovaCli}});
   ok(r.body.customer.email==='nova-cliente@teste.com'&&r.body.customer.name==='Nova Cliente'
    &&r.body.customer.has_password===false,'google client new: created from profile, no password');
   r=await req2('/api/salons/mine',{headers:{Authorization:'Bearer '+tokNovaCli}});
   ok(r.status===401,'google client token cannot open owner panel');
   r=await req2('/api/cliente/entrar',{method:'POST',body:JSON.stringify({email:'nova-cliente@teste.com',password:'senha12345'})});
   ok(r.status===401,'google-only client cannot password-login');
   r=await req2('/api/cliente/eu',{method:'DELETE',headers:{Authorization:'Bearer '+tokNovaCli},body:JSON.stringify({})});
   ok(r.status===200,'google-only client deletes own account without password');
   r=await req2('/api/cliente/eu',{headers:{Authorization:'Bearer '+tokNovaCli}});
   ok(r.status===401,'deleted google client session dead');
   // e-mail de dona nas boas-vindas: entra na conta de dona, sem virar cliente
   f=await fluxoGoogle('cliente','cliente-dona','studio-bella');
   ok(f.frag.get('google_tipo')==='dona','google owner email in client welcome: owner account, no client duplicate');
   r=await req2('/api/cliente/eu',{headers:{Authorization:'Bearer '+f.frag.get('google_token')}});
   ok(r.status===401,'google owner token cannot open client account');
   r=await req2('/api/auth/me',{headers:{Authorization:'Bearer '+f.frag.get('google_token')}});
   ok(r.body.id===idDonaOrig,'google owner email in client welcome: same owner id');
   // dona pelo Google com e-mail que já é de cliente: recusado, sem criar dona
   f=await fluxoGoogle('dona','dona-email-cliente');
   ok(f.frag.get('google_erro')==='falhou'&&!f.frag.get('google_token'),'google owner signup with client email refused');
   r=await req2('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'cliente-google@teste.com',password:'senha12345'})});
   ok(r.status===400,'owner password signup with client email refused (google instance)');
   f=await fluxoGoogle('cliente','cliente-existente','studio-bella');
   r=await req2('/api/cliente/eu',{headers:{Authorization:'Bearer '+f.frag.get('google_token')}});
   ok(r.status===200&&r.body.customer.id===idCliOrig,'client account untouched after refused owner signups, google login still works');
   // A2 pré-sequestro dona: impostora cadastra o e-mail com senha, a
   // dona real entra pelo Google verificado e a impostora perde tudo
   r=await req2('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'impostora@teste.com',password:'senha-impostora'})});
   const tokImpostora=r.body.token;
   r=await req2('/api/auth/me',{headers:{Authorization:'Bearer '+tokImpostora}});
   const idImpostora=r.body.id;
   ok(r.status===200,'impostor password account exists before google link');
   f=await fluxoGoogle('dona','dona-impostor');
   r=await req2('/api/auth/me',{headers:{Authorization:'Bearer '+f.frag.get('google_token')}});
   ok(r.body.id===idImpostora&&r.body.email==='impostora@teste.com','real owner google login lands on same account');
   r=await req2('/api/auth/me',{headers:{Authorization:'Bearer '+tokImpostora}});
   ok(r.status===401,'impostor owner session revoked on google link');
   r=await req2('/api/auth/login',{method:'POST',body:JSON.stringify({email:'impostora@teste.com',password:'senha-impostora'})});
   ok(r.status===401,'impostor owner password invalidated on google link');
   // A2 pré-sequestro cliente: mesmo desenho
   r=await req2('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'Impostora',email:'cliente-impostora@teste.com',password:'senha-impostora',phone:'41977770013'})});
   const tokCliImpostora=r.body.token,idCliImpostora=r.body.customer.id;
   f=await fluxoGoogle('cliente','cliente-impostor','studio-bella');
   r=await req2('/api/cliente/eu',{headers:{Authorization:'Bearer '+f.frag.get('google_token')}});
   ok(r.body.customer.id===idCliImpostora&&r.body.customer.has_password===false,'real client google login, impostor password gone');
   r=await req2('/api/cliente/eu',{headers:{Authorization:'Bearer '+tokCliImpostora}});
   ok(r.status===401,'impostor client session revoked on google link');
   r=await req2('/api/cliente/entrar',{method:'POST',body:JSON.stringify({email:'cliente-impostora@teste.com',password:'senha-impostora'})});
   ok(r.status===401,'impostor client password invalidated on google link');
   // e-mail não verificado: não entra nem cria conta
   f=await fluxoGoogle('cliente','nao-verificado','studio-bella');
   ok(f.frag.get('google_erro')==='falhou'&&!f.frag.get('google_token'),'google unverified email refused');
   r=await req2('/api/cliente/cadastro',{method:'POST',body:JSON.stringify({name:'X',email:'x@teste.com',password:'senha12345',phone:'41977770012'})});
   ok(r.status===200,'unverified google created nothing');
  }finally{srv2.kill();mockGoogle.close();try{fs.unlinkSync(db2);}catch{}}

  // ---- admin só ADMIN_EMAIL: banco antigo com admin indevido ----
  const {DatabaseSync}=require('node:sqlite');
  const db3=path.join(os.tmpdir(),'bella-test-admin-'+Date.now()+'.db');
  const seedDb3=new DatabaseSync(db3);
  seedDb3.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,pass TEXT NOT NULL,role TEXT DEFAULT 'owner',created TEXT DEFAULT (datetime('now')));
   INSERT INTO users(id,email,pass,role) VALUES(1,'chefe@teste.com','','owner'),(2,'invasor@teste.com','','admin'),(3,'outra-admin@teste.com','','admin');`);
  seedDb3.close();
  const PORT3=3481,base3=`http://127.0.0.1:${PORT3}`;
  const srv3=spawn('node',['server.js'],{cwd:__dirname,stdio:'ignore',env:{...process.env,
   PORT:PORT3,DB_PATH:db3,SESSION_SECRET:'test-secret-3',ADMIN_EMAIL:'Chefe@Teste.com',
   GOOGLE_CLIENT_ID:'',GOOGLE_CLIENT_SECRET:''}});
  const req3=async(p,opt={})=>{opt=comAceite(p,opt);const rr=await fetch(base3+p,{...opt,headers:{'Content-Type':'application/json',...(opt.headers||{})}});
   return{status:rr.status,body:await rr.json().catch(()=>({}))};};
  try{
   for(let i=0;i<50;i++){try{const rr=await fetch(base3+'/api/health');if(rr.ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
   const tokFor=(id)=>{const b=Buffer.from(JSON.stringify({id,sv:0,exp:Date.now()+864e5})).toString('base64url');
    return b+'.'+cryptoT.createHmac('sha256','test-secret-3').update(b).digest('base64url');};
   r=await req3('/api/auth/me',{headers:{Authorization:'Bearer '+tokFor(1)}});
   ok(r.body.role==='admin','startup promotes ADMIN_EMAIL account to admin');
   r=await req3('/api/admin/salons',{headers:{Authorization:'Bearer '+tokFor(1)}});
   ok(r.status===200,'promoted admin opens admin area');
   for(const id of [2,3]){
    r=await req3('/api/auth/me',{headers:{Authorization:'Bearer '+tokFor(id)}});
    const papel=r.body.role;
    r=await req3('/api/admin/salons',{headers:{Authorization:'Bearer '+tokFor(id)}});
    ok(papel==='owner'&&r.status===403,'startup demotes improper admin id '+id+', admin area refused');}
   r=await req3('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'chefe@teste.com',password:'senha12345'})});
   ok(r.status===400&&!r.body.token,'admin email password signup blocked (admin instance)');
   r=await req3('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'primeiro@teste.com',password:'senha12345'})});
   ok(r.status===200&&r.body.role==='owner','new signup is owner, never admin by order');
   r=await req3('/api/admin/salons',{headers:{Authorization:'Bearer '+r.body.token}});
   ok(r.status===403,'new owner cannot open admin area');
  }finally{srv3.kill();try{fs.unlinkSync(db3);}catch{}}

  // ---- cota de upload por salão + segredo forte em produção ----
  const db4=path.join(os.tmpdir(),'bella-test-quota-'+Date.now()+'.db');
  // conta admin pré-existente semeada (cadastro por senha dela é travado)
  const seedDb4=new DatabaseSync(db4);
  seedDb4.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,pass TEXT NOT NULL,role TEXT DEFAULT 'owner',created TEXT DEFAULT (datetime('now')));`);
  seedDb4.prepare('INSERT INTO users(email,pass,role) VALUES(?,?,?)')
   .run('admin4@teste.com',require('bcryptjs').hashSync('senha12345',10),'owner');
  seedDb4.close();
  const up4=path.join(os.tmpdir(),'bella-test-uploads-'+Date.now());
  const PORT4=3482,base4=`http://127.0.0.1:${PORT4}`;
  const srv4=spawn('node',['server.js'],{cwd:__dirname,stdio:'ignore',env:{...process.env,
   PORT:PORT4,DB_PATH:db4,UPLOAD_DIR:up4,NODE_ENV:'production',
   SESSION_SECRET:'segredo-de-teste-bem-longo-com-mais-de-32-caracteres',
   ADMIN_EMAIL:'admin4@teste.com',GOOGLE_CLIENT_ID:'',GOOGLE_CLIENT_SECRET:'',
   BELLA_UPLOAD_QUOTA_BYTES:'2500',BELLA_UPLOAD_QUOTA_FILES:'10'}});
  const req4=async(p,opt={})=>{opt=comAceite(p,opt);const rr=await fetch(base4+p,{...opt,headers:{'Content-Type':'application/json',...(opt.headers||{})}});
   return{status:rr.status,body:await rr.json().catch(()=>({}))};};
  try{
   for(let i=0;i<50;i++){try{const rr=await fetch(base4+'/api/health');if(rr.ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
   r=await req4('/api/health');ok(r.status===200,'production with strong SESSION_SECRET starts');
   r=await req4('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'dona4@teste.com',password:'senha12345'})});
   const H4={Authorization:'Bearer '+r.body.token};
   r=await req4('/api/auth/login',{method:'POST',body:JSON.stringify({email:'admin4@teste.com',password:'senha12345'})});
   const HAdmin4={Authorization:'Bearer '+r.body.token};
   ok(r.status===200&&r.body.role==='admin','quota admin logs in');
   r=await req4('/api/salons',{method:'POST',headers:HAdmin4,body:JSON.stringify({name:'Salão Cota',slug:'salao-cota'})});
   const sid4=r.body.id;ok(r.status===200,'quota salon created by admin');
   r=await req4(`/api/admin/salons/${sid4}/transfer`,{method:'POST',headers:HAdmin4,body:JSON.stringify({email:'dona4@teste.com'})});
   ok(r.status===200,'quota salon transferred to owner');
   const png4='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
   r=await req4(`/api/salons/${sid4}/upload`,{method:'POST',headers:H4,body:JSON.stringify({data:png4})});
   ok(r.status===200,'photo upload within quota');
   const mp4small='data:video/mp4;base64,'+Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(2048,7)]).toString('base64');
   r=await req4(`/api/salons/${sid4}/hero-videos`,{method:'POST',headers:H4,body:JSON.stringify({data:mp4small})});
   ok(r.status===200,'hero video within quota');
   r=await req4(`/api/salons/${sid4}/item-video`,{method:'POST',headers:H4,body:JSON.stringify({data:mp4small})});
   ok(r.status===400&&/Limite de fotos\/vídeos/.test(r.body.error),'upload over salon quota refused');
   r=await req4(`/api/salons/${sid4}/upload`,{method:'POST',headers:H4,body:JSON.stringify({data:png4})});
   ok(r.status===200,'small photo still fits quota after refused video');
  }finally{srv4.kill();try{fs.unlinkSync(db4);}catch{}try{fs.rmSync(up4,{recursive:true,force:true});}catch{}}
  // produção com segredo curto/ausente: servidor não sobe
  for(const segredo of ['curto','']){
   const srvFraco=spawn('node',['server.js'],{cwd:__dirname,stdio:'ignore',env:{...process.env,
    PORT:3483,DB_PATH:path.join(os.tmpdir(),'bella-test-fraco-'+Date.now()+'.db'),
    NODE_ENV:'production',SESSION_SECRET:segredo,ADMIN_EMAIL:'admin@teste.com'}});
   const codigo=await Promise.race([
    new Promise(res=>srvFraco.on('exit',c=>res(c))),
    new Promise(res=>setTimeout(()=>res('rodando'),3000))]);
   if(codigo==='rodando')srvFraco.kill();
   ok(codigo===1,'production refuses weak/missing SESSION_SECRET ('+(segredo?'curto':'ausente')+')');}

  // ---- botões que não funcionavam (auditoria de cliques) ----
  const cssBtn=await (await fetch(base+'/style.css')).text();
  const salaoBtn=await (await fetch(base+'/salao.html?r=studio-bella')).text();
  const dashBtn=await (await fetch(base+'/dashboard.html')).text();
  const meuBtn=await (await fetch(base+'/meu-agendamento.html')).text();
  ok(cssBtn.includes('.nav[hidden]{display:none!important}'),
   'bottom nav really hidden when blocked/loading (display:flex does not beat hidden)');
  ok(salaoBtn.includes('id="bottomNav" aria-label="Navegação" hidden')
   &&salaoBtn.includes("$('bottomNav').hidden=false"),
   'client nav only appears after salon loads, no dead tabs before');
  ok(salaoBtn.includes('id="wAceiteGoogleBox" for="wAceiteGoogle" ${googleEnabled?')
   &&salaoBtn.includes('Sem conexão agora'),
   'welcome google aceite box shows when google already known + offline retry screen');
  ok(salaoBtn.includes("d.getFullYear()+'-'+String(d.getMonth()+1)")
   &&!salaoBtn.includes('toISOString().slice(0,10)'),
   'booking days use local date, not UTC (night in Brazil is not tomorrow)');
  ok(salaoBtn.includes("d.startsWith('55')&&d.length>=12")
   &&dashBtn.includes('const waPhone=')&&dashBtn.includes("d.length>=12")
   &&!dashBtn.includes('wa.me/55${'),
   'whatsapp links do not double the 55 country code');
  ok(dashBtn.includes("coupon_code:$('mcoupon')?$('mcoupon').value:''")
   &&dashBtn.includes("voucher_code:$('mvoucher')?$('mvoucher').value:''"),
   'manual booking sends typed coupon and voucher');
  ok(dashBtn.includes('async function copyVoucherCode(btn)')
   &&dashBtn.includes('data-code="${esc(x.code)}"')
   &&!dashBtn.includes("navigator.clipboard&&navigator.clipboard.writeText('${esc(x.code)}')"),
   'copy voucher code uses fallback and only celebrates when copied');
  ok(dashBtn.includes('salon=novo&&novo.id?{id:novo.id}:null'),
   'creating a salon opens the new salon, not the first of the list');
  r=await req('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'sem-salao@teste.com',password:'senha12345'})});
  const HSemSalao={Authorization:'Bearer '+r.body.token};
  r=await req('/api/salons',{method:'POST',headers:HSemSalao,body:JSON.stringify({name:'Meu Salão',slug:'meu-salao'})});
  ok(r.status===403,'owner without salon cannot create her own either');
  r=await req('/api/salons/mine',{headers:HSemSalao});
  ok(r.status===200&&r.body.length===0,'refused creation leaves owner with no salon');
  ok(dashBtn.includes("const criarHtml=me.role==='admin'")
   &&dashBtn.includes('Seu salão ainda não foi criado')
   &&dashBtn.includes('Quem cria o salão é o administrador'),
   'panel: create-salon block only for admin, owner without salon sees notice');
  // largura no celular: página nunca mais larga que a tela e o
  // gráfico de 14 dias encolhe dentro do cartão, sem rolagem de lado
  ok(cssBtn.includes('html,body{max-width:100%;overflow-x:hidden;overflow-x:clip}'),
   'page never wider than the phone screen, no sideways scroll');
  ok(cssBtn.includes('.flow{display:grid;grid-template-columns:repeat(14,minmax(0,1fr))')
   &&cssBtn.includes('.flow .col{min-width:0')
   &&dashBtn.includes('<small>${d.date.slice(8)}</small>'),
   '14-day chart: 14 shrinkable columns, day-only label fits the phone');
  ok(cssBtn.includes('.stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))')
   &&cssBtn.includes('.grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))')
   &&cssBtn.includes('@media(max-width:480px)')
   &&cssBtn.includes('.wrap{padding-left:14px;padding-right:14px}'),
   'phone fit: shrinkable grids and smaller side padding');
  ok(dashBtn.includes("if(e.status===401||e.status===403){sairParaLogin();return;}")
   &&dashBtn.includes('você continua logada')
   &&dashBtn.includes("$('bottomNav').hidden=bloqueada||!salon;"),
   'panel network failure keeps session with retry, no dead tabs without salon');
  ok(meuBtn.includes("toastAviso(d.error||'Não foi possível cancelar.','erro')")
   &&meuBtn.includes('onclick="load()">Tentar de novo'),
   'my appointment cancel/load failures show feedback and retry');
  ok(salaoBtn.includes('onclick="loadSlots()">Tentar de novo')
   &&salaoBtn.includes('Sem conexão agora. Confira sua internet e tente de novo.'),
   'slots/booking network failure shows retry instead of stuck skeleton/button');

  ok(!['corujinha-abertura.mp4','corujinha-bella.webp','corujinha-bella-2.webp','flor-bella.svg']
   .some(f=>fs.existsSync(path.join(__dirname,'public',f))),'dead owl/flower files removed from public');
  ok(fs.existsSync(path.join(__dirname,'package-lock.json')),'package-lock.json present');

  console.log(`\n${pass} pass, ${fail} fail`);process.exitCode=fail?1:0;
 }finally{srv.kill();try{fs.unlinkSync(db);}catch{}}
})();
