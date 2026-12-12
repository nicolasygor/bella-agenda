const {spawn}=require('child_process');const fs=require('fs');const os=require('os');const path=require('path');
const db=path.join(os.tmpdir(),'bella-test-'+Date.now()+'.db');const PORT=3479;const base=`http://127.0.0.1:${PORT}`;
let pass=0,fail=0;const ok=(c,m)=>{c?pass++:fail++;console.log(c?'PASS':'FAIL',m);};
async function req(p,opt={}){const r=await fetch(base+p,{...opt,headers:{'Content-Type':'application/json',...(opt.headers||{})}});return{status:r.status,body:await r.json().catch(()=>({}))};}
(async()=>{
 const srv=spawn('node',['server.js'],{cwd:__dirname,env:{...process.env,PORT,DB_PATH:db,SESSION_SECRET:'test-secret'},stdio:'ignore'});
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
  const salao=await (await fetch(base+'/salao.html?r=sa-natural-beauty')).text();
  ok(salao.includes('renderLists')&&salao.includes('loadSlots')&&!salao.includes("selTime='${t}';renderBook()"),'booking updates in place, no full re-render');
  ok(salao.includes('salon-head')&&salao.includes('logo light')&&salao.includes('h1 class="light"'),'salon header photo with light logo/greeting');
  ok(salao.includes('bottomNav')&&salao.includes('Agendamentos')&&salao.includes('Perfil')&&salao.includes('ba_client_profile')&&salao.includes('ba_my_appointments'),'bottom nav inicio/servicos/agendamentos/perfil + profile saved on device');
  ok(salao.includes('Receber aviso no WhatsApp')&&salao.includes('recordNotice'),'confirmation whatsapp notice button');
  const dash=await (await fetch(base+'/dashboard.html')).text();
  ok(dash.includes('Lembretes de hoje/amanhã')&&dash.includes('Enviar confirmação')&&dash.includes('Enviar lembrete')&&dash.includes('notice-sent'),'panel reminders today/tomorrow with whatsapp buttons');
  ok(['Início','Agenda','Clientes','Serviços','Perfil','Fluxo de caixa','Tabela completa','Marcar como pago','Relatórios','Folgas','Visual do salão','Agendar manualmente'].every(t=>dash.includes(t)),'panel tabs: inicio/agenda/clientes/servicos/perfil + fluxo/tabela/pagamento');
  ok(css.includes('.stats')&&css.includes('table.appts')&&css.includes('.flow'),'panel css stats/table/cashflow');
  ok(css.includes('.nav button.on')&&css.includes('safe-area-inset-bottom'),'bottom nav active tab wine + safe area');
  ok(css.includes('.salon-head-shade')&&css.includes('linear-gradient(180deg,rgba(43,10,16'),'wine/brown gradient over header photo');
  ok(css.includes('--r-xl:38px')&&css.includes('border-radius:var(--r-lg)')&&css.includes('border-radius:32px')&&!css.includes('border-radius:14px')&&!css.includes('border-radius:18px'),'rounded corners everywhere, floating bottom nav');
  r=await req('/api/auth/signup',{method:'POST',body:JSON.stringify({email:'dona@teste.com',password:'senha12345'})});
  ok(r.status===200&&r.body.role==='admin','first user is admin');const tok=r.body.token;const H={Authorization:'Bearer '+tok};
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
  const tok2=r.body.token;ok(r.body.role==='owner','second user owner');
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
  const antigaSalon=r.body.id;ok(r.status===200,'old owner creates salon');
  r=await req(`/api/admin/salons/${antigaSalon}/transfer`,{method:'POST',headers:H,body:JSON.stringify({email:'sara@teste.com'})});
  ok(r.status===200&&r.body.from_email==='antiga@teste.com','admin transfers old owner salon');
  r=await req('/api/salons/mine',{headers:HAntiga});ok(r.body.length===0,'old owner no longer has salon');
  r=await req(`/api/salons/${antigaSalon}/panel?today=${date}`,{headers:HAntiga});ok(r.status===403,'old owner cannot open transferred panel');
  r=await req('/api/salons/mine',{headers:HSara});ok(r.body.length===2,'sara now has both salons, only hers');
  r=await req('/api/admin/salons',{headers:H});ok(r.body.length>=2,'admin sees all salons');

  // pacotes de exemplo + whatsapp flutuante + pacotes na página da cliente
  r=await req('/api/public/s/sa-natural-beauty');
  ok((r.body.packages||[]).length===1&&/Pacote Noiva/.test(r.body.packages[0].name)&&/exemplo/i.test(r.body.packages[0].description),'sara example package seeded once');
  ok(r.body.packages[0].service_names.length===2,'package lists included services');
  r=await req('/api/public/s/studio-bella');
  ok((r.body.packages||[]).length===1,'studio bella example package');
  ok(salao.includes('wa-float')&&salao.includes('showWaFloat')&&salao.includes('waNumber')&&salao.includes("d.length<10"),'floating whatsapp only when salon phone exists');
  ok(salao.includes('Pacotes em destaque')&&salao.includes('bookPackage')&&salao.includes('package_id'),'packages highlighted + bookable on client page');
  ok(salao.includes('cbirth')&&salao.includes('client_birthday'),'birthday optional in booking');
  ok(css.includes('.wa-float')&&css.includes('bottom:calc(102px')&&css.includes('body.has-wa'),'wa float above bottom nav, content not covered');
  ok(css.includes('.pack{')&&css.includes('.comanda-row'),'package card + comanda css');
  ok(['Comanda do dia','Fechar o caixa do dia','Aniversariantes do mês','Clientes sumidas','Chamar de volta','Pacotes','Serviços inclusos'].every(t=>dash.includes(t)),'panel comanda/birthdays/missing/packages ui');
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
  console.log(`\n${pass} pass, ${fail} fail`);process.exitCode=fail?1:0;
 }finally{srv.kill();try{fs.unlinkSync(db);}catch{}}
})();
