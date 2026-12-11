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
  r=await req('/api/admin/salons',{headers:H});ok(r.body.length>=2,'admin sees all salons');
  console.log(`\n${pass} pass, ${fail} fail`);process.exitCode=fail?1:0;
 }finally{srv.kill();try{fs.unlinkSync(db);}catch{}}
})();
