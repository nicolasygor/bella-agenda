const express=require('express');const path=require('path');const fs=require('fs');const crypto=require('crypto');const bcrypt=require('bcryptjs');
const {DatabaseSync}=require('node:sqlite');
const app=express();const PORT=process.env.PORT||3000;
// Em produção o segredo de sessão é obrigatório e forte: sem ele (ou
// curto) o servidor nem sobe, para não assinar sessão com segredo fraco
// ou trocar de segredo a cada deploy. Local/teste pode gerar um efêmero.
const IS_PROD=process.env.NODE_ENV==='production'||!!process.env.RAILWAY_ENVIRONMENT;
if(IS_PROD&&String(process.env.SESSION_SECRET||'').length<32){
 console.error('SESSION_SECRET ausente ou curto em produção (mínimo 32 caracteres). Defina um texto longo e aleatório nas variáveis do servidor.');
 process.exit(1);}
const SECRET=process.env.SESSION_SECRET||crypto.randomBytes(32).toString('hex');
// log de eventos de autenticação/admin para investigar abuso: só tipo,
// conta (id/e-mail mascarado), IP e ids envolvidos — nunca senha,
// token, segredo ou código de cupom/vale.
const maskEmail=e=>{const[x,d]=String(e||'').split('@');return d?(x.slice(0,1)+'***@'+d):'';};
function logEvento(evento,detalhes={}){
 try{const limpo={};
  for(const[k,v]of Object.entries(detalhes)){
   if(/pass|senha|token|secret|code|codigo/i.test(k))continue;
   limpo[k]=k==='email'?maskEmail(v):v;}
  console.log(JSON.stringify({ts:new Date().toISOString(),evento,...limpo}));}catch{}}
if(process.env.RAILWAY_ENVIRONMENT)app.set('trust proxy',1);
app.disable('x-powered-by');
app.use((req,res,next)=>{
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('X-Frame-Options','SAMEORIGIN');
 res.setHeader('Referrer-Policy','same-origin');
 res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()');
 // CSP: 'unsafe-inline' ainda é necessário porque as páginas usam
 // script inline + onclick/style inline (centenas de pontos). Tirar sem
 // quebrar exige migrar tudo para arquivos externos e trocar os
 // handlers inline por addEventListener — documentado no README.
 // O resto já é fechado: default/connect/frame/base/form só 'self'.
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' https: data:; media-src 'self' https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
 if(req.secure||req.headers['x-forwarded-proto']==='https')
  res.setHeader('Strict-Transport-Security','max-age=31536000; includeSubDomains');
 if(req.path.startsWith('/api/'))res.setHeader('Cache-Control','no-store');
 next();});
// corpo grande só nas rotas de upload (vídeo de até 15 MB em base64);
// o resto da API aceita no máximo 256 KB.
const jsonPequeno=express.json({limit:'256kb'});
const jsonUpload=express.json({limit:'22mb'});
app.use((req,res,next)=>(/^\/api\/salons\/\d+\/(upload|item-video|hero-videos)$/.test(req.path)
 ?jsonUpload:jsonPequeno)(req,res,next));
app.use((req,res,next)=>{
 if(req.path.startsWith('/api/')&&req.body!==undefined
  &&(req.body===null||typeof req.body!=='object'||Array.isArray(req.body)))
  return res.status(400).json({error:'Dados inválidos.'});
 next();});
app.use((err,req,res,next)=>{
 if(err&&(err.type&&err.type.startsWith('entity.')||err instanceof SyntaxError))
  return res.status(err.type==='entity.too.large'?413:400)
   .json({error:err.type==='entity.too.large'?'Arquivo muito grande.':'Dados inválidos.'});
 next(err);});
const dbPath=process.env.DB_PATH||(process.env.RAILWAY_VOLUME_MOUNT_PATH?path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH,'bella.db'):path.join(__dirname,'bella.db'));
fs.mkdirSync(path.dirname(dbPath),{recursive:true});
const uploadDir=process.env.UPLOAD_DIR||path.join(path.dirname(dbPath),'uploads');fs.mkdirSync(uploadDir,{recursive:true});
const db=new DatabaseSync(dbPath);console.log('Banco SQLite:',dbPath);
db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,pass TEXT NOT NULL,role TEXT DEFAULT 'owner',created TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS salons(id INTEGER PRIMARY KEY,owner_id INTEGER NOT NULL,name TEXT NOT NULL,slug TEXT UNIQUE NOT NULL,description TEXT DEFAULT '',phone TEXT DEFAULT '',address TEXT DEFAULT '',logo_url TEXT DEFAULT '',blocked INTEGER DEFAULT 0,open_time TEXT DEFAULT '09:00',close_time TEXT DEFAULT '19:00',slot_minutes INTEGER DEFAULT 30,work_days TEXT DEFAULT '1,2,3,4,5,6');
CREATE TABLE IF NOT EXISTS services(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,name TEXT NOT NULL,description TEXT DEFAULT '',price_cents INTEGER NOT NULL,duration INTEGER DEFAULT 60,category TEXT DEFAULT 'Outros',photo_url TEXT DEFAULT '',active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS professionals(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,name TEXT NOT NULL,specialty TEXT DEFAULT '',photo_url TEXT DEFAULT '',active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS appointments(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,service_id INTEGER NOT NULL,professional_id INTEGER,date TEXT NOT NULL,time TEXT NOT NULL,duration INTEGER NOT NULL,client_name TEXT NOT NULL,client_phone TEXT NOT NULL,status TEXT DEFAULT 'pendente',cancel_token TEXT DEFAULT '',created TEXT DEFAULT (datetime('now')));`);
try{db.exec("ALTER TABLE appointments ADD COLUMN cancel_token TEXT DEFAULT ''")}catch(e){}
// avisos WhatsApp: registra quando confirmação/lembrete foram enviados
// (hoje um toque da equipe/cliente abre o WhatsApp; estrutura pronta para
// envio automático futuro via API oficial, sem fingir automação).
for(const col of ['confirmation_sent_at','reminder_sent_at']){
 try{db.exec(`ALTER TABLE appointments ADD COLUMN ${col} TEXT DEFAULT ''`)}catch(e){}}
// preço do serviço gravado no agendamento: relatório não muda se o preço
// do serviço mudar depois, nem some se o serviço for excluído.
try{db.exec('ALTER TABLE appointments ADD COLUMN price_cents INTEGER')}catch(e){}
db.exec(`UPDATE appointments SET price_cents=(SELECT price_cents FROM services WHERE services.id=appointments.service_id) WHERE price_cents IS NULL`);
// folgas: do salão inteiro (professional_id nulo) ou de uma profissional
// pagamento registrado pela dona (Pix/cartão/dinheiro, pago ou pendente).
// Estrutura pronta para pagamento online futuro da cliente — hoje NÃO cobra
// de verdade nem tem integração; é só registro no painel.
for(const col of ["payment_method TEXT DEFAULT ''","payment_status TEXT DEFAULT 'pendente'","paid_at TEXT DEFAULT ''"]){
 try{db.exec(`ALTER TABLE appointments ADD COLUMN ${col}`)}catch(e){}}
try{db.exec('ALTER TABLE appointments ADD COLUMN paid_cents INTEGER')}catch(e){}
// Instagram do salão (@ ou link, guardado só o @): ícone flutuante lateral
try{db.exec("ALTER TABLE salons ADD COLUMN instagram TEXT DEFAULT ''")}catch(e){}
db.exec(`CREATE TABLE IF NOT EXISTS time_off(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,professional_id INTEGER,date TEXT NOT NULL,reason TEXT DEFAULT '',created TEXT DEFAULT (datetime('now')))`);
db.exec(`CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT)`);
// vídeos de fundo do topo (tipo story): vários por salão, em sequência,
// com o degradê vinho por cima. Sem vídeo, vale a foto de capa.
db.exec(`CREATE TABLE IF NOT EXISTS hero_videos(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,url TEXT NOT NULL,sort_order INTEGER DEFAULT 0,created TEXT DEFAULT (datetime('now')))`);
// pacotes: conjunto de serviços vendido/agendado como um item só, com preço
// e duração próprios. service_ids guarda os serviços inclusos (JSON).
db.exec(`CREATE TABLE IF NOT EXISTS packages(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,name TEXT NOT NULL,description TEXT DEFAULT '',price_cents INTEGER NOT NULL,duration INTEGER DEFAULT 60,photo_url TEXT DEFAULT '',service_ids TEXT DEFAULT '[]',active INTEGER DEFAULT 1)`);
// vídeo curto do produto (serviço/pacote): toca mudo em loop no cartão,
// com a foto de reserva. Vazio = só foto, como antes.
for(const tbl of ['services','packages']){
 try{db.exec(`ALTER TABLE ${tbl} ADD COLUMN video_url TEXT DEFAULT ''`)}catch(e){}}
for(const col of ['package_id INTEGER',"item_name TEXT DEFAULT ''","client_birthday TEXT DEFAULT ''"]){
 try{db.exec(`ALTER TABLE appointments ADD COLUMN ${col}`)}catch(e){}}
// perfil da cliente por salão (aniversário), ligado pelo WhatsApp (só dígitos)
db.exec(`CREATE TABLE IF NOT EXISTS client_profiles(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,phone TEXT NOT NULL,name TEXT DEFAULT '',birthday TEXT DEFAULT '',UNIQUE(salon_id,phone))`);
// conta da cliente final: separada da conta da dona de propósito — o
// token dela nunca abre painel, salão nem dado de outra cliente.
db.exec(`CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,pass TEXT NOT NULL,name TEXT DEFAULT '',phone TEXT DEFAULT '',birthday TEXT DEFAULT '',created TEXT DEFAULT (datetime('now')))`);
try{db.exec('ALTER TABLE appointments ADD COLUMN customer_id INTEGER')}catch(e){}
// login com Google: guarda só o identificador da conta Google (sub),
// nunca a senha do Google. Conta criada pelo Google fica com pass ''
// (sem senha nossa); conta antiga com o mesmo e-mail verificado é a
// mesma conta, só ganha o vínculo — nada de duplicar.
for(const tbl of ['users','customers']){
 try{db.exec(`ALTER TABLE ${tbl} ADD COLUMN google_sub TEXT DEFAULT ''`)}catch(e){}
 db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_${tbl}_google_sub ON ${tbl}(google_sub) WHERE google_sub<>''`);}
// versão de sessão: o token carrega a versão da conta; sair (logout) ou
// vincular Google a conta com senha sobe a versão e TODOS os tokens
// antigos daquela conta morrem no servidor, mesmo copiados.
for(const tbl of ['users','customers']){
 try{db.exec(`ALTER TABLE ${tbl} ADD COLUMN session_version INTEGER DEFAULT 0`)}catch(e){}}
// último login da dona no painel: o administrador vê por salão se as
// donas estão usando. Conta antiga fica vazia (sem registro) até o
// próximo login — nunca inventa uma data que não aconteceu.
try{db.exec("ALTER TABLE users ADD COLUMN last_login_at TEXT DEFAULT ''")}catch(e){}
// fechamento de caixa do dia: foto dos totais no momento de fechar
// avaliações reais: uma por agendamento concluído, nunca inventadas
db.exec(`CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,appointment_id INTEGER UNIQUE NOT NULL,rating INTEGER NOT NULL,comment TEXT DEFAULT '',display_name TEXT DEFAULT 'Cliente',created TEXT DEFAULT (datetime('now')))`);
// cupons da dona: % ou R$, validade, limite de uso, ativo/pausado
db.exec(`CREATE TABLE IF NOT EXISTS coupons(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,code TEXT NOT NULL,kind TEXT NOT NULL,value INTEGER NOT NULL,expires_date TEXT DEFAULT '',max_uses INTEGER,used_count INTEGER DEFAULT 0,active INTEGER DEFAULT 1,created TEXT DEFAULT (datetime('now')),UNIQUE(salon_id,code))`);
// vale-presente: a dona vende/registra (sem cobrança online por enquanto,
// estrutura pronta para pagamento futuro); saldo que sobra fica guardado
db.exec(`CREATE TABLE IF NOT EXISTS gift_vouchers(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,code TEXT NOT NULL,amount_cents INTEGER NOT NULL,balance_cents INTEGER NOT NULL,recipient_name TEXT DEFAULT '',buyer_name TEXT DEFAULT '',expires_date TEXT DEFAULT '',active INTEGER DEFAULT 1,created TEXT DEFAULT (datetime('now')),UNIQUE(salon_id,code))`);
db.exec(`CREATE TABLE IF NOT EXISTS gift_voucher_uses(id INTEGER PRIMARY KEY,voucher_id INTEGER NOT NULL,salon_id INTEGER NOT NULL,appointment_id INTEGER,amount_cents INTEGER NOT NULL,reversed INTEGER DEFAULT 0,created TEXT DEFAULT (datetime('now')))`);
// fila de espera: dia/serviço cheio ou sem horário bom; a dona chama pelo
// WhatsApp com mensagem pronta (estrutura p/ aviso automático futuro)
db.exec(`CREATE TABLE IF NOT EXISTS waitlist(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,service_id INTEGER,package_id INTEGER,item_name TEXT DEFAULT '',desired_date TEXT NOT NULL,preferred_time TEXT DEFAULT '',client_name TEXT NOT NULL,client_phone TEXT NOT NULL,customer_id INTEGER,status TEXT DEFAULT 'aguardando',contacted_at TEXT DEFAULT '',created TEXT DEFAULT (datetime('now')))`);
// desconto gravado no agendamento: price_cents passa a ser o valor final
// a pagar; original/desconto/cupom/vale ficam registrados p/ fluxo/relatório
for(const col of ['original_price_cents INTEGER','discount_cents INTEGER DEFAULT 0','coupon_id INTEGER',"coupon_code TEXT DEFAULT ''",'coupon_discount_cents INTEGER DEFAULT 0','voucher_id INTEGER',"voucher_code TEXT DEFAULT ''",'voucher_cents INTEGER DEFAULT 0']){
 try{db.exec(`ALTER TABLE appointments ADD COLUMN ${col}`)}catch(e){}}
db.exec('UPDATE appointments SET original_price_cents=price_cents WHERE original_price_cents IS NULL');
db.exec(`CREATE TABLE IF NOT EXISTS google_state_uses(nonce_hash TEXT PRIMARY KEY,expires_at INTEGER NOT NULL)`);
db.exec(`CREATE TABLE IF NOT EXISTS cash_closings(id INTEGER PRIMARY KEY,salon_id INTEGER NOT NULL,date TEXT NOT NULL,expected_cents INTEGER DEFAULT 0,received_cents INTEGER DEFAULT 0,pending_cents INTEGER DEFAULT 0,by_method TEXT DEFAULT '{}',count INTEGER DEFAULT 0,closed_at TEXT DEFAULT (datetime('now')),UNIQUE(salon_id,date))`);
// aceite visível de Termos/Privacidade: caixa marcada na criação de
// conta, no Google, no agendamento e na fila; guarda versão e data.
// Conta/agendamento antigo fica sem registro (não inventa aceite).
const TERMOS_VERSAO='2026-12-13';
for(const tbl of ['users','customers','appointments','waitlist']){
 for(const col of ["terms_accepted_at TEXT DEFAULT ''","terms_version TEXT DEFAULT ''"]){
  try{db.exec(`ALTER TABLE ${tbl} ADD COLUMN ${col}`)}catch(e){}}}
const aceiteOk=body=>!!body&&body.aceite_termos===true;
const aceiteAgora=()=>new Date().toISOString();
const ERRO_ACEITE='Marque o aceite dos Termos e da Privacidade para continuar.';
// foto/logo: vazio, upload DESTE salão ou https de verdade. javascript:,
// data:, http:, //dominio, credencial embutida e upload de outro salão
// são recusados.
function validImageUrl(url,salonId){
 if(!url)return true;
 if(typeof url!=='string'||url!==url.trim()||/[\s\\]/.test(url))return false;
 if(new RegExp('^/uploads/'+salonId+'/[a-f0-9]+\\.(?:jpg|png|webp|gif)$').test(url))return true;
 try{const u=new URL(url);
  return u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password;}catch{return false;}}
// administrador é SÓ o e-mail de ADMIN_EMAIL: sem essa variável, ninguém
// é admin; o primeiro cadastro nunca vira admin por ser o primeiro.
// Cadastro por SENHA com o e-mail do admin é travado (sem confirmação de
// e-mail, um estranho viraria admin): admin novo só nasce pelo Google
// com e-mail verificado. Conta admin que já existe continua entrando.
const ADMIN_EMAIL=String(process.env.ADMIN_EMAIL||'').trim().toLowerCase();
const validAdminEmail=/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ADMIN_EMAIL)?ADMIN_EMAIL:'';
// só para conta criada pelo Google verificado (nunca cadastro por senha)
const roleForEmail=email=>validAdminEmail&&email===validAdminEmail?'admin':'owner';
const isAdminEmail=email=>!!validAdminEmail&&email===validAdminEmail;
// demo seed
if(!db.prepare('SELECT id FROM salons LIMIT 1').get()){
 const u=db.prepare('INSERT INTO users(email,pass,role) VALUES(?,?,?)').run('demo@bellaagenda.local',bcrypt.hashSync(crypto.randomBytes(24).toString('hex'),10),'owner');
 const s=db.prepare(`INSERT INTO salons(owner_id,name,slug,description,phone,address) VALUES(?,?,?,?,?,?)`).run(u.lastInsertRowid,'Studio Bella — demonstração','studio-bella','Salão de demonstração da Bella Agenda. Beleza, cuidado e bem-estar em um só lugar.','','Rua das Flores, 123');
 const sid=s.lastInsertRowid;
 const svcs=[['Limpeza de pele profunda','Renova e ilumina a pele, eliminando impurezas.',9000,60,'Facial','https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=800&q=80'],['Manicure spa','Unhas bonitas e saudáveis, com esmaltação.',4500,45,'Unhas','https://images.unsplash.com/photo-1604654894610-df63bc536371?w=800&q=80'],['Escova e penteado','Look perfeito para qualquer ocasião.',7000,60,'Cabelo','https://images.unsplash.com/photo-1560066984-138dadb4c035?w=800&q=80'],['Coloração e mechas','Realce sua beleza com cor e brilho.',18000,120,'Cabelo','https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=800&q=80'],['Massagem relaxante','Desconecte e recarregue sua energia.',12000,60,'Massagem','https://images.unsplash.com/photo-1600334129128-685c5582fd35?w=800&q=80'],['Design de sobrancelha','Sobrancelha desenhada para o seu rosto.',4000,30,'Facial','https://images.unsplash.com/photo-1512290923902-8a9f81dc236c?w=800&q=80']];
 const ins=db.prepare('INSERT INTO services(salon_id,name,description,price_cents,duration,category,photo_url) VALUES(?,?,?,?,?,?,?)');
 svcs.forEach(x=>ins.run(sid,...x));
 const ip=db.prepare('INSERT INTO professionals(salon_id,name,specialty) VALUES(?,?,?)');
 ip.run(sid,'Ana Paula','Especialista em pele');ip.run(sid,'Juliana Costa','Cabelo e coloração');ip.run(sid,'Camila Rocha','Unhas e massagem');
}
// demonstração da Sara (primeira cliente/piloto): cria uma vez só, mesmo em
// banco que já existe; se for apagada depois, não recria (marcador em meta).
// Preços são de exemplo, fotos são de tema — nada copiado do Instagram dela.
if(!db.prepare("SELECT value FROM meta WHERE key='sara_demo_seeded'").get()){
 if(!db.prepare("SELECT id FROM salons WHERE slug='sa-natural-beauty'").get()){
  let u=db.prepare("SELECT id FROM users WHERE email='sara-demo@bellaagenda.local'").get();
  if(!u)u={id:Number(db.prepare('INSERT INTO users(email,pass,role) VALUES(?,?,?)').run('sara-demo@bellaagenda.local',bcrypt.hashSync(crypto.randomBytes(24).toString('hex'),10),'owner').lastInsertRowid)};
  const s=db.prepare(`INSERT INTO salons(owner_id,name,slug,description,phone,address,logo_url,instagram) VALUES(?,?,?,?,?,?,?,?)`).run(u.id,
   'Sara Oliveira — demonstração','sa-natural-beauty',
   'Página de demonstração da Sara Oliveira (@sa.naturalbeauty). Maquiagem para noivas & eventos — naturalidade, leveza e autoestima. Sobrancelhas: Brow • Nano Fios • Design. Preços de exemplo, a confirmar com a Sara.',
   '','','https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=1000&q=80','sa.naturalbeauty');
  const sid=s.lastInsertRowid;
  const svcs=[
   ['Maquiagem para noiva','Maquiagem completa para o grande dia, com leveza e naturalidade. Preço de exemplo.',25000,90,'Maquiagem','https://images.unsplash.com/photo-1457972729786-0411a3b2b626?w=800&q=80'],
   ['Maquiagem para evento','Produção para festas e eventos, realçando sua beleza. Preço de exemplo.',15000,60,'Maquiagem','https://images.unsplash.com/photo-1512496015851-a90fb38ba796?w=800&q=80'],
   ['Brow','Sobrancelhas alinhadas e com efeito natural. Preço de exemplo.',8000,45,'Sobrancelhas','https://images.unsplash.com/photo-1512290923902-8a9f81dc236c?w=800&q=80'],
   ['Nano Fios','Fios desenhados um a um para um resultado natural. Preço de exemplo.',35000,90,'Sobrancelhas','https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?w=800&q=80'],
   ['Design de sobrancelhas','Desenho personalizado para o formato do seu rosto. Preço de exemplo.',5000,30,'Sobrancelhas','https://images.unsplash.com/photo-1519699047748-de8e457a634e?w=800&q=80']];
  const ins=db.prepare('INSERT INTO services(salon_id,name,description,price_cents,duration,category,photo_url) VALUES(?,?,?,?,?,?,?)');
  svcs.forEach(x=>ins.run(sid,...x));
  db.prepare('INSERT INTO professionals(salon_id,name,specialty) VALUES(?,?,?)').run(sid,'Sara Oliveira','Maquiagem e sobrancelhas');
 }
 db.prepare("INSERT INTO meta(key,value) VALUES('sara_demo_seeded','1')").run();
}
// Instagram da Sara na demonstração que já existe: preenche uma vez só,
// apenas se estiver vazio (se ela apagar depois, não volta).
if(!db.prepare("SELECT value FROM meta WHERE key='sara_instagram_seeded_v1'").get()){
 db.prepare("UPDATE salons SET instagram='sa.naturalbeauty' WHERE slug='sa-natural-beauty' AND (instagram IS NULL OR instagram='')").run();
 db.prepare("INSERT INTO meta(key,value) VALUES('sara_instagram_seeded_v1','1')").run();
}
// pacotes de exemplo, uma vez só (marcador em meta): Sara e Studio Bella
if(!db.prepare("SELECT value FROM meta WHERE key='packages_seeded_v1'").get()){
 const mk=(slug,name,desc,price,photo,names)=>{
  const salon=db.prepare('SELECT id FROM salons WHERE slug=?').get(slug);if(!salon)return;
  if(db.prepare('SELECT id FROM packages WHERE salon_id=?').get(salon.id))return;
  const svcs=names.map(n=>db.prepare('SELECT id,duration FROM services WHERE salon_id=? AND name=?').get(salon.id,n)).filter(Boolean);
  if(!svcs.length)return;
  db.prepare('INSERT INTO packages(salon_id,name,description,price_cents,duration,photo_url,service_ids) VALUES(?,?,?,?,?,?,?)')
   .run(salon.id,name,desc,price,svcs.reduce((t,x)=>t+x.duration,0),photo,JSON.stringify(svcs.map(x=>x.id)));};
 mk('sa-natural-beauty','Pacote Noiva','Maquiagem para noiva + design de sobrancelhas, para o grande dia. Preço de exemplo.',27000,
  'https://images.unsplash.com/photo-1457972729786-0411a3b2b626?w=800&q=80',['Maquiagem para noiva','Design de sobrancelhas']);
 mk('studio-bella','Pacote Dia de Beleza','Limpeza de pele + manicure spa + escova e penteado.',19000,
  'https://images.unsplash.com/photo-1560066984-138dadb4c035?w=800&q=80',['Limpeza de pele profunda','Manicure spa','Escova e penteado']);
 db.prepare("INSERT INTO meta(key,value) VALUES('packages_seeded_v1','1')").run();
}
// na subida: promove a conta do ADMIN_EMAIL e rebaixa qualquer outro
// admin indevido (inclusive de banco antigo); logo/foto de profissional
// perigosa já gravada é apagada para não continuar sendo servida.
if(validAdminEmail){
 db.prepare("UPDATE users SET role='owner' WHERE role='admin' AND lower(email)<>?").run(validAdminEmail);
 db.prepare("UPDATE users SET role='admin' WHERE lower(email)=?").run(validAdminEmail);
}else db.prepare("UPDATE users SET role='owner' WHERE role='admin'").run();
for(const s of db.prepare('SELECT id,logo_url FROM salons').all())
 if(!validImageUrl(s.logo_url,s.id))db.prepare("UPDATE salons SET logo_url='' WHERE id=?").run(s.id);
for(const pr of db.prepare('SELECT id,salon_id,photo_url FROM professionals').all())
 if(!validImageUrl(pr.photo_url,pr.salon_id))db.prepare("UPDATE professionals SET photo_url='' WHERE id=?").run(pr.id);
// foto/vídeo de serviço e pacote e vídeo de fundo já gravados fora do
// padrão estrito (http:, javascript:, upload de outro salão) são limpos
// na subida para não continuarem sendo servidos.
for(const tbl of ['services','packages'])
 for(const it of db.prepare(`SELECT id,salon_id,photo_url,video_url FROM ${tbl}`).all()){
  if(!validImageUrl(it.photo_url,it.salon_id))
   db.prepare(`UPDATE ${tbl} SET photo_url='' WHERE id=?`).run(it.id);
  if(!validVideoUrl(it.video_url,it.salon_id))
   db.prepare(`UPDATE ${tbl} SET video_url='' WHERE id=?`).run(it.id);}
for(const hv of db.prepare('SELECT id,salon_id,url FROM hero_videos').all())
 if(!validVideoUrl(hv.url,hv.salon_id))
  db.prepare('DELETE FROM hero_videos WHERE id=?').run(hv.id);
function sign(p,days=7){const b=Buffer.from(JSON.stringify({...p,exp:Date.now()+days*864e5})).toString('base64url');const s=crypto.createHmac('sha256',SECRET).update(b).digest('base64url');return b+'.'+s;}
function verify(t){try{const[b,s]=String(t||'').split('.');if(!b||!s)return null;
 const esperado=crypto.createHmac('sha256',SECRET).update(b).digest('base64url');
 const ba=Buffer.from(esperado),bb=Buffer.from(s);
 if(ba.length!==bb.length||!crypto.timingSafeEqual(ba,bb))return null;
 const p=JSON.parse(Buffer.from(b,'base64url'));return p.exp>Date.now()?p:null;}catch{return null;}}
// sessão da dona/admin: 7 dias. Token de cliente NÃO passa aqui.
// Token sem versão de sessão (antigo) ou de versão anterior (logout/
// vínculo Google) é recusado: sessão revogada não volta.
const OWNER_SESSION_DAYS=7,CLIENT_SESSION_DAYS=7;
const signOwner=u=>sign({id:u.id,sv:u.session_version||0},OWNER_SESSION_DAYS);
const signCustomer=c=>sign({cid:c.id,kind:'cliente',sv:c.session_version||0},CLIENT_SESSION_DAYS);
function auth(req,res,next){const p=verify((req.headers.authorization||'').replace('Bearer ',''));
 if(!p||p.kind||!p.id||typeof p.sv!=='number')return res.status(401).json({error:'Faça login.'});
 const u=db.prepare('SELECT id,email,role,session_version FROM users WHERE id=?').get(p.id);
 if(!u||p.sv!==(u.session_version||0))return res.status(401).json({error:'Faça login.'});
 req.user={...u,role:isAdminUser(u)?'admin':'owner'};next();}
// sessão da cliente: 7 dias (era 30). Token da dona NÃO passa aqui.
function customerFromToken(req){const p=verify((req.headers.authorization||'').replace('Bearer ',''));
 if(!p||p.kind!=='cliente'||!p.cid||typeof p.sv!=='number')return null;
 const c=db.prepare("SELECT id,email,name,phone,birthday,session_version,(pass<>'') AS has_password FROM customers WHERE id=?").get(p.cid);
 if(!c||p.sv!==(c.session_version||0))return null;
 return c;}
function customerAuth(req,res,next){const c=customerFromToken(req);
 if(!c)return res.status(401).json({error:'Entre na sua conta para continuar.'});
 req.customer=c;next();}
function isAdminUser(u){return !!(u&&validAdminEmail&&u.role==='admin'&&String(u.email||'').toLowerCase()===validAdminEmail);}
function admin(req,res,next){auth(req,res,()=>{if(!isAdminUser(req.user))return res.status(403).json({error:'Só o administrador.'});next();});}
const hits=new Map();
function rate(key,max,ms){const now=Date.now();const a=(hits.get(key)||[]).filter(x=>now-x<ms);a.push(now);hits.set(key,a);return a.length<=max;}
const clean=(v,n=200)=>String(v||'').trim().slice(0,n);
// senha: 8 a 128 caracteres (teto evita custo de hash com senha gigante
// e o truncamento silencioso do bcrypt acima de 72 bytes virar surpresa)
const validPassword=p=>typeof p==='string'&&p.length>=8&&p.length<=128;
const PASSWORD_ERROR='E-mail válido e senha de 8 a 128 caracteres.';
const slugify=v=>clean(v,80).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
// Instagram: aceita @perfil, perfil ou link instagram.com/perfil e guarda
// só o @ (minúsculo). Vazio = sem ícone. Outro link/domínio = inválido.
function normalizeInstagram(v){
 let x=clean(v,200);if(!x)return '';
 x=x.replace(/^https?:\/\//i,'').replace(/^www\./i,'');
 if(/^instagram\.com\//i.test(x))x=x.replace(/^instagram\.com\//i,'').split(/[/?#]/)[0];
 else if(x.includes('/')||x.includes(':'))return null;
 x=x.replace(/^@+/,'').toLowerCase();
 if(!/^[a-z0-9](?:[a-z0-9._]{0,28}[a-z0-9])?$/.test(x)||x.includes('..'))return null;
 return x;}
const toMin=t=>{const[a,b]=String(t).split(':').map(Number);return a*60+b;};
const toTime=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
// bloqueio do administrador (ex.: mensalidade não paga, como dizem os
// Termos): vale de verdade — a dona não usa o painel daquele salão e a
// página pública não abre para a cliente, até desbloquear. Nada é
// apagado e o administrador continua vendo e mexendo em tudo.
const ERRO_BLOQUEIO_DONA='Seu salão está bloqueado no momento. Fale com o administrador do Bella Agenda para regularizar e voltar a usar o painel. Seus dados estão guardados.';
const ERRO_BLOQUEIO_CLIENTE='Este salão está temporariamente indisponível e não está aceitando agendamentos no momento.';
function ownSalon(req,res){const s=db.prepare('SELECT * FROM salons WHERE id=?').get(req.params.id);if(!s)return res.status(404).json({error:'Salão não encontrado.'}),null;if(s.owner_id!==req.user.id&&!isAdminUser(req.user))return res.status(403).json({error:'Esse salão não é seu.'}),null;if(s.blocked&&!isAdminUser(req.user))return res.status(403).json({error:ERRO_BLOQUEIO_DONA,blocked:true}),null;return s;}
const validBirthday=v=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(v||''))return false;
 const d=new Date(v+'T12:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===v&&+v.slice(0,4)>=1900&&v<=new Date().toISOString().slice(0,10);};
function saveBirthday(salonId,name,phone,birthday){
 if(!validBirthday(birthday))return false;
 const digits=String(phone||'').replace(/\D/g,'');if(digits.length<8)return false;
 db.prepare(`INSERT INTO client_profiles(salon_id,phone,name,birthday) VALUES(?,?,?,?)
  ON CONFLICT(salon_id,phone) DO UPDATE SET name=excluded.name,birthday=excluded.birthday`)
  .run(salonId,digits,clean(name,100),birthday);return true;}
function packageOut(pk,salonId){
 let ids=[];try{ids=JSON.parse(pk.service_ids||'[]');}catch{}
 const names=ids.map(id=>{const sv=db.prepare('SELECT name FROM services WHERE id=? AND salon_id=?').get(id,salonId);return sv?sv.name:null;}).filter(Boolean);
 return {...pk,service_ids:ids,service_names:names};}
const HERO_VIDEO_MAX=6,HERO_VIDEO_MAX_BYTES=15*1024*1024;
const ITEM_VIDEO_MAX_BYTES=15*1024*1024;
function heroVideos(salonId){return db.prepare('SELECT id,url,sort_order FROM hero_videos WHERE salon_id=? ORDER BY sort_order,id').all(salonId);}
// vídeo de produto: vazio, link direto .mp4/.webm/.mov ou upload deste salão.
// Qualquer outra coisa (javascript:, outro domínio disfarçado, upload de
// outro salão) é recusado.
function validVideoUrl(url,salonId){
 if(!url)return true;
 if(typeof url!=='string'||url!==url.trim()||/[\s\\]/.test(url))return false;
 if(new RegExp('^/uploads/'+salonId+'/[a-f0-9]+\\.(?:mp4|webm|mov)$').test(url))return true;
 try{const u=new URL(url);
  return u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password
   &&/\.(mp4|webm|mov)$/i.test(u.pathname);}catch{return false;}}
const VIDEO_URL_ERROR='Vídeo inválido. Suba um vídeo curto da galeria/pasta ou use um link direto .mp4, .webm ou .mov (de preferência MP4).';
// cota de upload por salão (foto + vídeo somados): uma conta não enche
// o volume e derruba o serviço para todos. Ajustável por variável.
const UPLOAD_QUOTA_BYTES=Math.max(1024,+process.env.BELLA_UPLOAD_QUOTA_BYTES||250*1024*1024);
const UPLOAD_QUOTA_FILES=Math.max(1,+process.env.BELLA_UPLOAD_QUOTA_FILES||400);
function uploadUsage(salonId){
 const dir=path.join(uploadDir,String(salonId));let files=0,bytes=0;
 try{for(const name of fs.readdirSync(dir)){
  try{const st=fs.statSync(path.join(dir,name));
   if(st.isFile()){files++;bytes+=st.size;}}catch{}}}catch{}
 return {files,bytes};}
function uploadQuotaError(salonId,incomingBytes){
 const u=uploadUsage(salonId);
 if(u.files>=UPLOAD_QUOTA_FILES||u.bytes+incomingBytes>UPLOAD_QUOTA_BYTES)
  return 'Limite de fotos/vídeos deste salão atingido. Exclua algum arquivo antigo para enviar outro.';
 return null;}
// valida os bytes reais do vídeo (MP4/MOV ftyp, WebM EBML) e salva no
// volume, em uploads/<salon_id>, igual aos vídeos de fundo.
function saveVideoUpload(salonId,data,maxBytes){
 const m=String(data||'').match(/^data:video\/(mp4|webm|quicktime);base64,(.+)$/);
 if(!m)return {error:'Envie um vídeo MP4, WebM ou MOV (de preferência MP4, que toca em todo celular).'};
 const buf=Buffer.from(m[2],'base64');
 if(buf.length>maxBytes)return {error:`Vídeo muito grande, máximo ${Math.round(maxBytes/1024/1024)} MB. Use um vídeo curto, tipo story (uns 5 a 15 segundos).`};
 if(buf.length<1024)return {error:'Arquivo de vídeo inválido ou vazio.'};
 const isFtyp=buf.length>12&&buf.slice(4,8).toString()==='ftyp';
 const isWebm=buf[0]===0x1a&&buf[1]===0x45&&buf[2]===0xdf&&buf[3]===0xa3;
 if(m[1]==='webm'?!isWebm:!isFtyp)return {error:'Arquivo de vídeo inválido. Envie MP4, WebM ou MOV de verdade.'};
 const quota=uploadQuotaError(salonId,buf.length);
 if(quota)return {error:quota};
 const dir=path.join(uploadDir,String(salonId));fs.mkdirSync(dir,{recursive:true});
 const ext=m[1]==='quicktime'?'mov':m[1],name=crypto.randomBytes(12).toString('hex')+'.'+ext;
 fs.writeFileSync(path.join(dir,name),buf);
 return {url:`/uploads/${salonId}/${name}`};}
// apaga o arquivo do volume se era upload deste salão e ninguém mais usa
// (vídeo de fundo, serviço ou pacote)
function cleanupUploadedVideo(salonId,url){
 const m=String(url||'').match(new RegExp('^/uploads/'+salonId+'/([a-f0-9]+\\.(?:mp4|webm|mov))$'));
 if(!m)return;
 const used=db.prepare('SELECT id FROM hero_videos WHERE url=?').get(url)
  ||db.prepare('SELECT id FROM services WHERE video_url=?').get(url)
  ||db.prepare('SELECT id FROM packages WHERE video_url=?').get(url);
 if(!used){try{fs.unlinkSync(path.join(uploadDir,String(salonId),m[1]));}catch(e){}}}
// item agendável: serviço OU pacote (preço/duração próprios, nome gravado)
function bookableItem(salonId,body,activeOnly){
 if(body&&body.package_id){
  const pk=db.prepare(`SELECT * FROM packages WHERE id=? AND salon_id=?${activeOnly?' AND active=1':''}`).get(body.package_id,salonId);
  if(!pk)return null;const out=packageOut(pk,salonId);
  return {kind:'package',id:pk.id,service_id:out.service_ids[0]||0,package_id:pk.id,
   name:pk.name,price_cents:pk.price_cents,duration:pk.duration};}
 const svc=db.prepare(`SELECT * FROM services WHERE id=? AND salon_id=?${activeOnly?' AND active=1':''}`).get(body&&body.service_id,salonId);
 if(!svc)return null;
 return {kind:'service',id:svc.id,service_id:svc.id,package_id:null,
  name:svc.name,price_cents:svc.price_cents,duration:svc.duration};}
const normCode=v=>clean(v,40).toUpperCase().replace(/\s+/g,'');
// código gerado: 10 caracteres de alfabeto sem ambíguos (sem 0/O/1/I/L),
// sorteados com crypto — não dá para adivinhar testando.
const CODE_ALPHABET='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function genCode(prefix){let code;do{
  code=prefix+'-'+[...crypto.randomBytes(10)].map(b=>CODE_ALPHABET[b%CODE_ALPHABET.length]).join('');}
 while(db.prepare('SELECT id FROM coupons WHERE code=?').get(code)||db.prepare('SELECT id FROM gift_vouchers WHERE code=?').get(code));return code;}
// código manual da dona: mínimo 8 caracteres (letras/números/hífen).
// Código curto antigo já gravado continua valendo no uso; só não cria
// nem troca para outro curto.
const validManualCode=code=>/^[A-Z0-9][A-Z0-9-]{7,39}$/.test(code);
const CODE_ERROR='Código precisa ter pelo menos 8 caracteres (letras, números ou hífen), ou deixe vazio para gerar um.';
// calcula cupom+vale sobre o preço, sem gravar nada. Erro bonito e claro
// para código vencido/esgotado/pausado/de outro salão (não existe aqui).
function discountQuote(salonId,originalCents,body,apptDate){
 let coupon=null,voucher=null,couponDiscount=0,voucherUse=0;
 const cc=normCode(body&&body.coupon_code),vc=normCode(body&&body.voucher_code);
 const today=new Date().toISOString().slice(0,10),refDate=apptDate||today;
 if(cc){coupon=db.prepare('SELECT * FROM coupons WHERE salon_id=? AND code=?').get(salonId,cc);
  if(!coupon)return {error:'Cupom não encontrado. Confira o código e tente de novo.'};
  if(!coupon.active)return {error:'Esse cupom está pausado no momento.'};
  if(coupon.expires_date&&refDate>coupon.expires_date)return {error:'Esse cupom já venceu.'};
  if(coupon.max_uses!=null&&coupon.used_count>=coupon.max_uses)return {error:'Esse cupom já foi todo usado.'};
  couponDiscount=coupon.kind==='percent'?Math.round(originalCents*coupon.value/100):Math.min(coupon.value,originalCents);}
 const afterCoupon=originalCents-couponDiscount;
 if(vc){voucher=db.prepare('SELECT * FROM gift_vouchers WHERE salon_id=? AND code=?').get(salonId,vc);
  if(!voucher)return {error:'Vale-presente não encontrado. Confira o código e tente de novo.'};
  if(!voucher.active)return {error:'Esse vale-presente está pausado no momento.'};
  if(voucher.expires_date&&refDate>voucher.expires_date)return {error:'Esse vale-presente já venceu.'};
  if(voucher.balance_cents<=0)return {error:'Esse vale-presente já foi todo usado.'};
  voucherUse=Math.min(voucher.balance_cents,afterCoupon);}
 return {coupon,voucher,coupon_discount_cents:couponDiscount,voucher_cents:voucherUse,
  discount_cents:couponDiscount+voucherUse,final_cents:afterCoupon-voucherUse,
  voucher_balance_after:voucher?voucher.balance_cents-voucherUse:null};}
// grava o uso (dentro da mesma transação do agendamento)
function applyDiscount(apptId,salonId,q){
 if(q.coupon)db.prepare('UPDATE coupons SET used_count=used_count+1 WHERE id=?').run(q.coupon.id);
 if(q.voucher&&q.voucher_cents>0){
  db.prepare('UPDATE gift_vouchers SET balance_cents=balance_cents-? WHERE id=?').run(q.voucher_cents,q.voucher.id);
  db.prepare('INSERT INTO gift_voucher_uses(voucher_id,salon_id,appointment_id,amount_cents) VALUES(?,?,?,?)')
   .run(q.voucher.id,salonId,apptId,q.voucher_cents);}}
// cancelar devolve cupom e saldo do vale, uma vez só
function revertDiscount(a){
 if(a.coupon_id)db.prepare('UPDATE coupons SET used_count=MAX(0,used_count-1) WHERE id=?').run(a.coupon_id);
 if(a.voucher_id&&a.voucher_cents>0){
  const use=db.prepare('SELECT * FROM gift_voucher_uses WHERE appointment_id=? AND reversed=0').get(a.id);
  if(use){db.prepare('UPDATE gift_voucher_uses SET reversed=1 WHERE id=?').run(use.id);
   db.prepare('UPDATE gift_vouchers SET balance_cents=MIN(amount_cents,balance_cents+?) WHERE id=?').run(use.amount_cents,a.voucher_id);}}
 if(a.coupon_id||a.voucher_id)
  db.prepare("UPDATE appointments SET coupon_id=NULL,voucher_id=NULL WHERE id=?").run(a.id);}
function reviewsSummary(salonId){
 const agg=db.prepare('SELECT COUNT(*) c,COALESCE(AVG(rating),0) avg FROM reviews WHERE salon_id=?').get(salonId);
 const list=db.prepare(`SELECT r.id,r.rating,r.comment,r.display_name,r.created,
  COALESCE(NULLIF(a.item_name,''),sv.name,'') service_name
  FROM reviews r JOIN appointments a ON a.id=r.appointment_id
  LEFT JOIN services sv ON sv.id=a.service_id
  WHERE r.salon_id=? ORDER BY r.id DESC LIMIT 30`).all(salonId);
 return {count:agg.c,average:agg.c?Math.round(agg.avg*10)/10:0,reviews:list};}
const couponOut=c=>({...c,remaining_uses:c.max_uses==null?null:Math.max(0,c.max_uses-c.used_count)});
const voucherOut=v=>({...v,used_cents:v.amount_cents-v.balance_cents,
 uses:db.prepare('SELECT amount_cents,reversed,created,appointment_id FROM gift_voucher_uses WHERE voucher_id=? ORDER BY id').all(v.id)});
const marcarUltimoLoginDona=id=>{try{db.prepare('UPDATE users SET last_login_at=? WHERE id=?')
 .run(new Date().toISOString(),id);}catch{}};
app.get('/api/health',(req,res)=>res.json({ok:true,app:'bella-agenda'}));
app.post('/api/auth/signup',(req,res)=>{if(!rate('signup:'+req.ip,10,15*60e3)){logEvento('cadastro_dona_limitado',{ip:req.ip});return res.status(429).json({error:'Muitas tentativas. Aguarde.'});}
 if(!aceiteOk(req.body))return res.status(400).json({error:ERRO_ACEITE});
 const email=clean(req.body.email,120).toLowerCase(),pass=String(req.body.password||'');
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||!validPassword(pass))return res.status(400).json({error:PASSWORD_ERROR});
 // erro genérico igual: não revela se o e-mail já é de dona ou de cliente.
 // E-mail do administrador também cai aqui: cadastro por senha dele é
 // travado (admin novo só pelo Google verificado), sem revelar o motivo.
 if(isAdminEmail(email)
  ||db.prepare('SELECT id FROM users WHERE email=?').get(email)
  ||db.prepare('SELECT id FROM customers WHERE email=?').get(email)){
  logEvento('cadastro_dona_recusado',{ip:req.ip,email});
  return res.status(400).json({error:'Não foi possível criar a conta com esses dados.'});}
 const r=db.prepare("INSERT INTO users(email,pass,role,terms_accepted_at,terms_version) VALUES(?,?,'owner',?,?)").run(email,bcrypt.hashSync(pass,10),aceiteAgora(),TERMOS_VERSAO);
 const u=db.prepare('SELECT * FROM users WHERE id=?').get(Number(r.lastInsertRowid));
 marcarUltimoLoginDona(u.id);
 logEvento('cadastro_dona',{ip:req.ip,user_id:u.id,email});
 res.json({token:signOwner(u),email,role:'owner'});});
app.post('/api/auth/login',(req,res)=>{const email=clean(req.body.email,120).toLowerCase();
 if(!rate('login:'+req.ip+':'+email,10,15*60e3)){logEvento('login_dona_limitado',{ip:req.ip,email});return res.status(429).json({error:'Muitas tentativas. Aguarde 15 minutos.'});}
 const u=db.prepare('SELECT * FROM users WHERE email=?').get(email);
 const pass=String(req.body.password||'');
 // conta só-Google (pass '') não entra por senha: erro genérico igual
 const ok=!!(u&&u.pass&&pass.length<=128&&bcrypt.compareSync(pass,u.pass));
 if(!ok){logEvento('login_dona_falha',{ip:req.ip,email});
  return res.status(401).json({error:'E-mail ou senha incorretos.'});}
 marcarUltimoLoginDona(u.id);
 logEvento('login_dona',{ip:req.ip,user_id:u.id,email,admin:isAdminUser(u)});
 res.json({token:signOwner(u),email:u.email,role:isAdminUser(u)?'admin':'owner'});});
app.get('/api/auth/me',auth,(req,res)=>{
 const{id,email,role}=req.user;res.json({id,email,role});});
// sair revoga a sessão no servidor: sobe a versão e todo token antigo
// da conta (inclusive copiado) para de valer na hora.
app.post('/api/auth/logout',auth,(req,res)=>{
 db.prepare('UPDATE users SET session_version=session_version+1 WHERE id=?').run(req.user.id);
 logEvento('logout_dona',{ip:req.ip,user_id:req.user.id,email:req.user.email});
 res.json({ok:true});});
// ---- login com Google (OAuth) ----
// Só existe com GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET nas variáveis
// do servidor; sem elas, o botão nem aparece e a rota não abre. O
// segredo nunca vai para o navegador nem para o código. Sem Apple.
function googleConfig(){
 const id=clean(process.env.GOOGLE_CLIENT_ID,200),secret=String(process.env.GOOGLE_CLIENT_SECRET||'');
 return id&&secret?{id,secret}:null;}
// endereços do Google; nos testes locais, um mock em 127.0.0.1 pode
// substituir token/userinfo — outro domínio qualquer é ignorado.
function googleEndpoint(envVal,fallback){
 return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(String(envVal||''))?envVal:fallback;}
const googleTokenUrl=()=>googleEndpoint(process.env.GOOGLE_TOKEN_URL,'https://oauth2.googleapis.com/token');
const googleUserinfoUrl=()=>googleEndpoint(process.env.GOOGLE_USERINFO_URL,'https://openidconnect.googleapis.com/v1/userinfo');
const googleHttps=req=>req.secure||req.headers['x-forwarded-proto']==='https';
// endereço registrado no Google:
// https://bella-agenda-production-4bdc85a0.up.railway.app/api/auth/google/callback
const googleRedirectUri=req=>(googleHttps(req)?'https':'http')+'://'+req.get('host')+'/api/auth/google/callback';
function googleCookie(req,res,value,maxAge){
 res.setHeader('Set-Cookie','ba_google_nonce='+value+'; HttpOnly; SameSite=Lax; Path=/api/auth/google; Max-Age='+maxAge+(googleHttps(req)?'; Secure':''));}
function googleBack(res,para,salao,params){
 const dest=para==='cliente'
  ?'/salao.html'+(salao?'?r='+encodeURIComponent(salao):'')
  :'/auth.html';
 res.redirect(302,dest+'#'+new URLSearchParams(params).toString());}
app.get('/api/auth/opcoes',(req,res)=>res.json({google:!!googleConfig()}));
app.get('/api/auth/google',(req,res)=>{
 const cfg=googleConfig();
 if(!cfg)return res.status(404).json({error:'Entrada com Google não está disponível.'});
 if(!rate('google-start:'+req.ip,20,15*60e3))return res.status(429).json({error:'Muitas tentativas. Aguarde um pouco.'});
 const para=req.query.para==='cliente'?'cliente':'dona';
 // retorno só para salão que existe (nada de endereço livre = open redirect)
 let salao='';
 if(para==='cliente'&&/^[a-z0-9-]{1,80}$/.test(String(req.query.salao||''))){
  const s=db.prepare('SELECT slug FROM salons WHERE slug=?').get(req.query.salao);
  if(s)salao=s.slug;}
 // aceite marcado na tela antes de ir ao Google: sem ele, nem começa
 // (o Google pode criar conta nova, então o aceite é antes, visível)
 if(req.query.aceite!=='1')return googleBack(res,para,salao,{google_erro:'aceite'});
 const nonce=crypto.randomBytes(24).toString('base64url');
 // state assinado (10 min) + cookie HttpOnly com o mesmo nonce: o
 // retorno só vale no navegador que começou a entrada (anti-CSRF).
 const state=sign({kind:'google-state',para,salao,nonce,aceite:TERMOS_VERSAO},10/1440);
 // PKCE: o verificador nasce do segredo do servidor + nonce, nunca
 // viaja no navegador; só o desafio (hash) vai para o Google.
 const verifier=crypto.createHmac('sha256',SECRET).update('google-pkce:'+nonce).digest('base64url');
 const challenge=crypto.createHash('sha256').update(verifier).digest('base64url');
 googleCookie(req,res,nonce,600);
 const q=new URLSearchParams({client_id:cfg.id,redirect_uri:googleRedirectUri(req),
  response_type:'code',scope:'openid email profile',state,
  code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'});
 res.redirect(302,'https://accounts.google.com/o/oauth2/v2/auth?'+q.toString());});
// vincula o sub do Google a uma conta que já existe pelo e-mail
// verificado; se a conta já é de OUTRA conta Google, recusa.
// A senha antiga dessa conta nunca foi confirmada (pode ser de um
// impostor que cadastrou o e-mail antes): ao vincular, a senha é
// invalidada e as sessões antigas são revogadas. A partir daí a conta
// entra pelo Google (sem senha nossa), igual conta criada pelo Google.
function googleLink(table,row,sub){
 if(row.google_sub&&row.google_sub!==sub)return false;
 if(!row.google_sub){
  try{db.prepare(`UPDATE ${table} SET google_sub=?,pass='',
    session_version=session_version+1 WHERE id=?`).run(sub,row.id);}
  catch{return false;}
  logEvento('google_vinculo_senha_invalidada',
   {tabela:table,conta_id:row.id,email:row.email});
  row.google_sub=sub;row.pass='';
  row.session_version=(row.session_version||0)+1;}
 return true;}
// entra ou cria a conta conforme de onde veio (dona ou cliente).
// E-mail verificado igual ao de conta existente = mesma conta.
function registrarAceiteGoogle(table,id){
 try{db.prepare(`UPDATE ${table} SET terms_accepted_at=?,terms_version=? WHERE id=?`)
  .run(aceiteAgora(),TERMOS_VERSAO,id);}catch{}}
function googleAccount(para,profile){
 const {sub,email,name}=profile;
 if(para==='dona'){
  let u=db.prepare('SELECT * FROM users WHERE google_sub=?').get(sub);
  if(!u){
   u=db.prepare('SELECT * FROM users WHERE email=?').get(email);
   if(u&&!googleLink('users',u,sub))return null;}
  if(!u){
   // e-mail/sub já é de cliente: não cria conta de dona por cima
   if(db.prepare('SELECT id FROM customers WHERE email=? OR google_sub=?').get(email,sub))return null;
   try{
    const r=db.prepare('INSERT INTO users(email,pass,role,google_sub) VALUES(?,?,?,?)')
     .run(email,'',roleForEmail(email),sub);
    u=db.prepare('SELECT * FROM users WHERE id=?').get(Number(r.lastInsertRowid));
   }catch{u=db.prepare('SELECT * FROM users WHERE google_sub=? OR email=?').get(sub,email);
    if(!u||!googleLink('users',u,sub))return null;}}
  registrarAceiteGoogle('users',u.id);marcarUltimoLoginDona(u.id);
  return {token:signOwner(u),tipo:'dona'};}
 let c=db.prepare('SELECT * FROM customers WHERE google_sub=?').get(sub);
 if(!c){
  c=db.prepare('SELECT * FROM customers WHERE email=?').get(email);
  if(c&&!googleLink('customers',c,sub))return null;}
 if(c){registrarAceiteGoogle('customers',c.id);registrarAceiteGoogle('customers',c.id);
 return {token:signCustomer(c),tipo:'cliente'};}
 // e-mail já é de uma dona: entra na conta dela mesma, sem duplicar
 // como cliente (a página do salão reconhece a dona daquele salão)
 let u=db.prepare('SELECT * FROM users WHERE google_sub=? OR email=?').get(sub,email);
 if(u){if(!googleLink('users',u,sub))return null;registrarAceiteGoogle('users',u.id);marcarUltimoLoginDona(u.id);return {token:signOwner(u),tipo:'dona'};}
 try{
  const r=db.prepare('INSERT INTO customers(email,pass,name,phone,birthday,google_sub) VALUES(?,?,?,?,?,?)')
   .run(email,'',name,'','',sub);
  c=db.prepare('SELECT * FROM customers WHERE id=?').get(Number(r.lastInsertRowid));
 }catch{c=db.prepare('SELECT * FROM customers WHERE google_sub=? OR email=?').get(sub,email);
  if(!c||!googleLink('customers',c,sub))return null;}
 return {token:signCustomer(c),tipo:'cliente'};}
app.get('/api/auth/google/callback',async(req,res)=>{
 googleCookie(req,res,'',0); // nonce vale uma vez só
 const st=verify(req.query.state);
 const para=st&&st.kind==='google-state'&&st.para==='cliente'?'cliente':'dona';
 const salao=st&&typeof st.salao==='string'&&/^[a-z0-9-]{1,80}$/.test(st.salao)?st.salao:'';
 const fail=tipo=>{logEvento('login_google_falha',{ip:req.ip,para,tipo});
  return googleBack(res,para,salao,{google_erro:tipo});};
 if(!rate('google-callback:'+req.ip,20,15*60e3))return fail('falhou');
 const cfg=googleConfig();
 if(!cfg||!st||st.kind!=='google-state'||!st.nonce||st.aceite!==TERMOS_VERSAO)return fail('falhou');
 // o retorno tem que ser no mesmo navegador que começou (cookie)
 const cookieNonce=(String(req.headers.cookie||'').match(/(?:^|;\s*)ba_google_nonce=([^;]*)/)||[])[1]||'';
 const a=Buffer.from(cookieNonce),b=Buffer.from(String(st.nonce));
 if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return fail('falhou');
 // state vale uma vez só: a primeira volta consome o nonce (mesmo se
 // cancelar/falhar depois); repetir a mesma volta é recusado.
 db.prepare('DELETE FROM google_state_uses WHERE expires_at<=?').run(Date.now());
 try{db.prepare('INSERT INTO google_state_uses(nonce_hash,expires_at) VALUES(?,?)')
  .run(crypto.createHash('sha256').update(String(st.nonce)).digest('hex'),st.exp);}
 catch{return fail('falhou');}
 if(req.query.error)return fail(req.query.error==='access_denied'?'cancelado':'falhou');
 const code=clean(req.query.code,512);
 if(!code)return fail('falhou');
 try{
  const verifier=crypto.createHmac('sha256',SECRET).update('google-pkce:'+st.nonce).digest('base64url');
  const tokRes=await fetch(googleTokenUrl(),{method:'POST',
   headers:{'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({code,client_id:cfg.id,client_secret:cfg.secret,
    redirect_uri:googleRedirectUri(req),grant_type:'authorization_code',code_verifier:verifier}),
   signal:AbortSignal.timeout(10000)});
  const tok=await tokRes.json().catch(()=>({}));
  if(!tokRes.ok||!tok.access_token)return fail('falhou');
  const infoRes=await fetch(googleUserinfoUrl(),{
   headers:{Authorization:'Bearer '+tok.access_token},
   signal:AbortSignal.timeout(10000)});
  const info=await infoRes.json().catch(()=>({}));
  const email=clean(info.email,120).toLowerCase(),sub=clean(info.sub,255);
  // só e-mail que o Google confirmou como verificado entra/vincula
  if(!infoRes.ok||!sub||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
   ||!(info.email_verified===true||info.email_verified==='true'))return fail('falhou');
  const conta=googleAccount(para,{sub,email,name:clean(info.name,100)});
  if(!conta)return fail('falhou');
  logEvento('login_google',{ip:req.ip,para,tipo:conta.tipo,email});
  // token vai no fragmento (#), que não viaja para servidor nem log;
  // a página guarda e apaga o fragmento do endereço na hora.
  googleBack(res,para,salao,{google_token:conta.token,google_tipo:conta.tipo});
 }catch{return fail('falhou');}});
// ---- conta da cliente (igual ao Nobre: boas-vindas, entrar/criar conta,
// agendar sem login continua funcionando) ----
const customerOut=c=>({id:c.id,email:c.email,name:c.name,phone:c.phone,birthday:c.birthday,
 has_password:c.has_password!==undefined?!!c.has_password:!!c.pass});
app.post('/api/cliente/cadastro',(req,res)=>{
 if(!rate('cliente-signup:'+req.ip,10,15*60e3)){logEvento('cadastro_cliente_limitado',{ip:req.ip});return res.status(429).json({error:'Muitas tentativas. Aguarde um pouco.'});}
 if(!aceiteOk(req.body))return res.status(400).json({error:ERRO_ACEITE});
 const email=clean(req.body.email,120).toLowerCase(),pass=String(req.body.password||'');
 const name=clean(req.body.name,100),phone=clean(req.body.phone,30);
 const birthday=req.body.birthday?clean(req.body.birthday,10):'';
 if(!name||phone.replace(/\D/g,'').length<8)
  return res.status(400).json({error:'Informe seu nome e WhatsApp.'});
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||!validPassword(pass))
  return res.status(400).json({error:PASSWORD_ERROR});
 if(birthday&&!validBirthday(birthday))
  return res.status(400).json({error:'Data de nascimento inválida.'});
 // erro genérico: não revela se o e-mail já é de cliente ou de dona.
 // E-mail do administrador também não vira conta de cliente por senha
 // (senão travaria a criação da conta admin pelo Google).
 if(isAdminEmail(email)
  ||db.prepare('SELECT id FROM customers WHERE email=?').get(email)
  ||db.prepare('SELECT id FROM users WHERE email=?').get(email)){
  logEvento('cadastro_cliente_recusado',{ip:req.ip,email});
  return res.status(400).json({error:'Não foi possível criar a conta com esses dados. Se você já tem conta, toque em Entrar.'});}
 const r=db.prepare('INSERT INTO customers(email,pass,name,phone,birthday,terms_accepted_at,terms_version) VALUES(?,?,?,?,?,?,?)')
  .run(email,bcrypt.hashSync(pass,10),name,phone,birthday,aceiteAgora(),TERMOS_VERSAO);
 const c=db.prepare('SELECT * FROM customers WHERE id=?').get(Number(r.lastInsertRowid));
 logEvento('cadastro_cliente',{ip:req.ip,customer_id:c.id,email});
 res.json({token:signCustomer(c),customer:customerOut(c)});});
app.post('/api/cliente/entrar',(req,res)=>{
 const email=clean(req.body.email,120).toLowerCase();
 if(!rate('cliente-login:'+req.ip+':'+email,10,15*60e3)){
  logEvento('login_cliente_limitado',{ip:req.ip,email});
  return res.status(429).json({error:'Muitas tentativas. Aguarde 15 minutos e tente de novo.'});}
 const c=db.prepare('SELECT * FROM customers WHERE email=?').get(email);
 const pass=String(req.body.password||'');
 // conta só-Google (pass '') não entra por senha: erro genérico igual
 const ok=!!(c&&c.pass&&pass.length<=128&&bcrypt.compareSync(pass,c.pass));
 if(!ok){logEvento('login_cliente_falha',{ip:req.ip,email});
  return res.status(401).json({error:'E-mail ou senha incorretos.'});}
 logEvento('login_cliente',{ip:req.ip,customer_id:c.id,email});
 res.json({token:signCustomer(c),customer:customerOut(c)});});
// sair revoga a sessão da cliente no servidor (todos os tokens antigos)
app.post('/api/cliente/sair',customerAuth,(req,res)=>{
 db.prepare('UPDATE customers SET session_version=session_version+1 WHERE id=?').run(req.customer.id);
 logEvento('logout_cliente',{ip:req.ip,customer_id:req.customer.id,email:req.customer.email});
 res.json({ok:true});});
app.get('/api/cliente/eu',customerAuth,(req,res)=>{
 const appointments=db.prepare(`SELECT a.id,a.date,a.time,a.duration,a.status,a.cancel_token,
  COALESCE(NULLIF(a.item_name,''),sv.name,'(serviço excluído)') service_name,
  COALESCE(a.price_cents,sv.price_cents,0) price_cents,
  p.name professional_name,s.name salon_name,s.slug,s.address,
  (SELECT rating FROM reviews WHERE appointment_id=a.id) review_rating
  FROM appointments a LEFT JOIN services sv ON sv.id=a.service_id
  LEFT JOIN professionals p ON p.id=a.professional_id
  JOIN salons s ON s.id=a.salon_id
  WHERE a.customer_id=? ORDER BY a.date DESC,a.time DESC`).all(req.customer.id)
  .map(a=>({...a,token:a.cancel_token,cancel_token:undefined}));
 res.json({customer:customerOut(req.customer),appointments});});
app.put('/api/cliente/eu',customerAuth,(req,res)=>{
 const name=clean(req.body.name,100),phone=clean(req.body.phone,30);
 const birthday=req.body.birthday?clean(req.body.birthday,10):'';
 if(!name||phone.replace(/\D/g,'').length<8)
  return res.status(400).json({error:'Informe seu nome e WhatsApp.'});
 if(birthday&&!validBirthday(birthday))
  return res.status(400).json({error:'Data de nascimento inválida.'});
 db.prepare('UPDATE customers SET name=?,phone=?,birthday=? WHERE id=?')
  .run(name,phone,birthday,req.customer.id);
 res.json({ok:true,customer:customerOut(db.prepare('SELECT * FROM customers WHERE id=?').get(req.customer.id))});});
// cliente apaga a própria conta: some a conta e os dados pessoais dos
// agendamentos antigos (relatório do salão fica, sem nome/telefone dela)
app.delete('/api/cliente/eu',customerAuth,(req,res)=>{
 if(!rate('cliente-delete:'+req.ip+':'+req.customer.id,5,15*60e3))
  return res.status(429).json({error:'Muitas tentativas. Aguarde um pouco.'});
 const c=db.prepare('SELECT * FROM customers WHERE id=?').get(req.customer.id);
 // conta só-Google não tem senha nossa: a sessão logada já confirma
 if(c.pass&&(String(req.body.password||'').length>128||!bcrypt.compareSync(String(req.body.password||''),c.pass)))
  return res.status(401).json({error:'Senha incorreta. Sua conta não foi apagada.'});
 const digits=String(c.phone||'').replace(/\D/g,'');
 db.exec('BEGIN IMMEDIATE');
 try{
  // avaliação primeiro, enquanto o agendamento ainda aponta para ela:
  // nome vira 'Cliente' e o comentário (que pode identificar) some;
  // nota e serviço ficam só para a média do salão.
  db.prepare(`UPDATE reviews SET display_name='Cliente',comment=''
   WHERE appointment_id IN (SELECT id FROM appointments WHERE customer_id=?)`).run(c.id);
  db.prepare(`UPDATE appointments SET customer_id=NULL,client_name='Cliente excluída',
   client_phone='',client_birthday='',cancel_token='' WHERE customer_id=?`).run(c.id);
  db.prepare('DELETE FROM waitlist WHERE customer_id=?').run(c.id);
  if(digits.length>=8)db.prepare('DELETE FROM client_profiles WHERE phone=?').run(digits);
  db.prepare('DELETE FROM customers WHERE id=?').run(c.id);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 res.json({ok:true});});
app.get('/api/salons/mine',auth,(req,res)=>{const salons=db.prepare('SELECT * FROM salons WHERE owner_id=?').all(req.user.id);
 // salão bloqueado: a dona só recebe o aviso (nome/endereço), sem
 // serviços, profissionais, pacotes nem vídeos — painel não abre.
 // O administrador recebe tudo, bloqueado ou não.
 res.json(salons.map(s=>s.blocked&&!isAdminUser(req.user)
  ?{id:s.id,name:s.name,slug:s.slug,blocked:1,services:[],professionals:[],packages:[],hero_videos:[]}
  :{...s,services:db.prepare('SELECT * FROM services WHERE salon_id=? ORDER BY id').all(s.id),professionals:db.prepare('SELECT * FROM professionals WHERE salon_id=? ORDER BY id').all(s.id),packages:db.prepare('SELECT * FROM packages WHERE salon_id=? ORDER BY id').all(s.id).map(pk=>packageOut(pk,s.id)),hero_videos:heroVideos(s.id)}));});
// criar salão é só do administrador por enquanto: a dona comum não
// cria (senão cria vários); o admin cria e transfere para a conta dela
app.post('/api/salons',auth,(req,res)=>{
 if(!isAdminUser(req.user))return res.status(403).json({error:'Só o administrador pode criar salão por enquanto.'});
 const name=clean(req.body.name,100),slug=slugify(req.body.slug||name);
 if(!name||!slug)return res.status(400).json({error:'Informe o nome do salão.'});
 if(db.prepare('SELECT id FROM salons WHERE slug=?').get(slug))return res.status(400).json({error:'Esse endereço já está em uso, escolha outro.'});
 const instagram=normalizeInstagram(req.body.instagram);
 if(instagram===null)return res.status(400).json({error:'Instagram inválido. Use @perfil ou o link do perfil.'});
 const r=db.prepare('INSERT INTO salons(owner_id,name,slug,description,phone,address,instagram) VALUES(?,?,?,?,?,?,?)').run(req.user.id,name,slug,clean(req.body.description,300),clean(req.body.phone,30),clean(req.body.address,200),instagram);
 res.json({id:Number(r.lastInsertRowid),slug});});
app.put('/api/salons/:id',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const ot=/^\d{2}:\d{2}$/.test(req.body.open_time)?req.body.open_time:s.open_time,ct=/^\d{2}:\d{2}$/.test(req.body.close_time)?req.body.close_time:s.close_time;
 if(toMin(ct)<=toMin(ot))return res.status(400).json({error:'Horário de fechar precisa ser depois de abrir.'});
 const days=Array.isArray(req.body.work_days)?req.body.work_days.filter(d=>d>=0&&d<=6).join(','):s.work_days;
 const instagram=req.body.instagram===undefined?(s.instagram||''):normalizeInstagram(req.body.instagram);
 if(instagram===null)return res.status(400).json({error:'Instagram inválido. Use @perfil ou o link do perfil.'});
 const logoUrl=req.body.logo_url===undefined?(s.logo_url||''):clean(req.body.logo_url,500);
 if(!validImageUrl(logoUrl,s.id))
  return res.status(400).json({error:'Foto de capa inválida. Envie a foto ou use um link https.'});
 db.prepare('UPDATE salons SET name=?,description=?,phone=?,address=?,instagram=?,logo_url=?,open_time=?,close_time=?,slot_minutes=?,work_days=? WHERE id=?')
 .run(clean(req.body.name,100)||s.name,clean(req.body.description,300),clean(req.body.phone,30),clean(req.body.address,200),instagram,logoUrl,ot,ct,[15,30,60].includes(+req.body.slot_minutes)?+req.body.slot_minutes:s.slot_minutes,days||s.work_days,s.id);
 res.json({ok:true});});
app.post('/api/salons/:id/services',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const name=clean(req.body.name,100),price=Math.round(+req.body.price*100),dur=Math.min(480,Math.max(5,+req.body.duration||60));
 if(!name||!(price>0))return res.status(400).json({error:'Informe nome e preço do serviço.'});
 if(!validImageUrl(clean(req.body.photo_url,500),s.id))return res.status(400).json({error:'Foto inválida. Envie a foto ou use um link https.'});
 const videoUrl=clean(req.body.video_url,500);
 if(!validVideoUrl(videoUrl,s.id))return res.status(400).json({error:VIDEO_URL_ERROR});
 const r=db.prepare('INSERT INTO services(salon_id,name,description,price_cents,duration,category,photo_url,video_url) VALUES(?,?,?,?,?,?,?,?)').run(s.id,name,clean(req.body.description,300),price,dur,clean(req.body.category,40)||'Outros',clean(req.body.photo_url,500),videoUrl);
 res.json({id:Number(r.lastInsertRowid),video_url:videoUrl});});
app.put('/api/salons/:id/services/:sid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const cur=db.prepare('SELECT * FROM services WHERE id=? AND salon_id=?').get(req.params.sid,s.id);
 if(!cur)return res.status(404).json({error:'Serviço não encontrado.'});
 const price=Math.round(+req.body.price*100);if(!clean(req.body.name,100)||!(price>0))return res.status(400).json({error:'Informe nome e preço.'});
 if(!validImageUrl(clean(req.body.photo_url,500),s.id))return res.status(400).json({error:'Foto inválida. Envie a foto ou use um link https.'});
 // sem mandar video_url, mantém o atual; mandar vazio exclui o vídeo
 const videoUrl=req.body.video_url===undefined?(cur.video_url||''):clean(req.body.video_url,500);
 if(!validVideoUrl(videoUrl,s.id))return res.status(400).json({error:VIDEO_URL_ERROR});
 db.prepare('UPDATE services SET name=?,description=?,price_cents=?,duration=?,category=?,photo_url=?,video_url=?,active=? WHERE id=? AND salon_id=?').run(clean(req.body.name,100),clean(req.body.description,300),price,Math.min(480,Math.max(5,+req.body.duration||60)),clean(req.body.category,40)||'Outros',clean(req.body.photo_url,500),videoUrl,req.body.active===0||req.body.active===false?0:1,req.params.sid,s.id);
 if(cur.video_url&&cur.video_url!==videoUrl)cleanupUploadedVideo(s.id,cur.video_url);
 res.json({ok:true,video_url:videoUrl});});
app.delete('/api/salons/:id/services/:sid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const cur=db.prepare('SELECT video_url FROM services WHERE id=? AND salon_id=?').get(req.params.sid,s.id);
 db.prepare('DELETE FROM services WHERE id=? AND salon_id=?').run(req.params.sid,s.id);
 if(cur&&cur.video_url)cleanupUploadedVideo(s.id,cur.video_url);
 res.json({ok:true});});
app.post('/api/salons/:id/professionals',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 if(!clean(req.body.name,100))return res.status(400).json({error:'Informe o nome da profissional.'});
 const photoUrl=clean(req.body.photo_url,500);
 if(!validImageUrl(photoUrl,s.id))
  return res.status(400).json({error:'Foto da profissional inválida. Envie a foto ou use um link https.'});
 const r=db.prepare('INSERT INTO professionals(salon_id,name,specialty,photo_url) VALUES(?,?,?,?)').run(s.id,clean(req.body.name,100),clean(req.body.specialty,100),photoUrl);
 res.json({id:Number(r.lastInsertRowid)});});
app.put('/api/salons/:id/professionals/:pid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 if(!clean(req.body.name,100))return res.status(400).json({error:'Informe o nome da profissional.'});
 const curProf=db.prepare('SELECT photo_url FROM professionals WHERE id=? AND salon_id=?').get(req.params.pid,s.id);
 if(!curProf)return res.status(404).json({error:'Profissional não encontrada.'});
 const photoUrl=req.body.photo_url===undefined?(curProf.photo_url||''):clean(req.body.photo_url,500);
 if(!validImageUrl(photoUrl,s.id))
  return res.status(400).json({error:'Foto da profissional inválida. Envie a foto ou use um link https.'});
 const r=db.prepare('UPDATE professionals SET name=?,specialty=?,photo_url=?,active=? WHERE id=? AND salon_id=?').run(clean(req.body.name,100),clean(req.body.specialty,100),photoUrl,req.body.active===0||req.body.active===false?0:1,req.params.pid,s.id);
 if(!r.changes)return res.status(404).json({error:'Profissional não encontrada.'});res.json({ok:true});});
app.delete('/api/salons/:id/professionals/:pid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;db.prepare('DELETE FROM professionals WHERE id=? AND salon_id=?').run(req.params.pid,s.id);res.json({ok:true});});
function packageBody(s,req){
 const name=clean(req.body.name,100),price=Math.round(+req.body.price*100);
 const dur=Math.min(600,Math.max(5,+req.body.duration||60));
 const ids=Array.isArray(req.body.service_ids)?[...new Set(req.body.service_ids.map(Number).filter(Boolean))]:[];
 const valid=ids.filter(id=>db.prepare('SELECT id FROM services WHERE id=? AND salon_id=?').get(id,s.id));
 if(!name||!(price>0))return {error:'Informe nome e preço do pacote.'};
 if(!valid.length)return {error:'Escolha pelo menos um serviço incluso no pacote.'};
 if(!validImageUrl(clean(req.body.photo_url,500),s.id))return {error:'Foto inválida. Envie a foto ou use um link https.'};
 const video_url=req.body.video_url===undefined?undefined:clean(req.body.video_url,500);
 if(video_url!==undefined&&!validVideoUrl(video_url,s.id))return {error:VIDEO_URL_ERROR};
 return {name,price,dur,ids:valid,description:clean(req.body.description,300),photo_url:clean(req.body.photo_url,500),
  video_url,active:req.body.active===0||req.body.active===false?0:1};}
app.post('/api/salons/:id/packages',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const b=packageBody(s,req);if(b.error)return res.status(400).json({error:b.error});
 const r=db.prepare('INSERT INTO packages(salon_id,name,description,price_cents,duration,photo_url,video_url,service_ids,active) VALUES(?,?,?,?,?,?,?,?,?)')
 .run(s.id,b.name,b.description,b.price,b.dur,b.photo_url,b.video_url||'',JSON.stringify(b.ids),b.active);
 res.json({id:Number(r.lastInsertRowid),video_url:b.video_url||''});});
app.put('/api/salons/:id/packages/:pid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const cur=db.prepare('SELECT * FROM packages WHERE id=? AND salon_id=?').get(req.params.pid,s.id);
 if(!cur)return res.status(404).json({error:'Pacote não encontrado.'});
 const b=packageBody(s,req);if(b.error)return res.status(400).json({error:b.error});
 // sem mandar video_url, mantém o atual; mandar vazio exclui o vídeo
 const videoUrl=b.video_url===undefined?(cur.video_url||''):b.video_url;
 db.prepare('UPDATE packages SET name=?,description=?,price_cents=?,duration=?,photo_url=?,video_url=?,service_ids=?,active=? WHERE id=? AND salon_id=?')
 .run(b.name,b.description,b.price,b.dur,b.photo_url,videoUrl,JSON.stringify(b.ids),b.active,req.params.pid,s.id);
 if(cur.video_url&&cur.video_url!==videoUrl)cleanupUploadedVideo(s.id,cur.video_url);
 res.json({ok:true,video_url:videoUrl});});
app.delete('/api/salons/:id/packages/:pid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const cur=db.prepare('SELECT video_url FROM packages WHERE id=? AND salon_id=?').get(req.params.pid,s.id);
 db.prepare('DELETE FROM packages WHERE id=? AND salon_id=?').run(req.params.pid,s.id);
 if(cur&&cur.video_url)cleanupUploadedVideo(s.id,cur.video_url);
 res.json({ok:true});});

// ---- cupons, vale-presente, avaliações e fila de espera (painel) ----
function couponBody(req,curCode=''){
 const code=normCode(req.body.code),kind=req.body.kind==='fixed'?'fixed':'percent';
 if(code&&code!==curCode&&!validManualCode(code))return {error:CODE_ERROR};
 let value;
 if(kind==='percent'){value=Math.round(+req.body.value);if(!(value>=1&&value<=100))return {error:'Desconto em % precisa ser de 1 a 100.'};}
 else{value=Math.round(+req.body.value*100);if(!(value>0))return {error:'Informe o valor do desconto em R$.'};}
 const expires=req.body.expires_date?clean(req.body.expires_date,10):'';
 if(expires&&!/^\d{4}-\d{2}-\d{2}$/.test(expires))return {error:'Validade inválida.'};
 let maxUses=null;
 if(req.body.max_uses!==''&&req.body.max_uses!=null){maxUses=Math.round(+req.body.max_uses);
  if(!(maxUses>=1))return {error:'Limite de uso precisa ser pelo menos 1, ou vazio para ilimitado.'};}
 return {code,kind,value,expires,maxUses,active:req.body.active===0||req.body.active===false?0:1};}
app.post('/api/salons/:id/coupons',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const b=couponBody(req);if(b.error)return res.status(400).json({error:b.error});
 const code=b.code||genCode('CUPOM');
 if(db.prepare('SELECT id FROM coupons WHERE salon_id=? AND code=?').get(s.id,code))
  return res.status(400).json({error:'Já existe um cupom com esse código neste salão.'});
 const r=db.prepare('INSERT INTO coupons(salon_id,code,kind,value,expires_date,max_uses,active) VALUES(?,?,?,?,?,?,?)')
  .run(s.id,code,b.kind,b.value,b.expires,b.maxUses,b.active);
 res.json(couponOut(db.prepare('SELECT * FROM coupons WHERE id=?').get(Number(r.lastInsertRowid))));});
app.put('/api/salons/:id/coupons/:cid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const cur=db.prepare('SELECT * FROM coupons WHERE id=? AND salon_id=?').get(req.params.cid,s.id);
 if(!cur)return res.status(404).json({error:'Cupom não encontrado.'});
 const b=couponBody(req,cur.code);if(b.error)return res.status(400).json({error:b.error});
 const code=b.code||cur.code;
 if(code!==cur.code&&db.prepare('SELECT id FROM coupons WHERE salon_id=? AND code=?').get(s.id,code))
  return res.status(400).json({error:'Já existe um cupom com esse código neste salão.'});
 db.prepare('UPDATE coupons SET code=?,kind=?,value=?,expires_date=?,max_uses=?,active=? WHERE id=?')
  .run(code,b.kind,b.value,b.expires,b.maxUses,b.active,cur.id);
 res.json(couponOut(db.prepare('SELECT * FROM coupons WHERE id=?').get(cur.id)));});
app.delete('/api/salons/:id/coupons/:cid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 db.prepare('DELETE FROM coupons WHERE id=? AND salon_id=?').run(req.params.cid,s.id);res.json({ok:true});});
app.post('/api/salons/:id/gift-vouchers',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const amount=Math.round(+req.body.amount*100);
 if(!(amount>0))return res.status(400).json({error:'Informe o valor do vale-presente.'});
 const expires=req.body.expires_date?clean(req.body.expires_date,10):'';
 if(expires&&!/^\d{4}-\d{2}-\d{2}$/.test(expires))return res.status(400).json({error:'Validade inválida.'});
 const manualCode=normCode(req.body.code);
 if(manualCode&&!validManualCode(manualCode))return res.status(400).json({error:CODE_ERROR});
 const code=manualCode||genCode('VALE');
 if(db.prepare('SELECT id FROM gift_vouchers WHERE salon_id=? AND code=?').get(s.id,code))
  return res.status(400).json({error:'Já existe um vale com esse código neste salão.'});
 const r=db.prepare('INSERT INTO gift_vouchers(salon_id,code,amount_cents,balance_cents,recipient_name,buyer_name,expires_date,active) VALUES(?,?,?,?,?,?,?,1)')
  .run(s.id,code,amount,amount,clean(req.body.recipient_name,100),clean(req.body.buyer_name,100),expires);
 res.json(voucherOut(db.prepare('SELECT * FROM gift_vouchers WHERE id=?').get(Number(r.lastInsertRowid))));});
app.put('/api/salons/:id/gift-vouchers/:vid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const cur=db.prepare('SELECT * FROM gift_vouchers WHERE id=? AND salon_id=?').get(req.params.vid,s.id);
 if(!cur)return res.status(404).json({error:'Vale-presente não encontrado.'});
 const expires=req.body.expires_date===undefined?cur.expires_date:clean(req.body.expires_date,10);
 if(expires&&!/^\d{4}-\d{2}-\d{2}$/.test(expires))return res.status(400).json({error:'Validade inválida.'});
 db.prepare('UPDATE gift_vouchers SET recipient_name=?,buyer_name=?,expires_date=?,active=? WHERE id=?')
  .run(req.body.recipient_name===undefined?cur.recipient_name:clean(req.body.recipient_name,100),
   req.body.buyer_name===undefined?cur.buyer_name:clean(req.body.buyer_name,100),expires,
   req.body.active===0||req.body.active===false?0:1,cur.id);
 res.json(voucherOut(db.prepare('SELECT * FROM gift_vouchers WHERE id=?').get(cur.id)));});
app.delete('/api/salons/:id/gift-vouchers/:vid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const cur=db.prepare('SELECT * FROM gift_vouchers WHERE id=? AND salon_id=?').get(req.params.vid,s.id);
 if(!cur)return res.status(404).json({error:'Vale-presente não encontrado.'});
 if(cur.balance_cents!==cur.amount_cents)
  return res.status(400).json({error:'Esse vale já foi usado, não dá para excluir. Pause ele se não quiser mais aceitar.'});
 db.prepare('DELETE FROM gift_vouchers WHERE id=?').run(cur.id);res.json({ok:true});});
// fila de espera no painel: ver, chamar no WhatsApp (um toque), concluir
app.post('/api/salons/:id/waitlist/:wid/status',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const status=['aguardando','chamada','agendou','removida'].includes(req.body.status)?req.body.status:null;
 if(!status)return res.status(400).json({error:'Status inválido.'});
 const r=db.prepare(`UPDATE waitlist SET status=?,contacted_at=CASE WHEN ?='chamada' THEN datetime('now') ELSE contacted_at END WHERE id=? AND salon_id=?`)
  .run(status,status,req.params.wid,s.id);
 if(!r.changes)return res.status(404).json({error:'Cliente da fila não encontrada.'});
 res.json({ok:true,status});});

// aniversário da cliente editado no painel (por WhatsApp)
app.put('/api/salons/:id/clients/:phone',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const phone=String(req.params.phone||'').replace(/\D/g,'');
 if(phone.length<8)return res.status(400).json({error:'Cliente inválida.'});
 const birthday=clean(req.body.birthday,10);
 if(birthday&&!validBirthday(birthday))return res.status(400).json({error:'Data de nascimento inválida.'});
 if(!birthday){db.prepare('DELETE FROM client_profiles WHERE salon_id=? AND phone=?').run(s.id,phone);return res.json({ok:true,birthday:''});}
 saveBirthday(s.id,req.body.name||'',phone,birthday);
 res.json({ok:true,birthday});});
// comanda do dia + fechar o caixa (foto dos totais; fechar de novo atualiza)
function dayBill(salonId,date){
 const items=db.prepare(APPT_SQL+" AND a.date=? AND a.status!='cancelado' ORDER BY a.time").all(salonId,date);
 const paidOf=a=>a.payment_status==='pago'?(a.paid_cents!=null?a.paid_cents:(a.price_cents||0)):0;
 const byMethod={pix:0,cartao:0,dinheiro:0};
 for(const a of items)if(a.payment_status==='pago'&&byMethod[a.payment_method]!=null)byMethod[a.payment_method]+=paidOf(a);
 const expected=items.reduce((t,a)=>t+(a.price_cents||0),0);
 const received=items.reduce((t,a)=>t+paidOf(a),0);
 const closing=db.prepare('SELECT * FROM cash_closings WHERE salon_id=? AND date=?').get(salonId,date)||null;
 return {date,items,count:items.length,expected_cents:expected,received_cents:received,
  pending_cents:expected-received,by_method:byMethod,
  closing:closing?{...closing,by_method:JSON.parse(closing.by_method||'{}')}:null};}
app.post('/api/salons/:id/cash-close',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const date=/^\d{4}-\d{2}-\d{2}$/.test(req.body.date||'')?req.body.date:new Date().toISOString().slice(0,10);
 const bill=dayBill(s.id,date);
 db.prepare(`INSERT INTO cash_closings(salon_id,date,expected_cents,received_cents,pending_cents,by_method,count,closed_at)
  VALUES(?,?,?,?,?,?,?,datetime('now'))
  ON CONFLICT(salon_id,date) DO UPDATE SET expected_cents=excluded.expected_cents,
  received_cents=excluded.received_cents,pending_cents=excluded.pending_cents,
  by_method=excluded.by_method,count=excluded.count,closed_at=datetime('now')`)
 .run(s.id,date,bill.expected_cents,bill.received_cents,bill.pending_cents,JSON.stringify(bill.by_method),bill.count);
 res.json({ok:true,day_bill:dayBill(s.id,date)});});
app.delete('/api/salons/:id/cash-close',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const date=/^\d{4}-\d{2}-\d{2}$/.test(req.query.date||'')?req.query.date:new Date().toISOString().slice(0,10);
 db.prepare('DELETE FROM cash_closings WHERE salon_id=? AND date=?').run(s.id,date);
 res.json({ok:true,day_bill:dayBill(s.id,date)});});
app.post('/api/salons/:id/upload',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 if(!rate('upload:'+req.ip+':'+s.id,60,15*60e3))return res.status(429).json({error:'Muitos envios seguidos. Aguarde um pouco.'});
 const m=String(req.body.data||'').match(/^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/);
 if(!m||m[2].length%4!==0)return res.status(400).json({error:'Envie uma imagem JPEG, PNG, WebP ou GIF.'});
 const buf=Buffer.from(m[2],'base64');
 if(buf.length>5*1024*1024)return res.status(400).json({error:'Foto muito grande, máximo 5 MB.'});
 // assinatura completa + fecho/estrutura do formato + tamanho mínimo:
 // arquivo truncado ou só com os primeiros bytes não entra.
 const sig={
  jpeg:buf.length>=32&&buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff
   &&buf[buf.length-2]===0xff&&buf[buf.length-1]===0xd9,
  png:buf.length>=32&&buf.slice(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))
   &&buf.slice(12,16).toString()==='IHDR'
   &&buf.slice(buf.length-12).equals(Buffer.from([0,0,0,0,0x49,0x45,0x4e,0x44,0xae,0x42,0x60,0x82])),
  webp:buf.length>=32&&buf.slice(0,4).toString()==='RIFF'
   &&buf.readUInt32LE(4)===buf.length-8&&buf.slice(8,12).toString()==='WEBP'
   &&['VP8 ','VP8L','VP8X'].includes(buf.slice(12,16).toString()),
  gif:buf.length>=32&&['GIF87a','GIF89a'].includes(buf.slice(0,6).toString())
   &&buf[buf.length-1]===0x3b};
 if(!sig[m[1]])return res.status(400).json({error:'Arquivo de imagem inválido.'});
 const quota=uploadQuotaError(s.id,buf.length);
 if(quota)return res.status(400).json({error:quota});
 const dir=path.join(uploadDir,String(s.id));fs.mkdirSync(dir,{recursive:true});
 const ext=m[1]==='jpeg'?'jpg':m[1],name=crypto.randomBytes(12).toString('hex')+'.'+ext;
 fs.writeFileSync(path.join(dir,name),buf);res.json({url:`/uploads/${s.id}/${name}`});});

// vídeo do produto (serviço/pacote): a dona sobe um vídeo curto da
// galeria/pasta e recebe a URL para gravar no serviço/pacote ao salvar.
// Só a dona daquele salão (ou admin) sobe.
app.post('/api/salons/:id/item-video',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 if(!rate('item-video:'+req.ip+':'+s.id,60,15*60e3))return res.status(429).json({error:'Muitos envios seguidos. Aguarde um pouco.'});
 const out=saveVideoUpload(s.id,req.body.data,ITEM_VIDEO_MAX_BYTES);
 if(out.error)return res.status(400).json({error:out.error});
 res.json({url:out.url});});
// vídeos de fundo tipo story: a dona sobe vários (galeria/pasta ou URL),
// reordena e exclui. Só a dona daquele salão (ou admin) mexe.
app.post('/api/salons/:id/hero-videos',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 if(!rate('hero-video:'+req.ip+':'+s.id,60,15*60e3))return res.status(429).json({error:'Muitos envios seguidos. Aguarde um pouco.'});
 const count=db.prepare('SELECT COUNT(*) c FROM hero_videos WHERE salon_id=?').get(s.id).c;
 if(count>=HERO_VIDEO_MAX)return res.status(400).json({error:`Máximo de ${HERO_VIDEO_MAX} vídeos de fundo. Exclua um para adicionar outro.`});
 const nextOrder=(db.prepare('SELECT COALESCE(MAX(sort_order),-1) m FROM hero_videos WHERE salon_id=?').get(s.id).m)+1;
 const url=clean(req.body.url,500);
 if(url&&!req.body.data){
  if(!url.startsWith('https://')||!validVideoUrl(url,s.id))
   return res.status(400).json({error:'URL de vídeo inválida. Use um link https direto .mp4, .webm ou .mov (de preferência MP4).'});
  const r=db.prepare('INSERT INTO hero_videos(salon_id,url,sort_order) VALUES(?,?,?)').run(s.id,url,nextOrder);
  return res.json({id:Number(r.lastInsertRowid),url,hero_videos:heroVideos(s.id)});}
 const out=saveVideoUpload(s.id,req.body.data,HERO_VIDEO_MAX_BYTES);
 if(out.error)return res.status(400).json({error:out.error});
 const fileUrl=out.url;
 const r=db.prepare('INSERT INTO hero_videos(salon_id,url,sort_order) VALUES(?,?,?)').run(s.id,fileUrl,nextOrder);
 res.json({id:Number(r.lastInsertRowid),url:fileUrl,hero_videos:heroVideos(s.id)});});
app.put('/api/salons/:id/hero-videos/order',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const ids=Array.isArray(req.body.ids)?req.body.ids.map(Number):[];
 const current=heroVideos(s.id).map(v=>v.id);
 if(ids.length!==current.length||![...ids].sort((a,b)=>a-b).every((id,i)=>id===[...current].sort((a,b)=>a-b)[i]))
  return res.status(400).json({error:'Ordem inválida.'});
 ids.forEach((id,i)=>db.prepare('UPDATE hero_videos SET sort_order=? WHERE id=? AND salon_id=?').run(i,id,s.id));
 res.json({ok:true,hero_videos:heroVideos(s.id)});});
app.delete('/api/salons/:id/hero-videos/:vid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const v=db.prepare('SELECT * FROM hero_videos WHERE id=? AND salon_id=?').get(req.params.vid,s.id);
 if(!v)return res.status(404).json({error:'Vídeo não encontrado.'});
 db.prepare('DELETE FROM hero_videos WHERE id=?').run(v.id);
 cleanupUploadedVideo(s.id,v.url);
 heroVideos(s.id).forEach((x,i)=>db.prepare('UPDATE hero_videos SET sort_order=? WHERE id=?').run(i,x.id));
 res.json({ok:true,hero_videos:heroVideos(s.id)});});
app.get('/uploads/:sid/:file',(req,res)=>{if(!/^\d+$/.test(req.params.sid)||!/^[a-f0-9]+\.(jpg|png|webp|gif|mp4|webm|mov)$/.test(req.params.file))return res.sendStatus(404);
 const f=path.join(uploadDir,req.params.sid,req.params.file);if(!fs.existsSync(f))return res.sendStatus(404);res.sendFile(f);});
const APPT_SQL=`SELECT a.*,COALESCE(NULLIF(a.item_name,''),sv.name,'(serviço excluído)') service_name,COALESCE(a.price_cents,sv.price_cents,0) price_cents,p.name professional_name FROM appointments a LEFT JOIN services sv ON sv.id=a.service_id LEFT JOIN professionals p ON p.id=a.professional_id WHERE a.salon_id=?`;
app.get('/api/salons/:id/appointments',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 let q=APPT_SQL;const args=[s.id];
 if(/^\d{4}-\d{2}-\d{2}$/.test(req.query.from||'')){q+=' AND a.date>=?';args.push(req.query.from);}
 else if(req.query.all!=='1')q+=` AND a.date>=date('now','-1 day')`;
 if(/^\d{4}-\d{2}-\d{2}$/.test(req.query.to||'')){q+=' AND a.date<=?';args.push(req.query.to);}
 res.json(db.prepare(q+' ORDER BY a.date,a.time').all(...args));});
// painel completo da dona: resumo, clientes e relatórios de uma vez.
// "today" vem do aparelho da dona (fuso dela), não do servidor.
app.get('/api/salons/:id/panel',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const today=/^\d{4}-\d{2}-\d{2}$/.test(req.query.today||'')?req.query.today:new Date().toISOString().slice(0,10);
 const addDays=(iso,n)=>{const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
 const tomorrow=addDays(today,1),weekEnd=addDays(today,6),weekStart=addDays(today,-6),monthStart=today.slice(0,8)+'01';
 const appts=db.prepare(APPT_SQL+' ORDER BY a.date,a.time').all(s.id);
 const valid=appts.filter(a=>a.status!=='cancelado');
 const sum=list=>list.reduce((t,a)=>t+(a.price_cents||0),0);
 const inRange=(a,from,to)=>a.date>=from&&a.date<=to;
 const byKey=(list,key)=>{const m=new Map();for(const a of list){const k=a[key]||'—';const cur=m.get(k)||{name:k,count:0,total_cents:0};cur.count++;cur.total_cents+=a.price_cents||0;m.set(k,cur);}return[...m.values()].sort((x,y)=>y.count-x.count||y.total_cents-x.total_cents);};
 const top=byKey(valid.filter(a=>inRange(a,monthStart,today)),'service_name')[0]||null;
 // clientes agrupadas pelo WhatsApp (só dígitos)
 const cmap=new Map();
 for(const a of appts){const phone=a.client_phone.replace(/\D/g,'');if(!phone)continue;
  const c=cmap.get(phone)||{name:a.client_name,phone,visits:0,total_cents:0,last:null,next:null};
  c.name=a.client_name;
  if(a.status!=='cancelado'){c.total_cents+=a.price_cents||0;
   if(a.date<today||a.status==='concluido'){c.visits++;if(!c.last||a.date>c.last.date)c.last={date:a.date,time:a.time,service:a.service_name};}
   if(a.date>=today&&a.status!=='concluido'&&(!c.next||a.date<c.next.date||(a.date===c.next.date&&a.time<c.next.time)))c.next={date:a.date,time:a.time,service:a.service_name};}
  cmap.set(phone,c);}
 const profiles=new Map(db.prepare('SELECT * FROM client_profiles WHERE salon_id=?').all(s.id).map(x=>[x.phone,x]));
 for(const c of cmap.values()){const pr=profiles.get(c.phone);c.birthday=pr?pr.birthday:'';}
 // cliente só com aniversário cadastrado (ainda sem agendamento) também entra
 for(const pr of profiles.values())if(!cmap.has(pr.phone))
  cmap.set(pr.phone,{name:pr.name||'Cliente',phone:pr.phone,visits:0,total_cents:0,last:null,next:null,birthday:pr.birthday});
 const clients=[...cmap.values()].sort((x,y)=>(y.next?1:0)-(x.next?1:0)||y.visits-x.visits||x.name.localeCompare(y.name));
 // aniversariantes de hoje e do mês
 const md=today.slice(5),month=today.slice(5,7);
 const birthdays=clients.filter(c=>c.birthday&&c.birthday.slice(5,7)===month)
  .map(c=>({...c,birthday_day:+c.birthday.slice(8),is_today:c.birthday.slice(5)===md}))
  .sort((x,y)=>x.birthday_day-y.birthday_day);
 // clientes sumidas: já vieram, sem próximo horário, há 30+ dias
 const daysSince=iso=>Math.round((new Date(today+'T12:00:00Z')-new Date(iso+'T12:00:00Z'))/864e5);
 const missing=clients.filter(c=>c.last&&!c.next&&daysSince(c.last.date)>=30)
  .map(c=>({...c,days_since:daysSince(c.last.date),bucket:daysSince(c.last.date)>=60?60:30}))
  .sort((x,y)=>y.days_since-x.days_since);
 const paidOf=a=>a.payment_status==='pago'?(a.paid_cents!=null?a.paid_cents:(a.price_cents||0)):0;
 const period=(from,to)=>{const list=valid.filter(a=>inRange(a,from,to));
  return{from,to,count:list.length,total_cents:sum(list),
   paid_cents:list.reduce((t,a)=>t+paidOf(a),0),
   pending_cents:list.reduce((t,a)=>t+((a.price_cents||0)-paidOf(a)),0),
   cancelled:appts.filter(a=>a.status==='cancelado'&&inRange(a,from,to)).length,
   original_cents:list.reduce((t,a)=>t+(a.original_price_cents!=null?a.original_price_cents:(a.price_cents||0)),0),
   discount_cents:list.reduce((t,a)=>t+(a.discount_cents||0),0),
   coupon_discount_cents:list.reduce((t,a)=>t+(a.coupon_discount_cents||0),0),
   voucher_cents:list.reduce((t,a)=>t+(a.voucher_cents||0),0),
   by_service:byKey(list,'service_name'),by_professional:byKey(list,'professional_name')};};
 // fluxo de caixa: entradas (pagas) por dia + a receber, por método
 const flowDays=[];for(let i=13;i>=0;i--){const d=addDays(today,-i);
  const list=valid.filter(a=>a.date===d);
  flowDays.push({date:d,paid_cents:list.reduce((t,a)=>t+paidOf(a),0),
   pending_cents:list.reduce((t,a)=>t+((a.price_cents||0)-paidOf(a)),0),count:list.length});}
 const byMethod={pix:0,cartao:0,dinheiro:0};
 for(const a of valid)if(a.payment_status==='pago'&&byMethod[a.payment_method]!=null)byMethod[a.payment_method]+=paidOf(a);
 const cashflow={days:flowDays,by_method:byMethod,
  received_today_cents:valid.filter(a=>a.date===today).reduce((t,a)=>t+paidOf(a),0),
  received_week_cents:valid.filter(a=>inRange(a,weekStart,today)).reduce((t,a)=>t+paidOf(a),0),
  received_month_cents:valid.filter(a=>inRange(a,monthStart,today)).reduce((t,a)=>t+paidOf(a),0),
  pending_total_cents:valid.filter(a=>a.date>=monthStart).reduce((t,a)=>t+((a.price_cents||0)-paidOf(a)),0)};
 res.json({today,
  summary:{today_count:valid.filter(a=>a.date===today).length,
   upcoming_count:valid.filter(a=>a.date>=today&&a.status!=='concluido').length,
   revenue_today_cents:sum(valid.filter(a=>a.date===today)),
   revenue_week_cents:sum(valid.filter(a=>inRange(a,weekStart,today))),
   revenue_month_cents:sum(valid.filter(a=>inRange(a,monthStart,today))),
   top_service:top},
  reminders:valid.filter(a=>(a.date===today||a.date===tomorrow)&&a.status!=='concluido'),
  next:valid.filter(a=>a.date>=today&&a.status!=='concluido').slice(0,5),
  appointments:appts,clients,birthdays,missing,day_bill:dayBill(s.id,today),
  reports:{week:period(addDays(today,-6),today),month:period(monthStart,today),next7:period(today,weekEnd)},cashflow,
  reviews:reviewsSummary(s.id),
  coupons:db.prepare('SELECT * FROM coupons WHERE salon_id=? ORDER BY id DESC').all(s.id).map(couponOut),
  gift_vouchers:db.prepare('SELECT * FROM gift_vouchers WHERE salon_id=? ORDER BY id DESC').all(s.id).map(voucherOut),
  waitlist:db.prepare("SELECT * FROM waitlist WHERE salon_id=? AND status IN ('aguardando','chamada') ORDER BY desired_date,created,id").all(s.id),
  time_off:db.prepare(`SELECT t.*,p.name professional_name FROM time_off t LEFT JOIN professionals p ON p.id=t.professional_id WHERE t.salon_id=? AND t.date>=? ORDER BY t.date`).all(s.id,today)});});
app.post('/api/salons/:id/appointments/:aid/status',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 if(!['pendente','confirmado','cancelado','concluido'].includes(req.body.status))return res.status(400).json({error:'Status inválido.'});
 const cur=db.prepare('SELECT * FROM appointments WHERE id=? AND salon_id=?').get(req.params.aid,s.id);
 if(!cur)return res.status(404).json({error:'Agendamento não encontrado.'});
 db.prepare('UPDATE appointments SET status=? WHERE id=? AND salon_id=?').run(req.body.status,req.params.aid,s.id);
 if(req.body.status==='cancelado'&&cur.status!=='cancelado')revertDiscount(cur);
 res.json({ok:true});});
app.post('/api/salons/:id/appointments/:aid/notice-sent',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const col=req.body.kind==='reminder'?'reminder_sent_at':req.body.kind==='confirmation'?'confirmation_sent_at':null;
 if(!col)return res.status(400).json({error:'Tipo de aviso inválido.'});
 const r=db.prepare(`UPDATE appointments SET ${col}=datetime('now') WHERE id=? AND salon_id=?`).run(req.params.aid,s.id);
 if(!r.changes)return res.status(404).json({error:'Agendamento não encontrado.'});
 res.json({ok:true,kind:req.body.kind});});
app.post('/api/salons/:id/appointments',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const svc=bookableItem(s.id,req.body,false);
 const date=clean(req.body.date,10),time=clean(req.body.time,5),name=clean(req.body.client_name,100),phone=clean(req.body.client_phone,30);
 if(!svc||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time)||!name||phone.replace(/\D/g,'').length<8)return res.status(400).json({error:'Preencha cliente, WhatsApp, serviço, data e horário.'});
 let profId=req.body.professional_id?+req.body.professional_id:null;
 const profs=db.prepare('SELECT * FROM professionals WHERE salon_id=? AND active=1').all(s.id);
 if(profId&&!profs.some(p=>p.id===profId))return res.status(400).json({error:'Profissional inválida.'});
 if(!freeSlots(s,svc,date,profId).includes(time))return res.status(409).json({error:'Esse horário está ocupado ou fora do funcionamento.'});
 if(!profId&&profs.length){const free=profs.find(p=>!overlaps(busy(s.id,date,p.id),toMin(time),svc.duration));profId=free?free.id:null;}
 const birthday=validBirthday(req.body.client_birthday)?req.body.client_birthday:'';
 const q=discountQuote(s.id,svc.price_cents,req.body,date);
 if(q.error)return res.status(400).json({error:q.error});
 db.exec('BEGIN IMMEDIATE');let r;
 try{r=db.prepare(`INSERT INTO appointments(salon_id,service_id,package_id,item_name,professional_id,date,time,duration,client_name,client_phone,client_birthday,cancel_token,status,price_cents,original_price_cents,discount_cents,coupon_id,coupon_code,coupon_discount_cents,voucher_id,voucher_code,voucher_cents)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  .run(s.id,svc.service_id,svc.package_id,svc.name,profId,date,time,svc.duration,name,phone,birthday,crypto.randomBytes(16).toString('hex'),'confirmado',q.final_cents,svc.price_cents,q.discount_cents,q.coupon?q.coupon.id:null,q.coupon?q.coupon.code:'',q.coupon_discount_cents,q.voucher?q.voucher.id:null,q.voucher?q.voucher.code:'',q.voucher_cents);
  applyDiscount(Number(r.lastInsertRowid),s.id,q);db.exec('COMMIT');}
 catch(e){db.exec('ROLLBACK');throw e;}
 if(birthday)saveBirthday(s.id,name,phone,birthday);
 res.json({ok:true,id:Number(r.lastInsertRowid),price_cents:q.final_cents,original_price_cents:svc.price_cents,discount_cents:q.discount_cents});});
app.post('/api/salons/:id/appointments/:aid/reschedule',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const a=db.prepare('SELECT * FROM appointments WHERE id=? AND salon_id=?').get(req.params.aid,s.id);
 if(!a)return res.status(404).json({error:'Agendamento não encontrado.'});
 if(a.status==='cancelado')return res.status(400).json({error:'Este agendamento foi cancelado.'});
 const svc=db.prepare('SELECT * FROM services WHERE id=?').get(a.service_id)||{duration:a.duration};
 const date=clean(req.body.date,10),time=clean(req.body.time,5);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time))return res.status(400).json({error:'Escolha data e horário válidos.'});
 // ignora o próprio agendamento ao conferir conflito
 const others=busy(s.id,date,a.professional_id).filter(x=>x.id!==a.id);
 const day=new Date(date+'T12:00:00').getDay();
 if(!s.work_days.split(',').map(Number).includes(day)||toMin(time)<toMin(s.open_time)||toMin(time)+a.duration>toMin(s.close_time))
  return res.status(409).json({error:'Fora do horário de funcionamento.'});
 if(dayOff(s.id,date,a.professional_id)||overlaps(others,toMin(time),a.duration))
  return res.status(409).json({error:'Esse horário está ocupado ou é folga. Escolha outro.'});
 db.prepare("UPDATE appointments SET date=?,time=?,status='pendente',confirmation_sent_at='',reminder_sent_at='' WHERE id=?").run(date,time,a.id);
 res.json({ok:true,date,time});});
app.get('/api/salons/:id/time-off',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 res.json(db.prepare(`SELECT t.*,p.name professional_name FROM time_off t LEFT JOIN professionals p ON p.id=t.professional_id WHERE t.salon_id=? ORDER BY t.date`).all(s.id));});
app.post('/api/salons/:id/time-off',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const date=clean(req.body.date,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return res.status(400).json({error:'Escolha a data da folga.'});
 const profId=req.body.professional_id?+req.body.professional_id:null;
 if(profId&&!db.prepare('SELECT id FROM professionals WHERE id=? AND salon_id=?').get(profId,s.id))return res.status(400).json({error:'Profissional inválida.'});
 const r=db.prepare('INSERT INTO time_off(salon_id,professional_id,date,reason) VALUES(?,?,?,?)').run(s.id,profId,date,clean(req.body.reason,120));
 res.json({ok:true,id:Number(r.lastInsertRowid)});});
app.delete('/api/salons/:id/time-off/:tid',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 db.prepare('DELETE FROM time_off WHERE id=? AND salon_id=?').run(req.params.tid,s.id);res.json({ok:true});});
app.post('/api/salons/:id/appointments/:aid/payment',auth,(req,res)=>{const s=ownSalon(req,res);if(!s)return;
 const a=db.prepare('SELECT * FROM appointments WHERE id=? AND salon_id=?').get(req.params.aid,s.id);
 if(!a)return res.status(404).json({error:'Agendamento não encontrado.'});
 const status=req.body.status==='pago'?'pago':req.body.status==='pendente'?'pendente':null;
 const method=['pix','cartao','dinheiro'].includes(req.body.method)?req.body.method:'';
 if(!status)return res.status(400).json({error:'Informe pago ou pendente.'});
 if(status==='pago'&&!method)return res.status(400).json({error:'Escolha Pix, cartão ou dinheiro.'});
 let paid=null;
 if(status==='pago'){paid=req.body.paid_cents!=null?Math.round(+req.body.paid_cents):(a.price_cents||0);
  if(!(paid>=0)||paid>10000000)return res.status(400).json({error:'Valor pago inválido.'});}
 db.prepare('UPDATE appointments SET payment_status=?,payment_method=?,paid_cents=?,paid_at=? WHERE id=?')
 .run(status,status==='pago'?method:'',paid,status==='pago'?new Date().toISOString():'',a.id);
 res.json({ok:true,payment_status:status,payment_method:status==='pago'?method:'',paid_cents:paid});});
app.get('/api/admin/salons',admin,(req,res)=>res.json(db.prepare(`SELECT s.*,u.email owner_email,u.last_login_at owner_last_login_at,(SELECT COUNT(*) FROM appointments a WHERE a.salon_id=s.id) appointments FROM salons s JOIN users u ON u.id=s.owner_id ORDER BY s.id`).all()));
// métricas da plataforma para o administrador: SÓ agendamento —
// total, hoje, semana (últimos 7 dias), mês (desde o dia 1),
// concluídos, cancelados e fila de espera, no geral e por salão,
// com o último login da dona de cada salão. Nenhuma coluna de
// dinheiro é selecionada: o administrador não vê caixa dos salões.
// "today" vem do aparelho do administrador (fuso dele), como no painel.
app.get('/api/admin/metrics',admin,(req,res)=>{
 const today=/^\d{4}-\d{2}-\d{2}$/.test(req.query.today||'')?req.query.today:new Date().toISOString().slice(0,10);
 const addDays=(iso,n)=>{const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
 const weekFrom=addDays(today,-6),monthFrom=today.slice(0,8)+'01';
 const salons=db.prepare(`SELECT s.id,s.name,s.slug,u.email owner_email,
  u.last_login_at owner_last_login_at,
  COUNT(a.id) total,
  COALESCE(SUM(a.date=? AND a.status!='cancelado'),0) hoje,
  COALESCE(SUM(a.date BETWEEN ? AND ? AND a.status!='cancelado'),0) semana,
  COALESCE(SUM(a.date BETWEEN ? AND ? AND a.status!='cancelado'),0) mes,
  COALESCE(SUM(a.status='concluido'),0) concluidos,
  COALESCE(SUM(a.status='cancelado'),0) cancelados,
  (SELECT COUNT(*) FROM waitlist w WHERE w.salon_id=s.id AND w.status IN ('aguardando','chamada')) fila,
  (SELECT COUNT(*) FROM waitlist w WHERE w.salon_id=s.id AND w.status='aguardando') fila_aguardando,
  (SELECT COUNT(*) FROM waitlist w WHERE w.salon_id=s.id AND w.status='chamada') fila_chamada
  FROM salons s JOIN users u ON u.id=s.owner_id
  LEFT JOIN appointments a ON a.salon_id=s.id
  GROUP BY s.id ORDER BY total DESC,s.name`).all(today,weekFrom,today,monthFrom,today);
 const soma=k=>salons.reduce((t,x)=>t+(x[k]||0),0);
 res.json({today,week_from:weekFrom,month_from:monthFrom,
  total:soma('total'),hoje:soma('hoje'),semana:soma('semana'),mes:soma('mes'),
  concluidos:soma('concluidos'),cancelados:soma('cancelados'),
  fila:soma('fila'),fila_aguardando:soma('fila_aguardando'),fila_chamada:soma('fila_chamada'),
  salons});});
app.post('/api/admin/salons/:id/block',admin,(req,res)=>{
 const s=db.prepare('SELECT id,name,slug FROM salons WHERE id=?').get(req.params.id);
 if(!s)return res.status(404).json({error:'Salão não encontrado.'});
 const blocked=req.body.blocked?1:0;
 db.prepare('UPDATE salons SET blocked=? WHERE id=?').run(blocked,s.id);
 logEvento('admin_bloqueio',{ip:req.ip,user_id:req.user.id,salon_id:s.id,blocked:!!blocked});
 res.json({ok:true,id:s.id,name:s.name,slug:s.slug,blocked});});
// transferência de salão para outra conta (igual ao MenuFlixx): só o
// administrador transfere, a conta de destino precisa já existir e só o
// dono muda — serviços, profissionais, agendamentos, clientes, relatórios
// e fotos (uploads/<salon_id>) acompanham o salão. O dono antigo perde o
// acesso de dono; o administrador continua vendo todos.
app.post('/api/admin/salons/:id/transfer',admin,(req,res)=>{
 if(!rate('transfer:'+req.ip,20,15*60e3))return res.status(429).json({error:'Muitas tentativas. Aguarde.'});
 const s=db.prepare('SELECT s.*,u.email owner_email FROM salons s JOIN users u ON u.id=s.owner_id WHERE s.id=?').get(req.params.id);
 if(!s)return res.status(404).json({error:'Salão não encontrado.'});
 const email=clean(req.body.email,120).toLowerCase();
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return res.status(400).json({error:'Informe um e-mail válido da conta de destino.'});
 const dest=db.prepare('SELECT id,email FROM users WHERE email=?').get(email);
 if(!dest)return res.status(404).json({error:`Nenhuma conta com o e-mail ${email}. A conta precisa já existir — peça para ela criar a conta primeiro.`});
 if(dest.id===s.owner_id)return res.status(400).json({error:'Esse salão já é dessa conta.'});
 db.prepare('UPDATE salons SET owner_id=? WHERE id=?').run(dest.id,s.id);
 logEvento('admin_transferencia',{ip:req.ip,user_id:req.user.id,salon_id:s.id,
  de_user_id:s.owner_id,para_user_id:dest.id,email:dest.email});
 res.json({ok:true,salon:s.name,slug:s.slug,from_email:s.owner_email,to_email:dest.email});});
// public
function pubSalon(req,res){const s=db.prepare('SELECT * FROM salons WHERE slug=?').get(req.params.slug);if(!s)return res.status(404).json({error:'Salão não encontrado.'}),null;return s;}
// página pública de salão bloqueado não abre: nem dados, nem horários,
// nem cupom/vale, nem fila, nem agendamento novo.
function pubSalonAberto(req,res){const s=pubSalon(req,res);if(!s)return null;
 if(s.blocked)return res.status(403).json({error:ERRO_BLOQUEIO_CLIENTE,blocked:true}),null;return s;}
app.get('/api/public/s/:slug',(req,res)=>{const s=pubSalonAberto(req,res);if(!s)return;
 const{owner_id,...pub}=s;res.json({...pub,reviews:reviewsSummary(s.id),services:db.prepare('SELECT * FROM services WHERE salon_id=? AND active=1 ORDER BY category,name').all(s.id),professionals:db.prepare('SELECT * FROM professionals WHERE salon_id=? AND active=1').all(s.id),packages:db.prepare('SELECT * FROM packages WHERE salon_id=? AND active=1 ORDER BY price_cents').all(s.id).map(pk=>packageOut(pk,s.id)),hero_videos:heroVideos(s.id)});});
function busy(salonId,date,profId){let q=`SELECT * FROM appointments WHERE salon_id=? AND date=? AND status!='cancelado'`;const args=[salonId,date];
 if(profId){q+=' AND professional_id=?';args.push(profId);}return db.prepare(q).all(...args);}
function overlaps(list,start,dur){return list.some(a=>start<toMin(a.time)+a.duration&&toMin(a.time)<start+dur);}
function dayOff(salonId,date,profId){
 const rows=db.prepare('SELECT professional_id FROM time_off WHERE salon_id=? AND date=?').all(salonId,date);
 if(rows.some(r=>!r.professional_id))return true;               // folga do salão inteiro
 if(profId)return rows.some(r=>r.professional_id===profId);    // folga da profissional
 const profs=db.prepare('SELECT id FROM professionals WHERE salon_id=? AND active=1').all(salonId);
 return profs.length>0&&profs.every(p=>rows.some(r=>r.professional_id===p.id));}
function freeSlots(s,svc,date,profId){
 if(dayOff(s.id,date,profId))return[];
 const day=new Date(date+'T12:00:00').getDay();if(!s.work_days.split(',').map(Number).includes(day))return[];
 const profs=db.prepare('SELECT * FROM professionals WHERE salon_id=? AND active=1').all(s.id);
 const slots=[];const today=new Date().toISOString().slice(0,10);
 for(let m=toMin(s.open_time);m+svc.duration<=toMin(s.close_time);m+=s.slot_minutes){
  if(date===today&&m<=new Date().getHours()*60+new Date().getMinutes())continue;
  let free;
  if(profId)free=!overlaps(busy(s.id,date,profId),m,svc.duration);
  else if(profs.length)free=profs.some(p=>!dayOff(s.id,date,p.id)&&!overlaps(busy(s.id,date,p.id),m,svc.duration));
  else free=!overlaps(busy(s.id,date,null),m,svc.duration);
  if(free)slots.push(toTime(m));}
 return slots;}
app.get('/api/public/s/:slug/availability',(req,res)=>{const s=pubSalonAberto(req,res);if(!s)return;
 const svc=bookableItem(s.id,{service_id:req.query.service_id,package_id:req.query.package_id},false);
 if(!svc||!/^\d{4}-\d{2}-\d{2}$/.test(req.query.date||''))return res.status(400).json({error:'Escolha serviço e data.'});
 res.json({slots:freeSlots(s,svc,req.query.date,req.query.professional_id?+req.query.professional_id:null)});});
// conferir cupom/vale antes de confirmar (não grava uso nenhum)
app.post('/api/public/s/:slug/validate-discount',(req,res)=>{
 const s=pubSalonAberto(req,res);if(!s)return;
 if(!rate('discount:'+req.ip+':'+s.id,15,10*60e3))return res.status(429).json({error:'Muitas tentativas. Aguarde um pouco.'});
 const svc=bookableItem(s.id,req.body,true);
 if(!svc)return res.status(400).json({error:'Escolha um serviço.'});
 const q=discountQuote(s.id,svc.price_cents,req.body,clean(req.body.date,10));
 if(q.error)return res.status(400).json({error:q.error});
 // sem voucher_balance_after aqui: quem só está testando código não
 // descobre o saldo que sobra (o saldo aparece depois de agendar)
 res.json({ok:true,original_price_cents:svc.price_cents,coupon_discount_cents:q.coupon_discount_cents,
  voucher_cents:q.voucher_cents,discount_cents:q.discount_cents,final_cents:q.final_cents});});
// fila de espera: sem horário bom, a cliente entra com nome, WhatsApp,
// serviço e dia que quer. A dona chama pelo WhatsApp (um toque).
app.post('/api/public/s/:slug/waitlist',(req,res)=>{
 if(!rate('waitlist:'+req.ip,20,10*60e3))return res.status(429).json({error:'Muitas tentativas. Aguarde um pouco.'});
 if(!aceiteOk(req.body))return res.status(400).json({error:ERRO_ACEITE});
 const s=pubSalonAberto(req,res);if(!s)return;
 const svc=bookableItem(s.id,req.body,true);
 const date=clean(req.body.desired_date||req.body.date,10),name=clean(req.body.client_name,100),phone=clean(req.body.client_phone,30);
 const pref=/^\d{2}:\d{2}$/.test(req.body.preferred_time||'')?req.body.preferred_time:'';
 if(!svc||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!name||phone.replace(/\D/g,'').length<8)
  return res.status(400).json({error:'Preencha nome, WhatsApp, serviço e o dia que você quer.'});
 if(date<new Date().toISOString().slice(0,10))return res.status(400).json({error:'Essa data já passou.'});
 const cliente=customerFromToken(req);
 const dup=db.prepare("SELECT id FROM waitlist WHERE salon_id=? AND desired_date=? AND client_phone=? AND status='aguardando' AND ((service_id IS NOT NULL AND service_id=?) OR (package_id IS NOT NULL AND package_id=?))")
  .get(s.id,date,phone,svc.service_id||-1,svc.package_id||-1);
 if(dup)return res.json({ok:true,id:dup.id,already:true});
 const r=db.prepare('INSERT INTO waitlist(salon_id,service_id,package_id,item_name,desired_date,preferred_time,client_name,client_phone,customer_id,terms_accepted_at,terms_version) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
  .run(s.id,svc.kind==='service'?svc.id:null,svc.package_id,svc.name,date,pref,name,phone,cliente?cliente.id:null,aceiteAgora(),TERMOS_VERSAO);
 const position=db.prepare("SELECT COUNT(*) c FROM waitlist WHERE salon_id=? AND desired_date=? AND status='aguardando' AND id<=?").get(s.id,date,Number(r.lastInsertRowid)).c;
 res.json({ok:true,id:Number(r.lastInsertRowid),position,service:svc.name,date});});
app.post('/api/public/s/:slug/book' ,(req,res)=>{if(!rate('book:'+req.ip,20,10*60e3))return res.status(429).json({error:'Muitas tentativas. Aguarde.'});
 if(!aceiteOk(req.body))return res.status(400).json({error:ERRO_ACEITE});
 const s=pubSalonAberto(req,res);if(!s)return;
 const svc=bookableItem(s.id,req.body,true);
 const date=clean(req.body.date,10),time=clean(req.body.time,5),name=clean(req.body.client_name,100),phone=clean(req.body.client_phone,30);
 if(!svc||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time)||!name||phone.replace(/\D/g,'').length<8)return res.status(400).json({error:'Preencha nome, WhatsApp, data e horário.'});
 if(date<new Date().toISOString().slice(0,10))return res.status(400).json({error:'Essa data já passou.'});
 let profId=req.body.professional_id?+req.body.professional_id:null;
 const profs=db.prepare('SELECT * FROM professionals WHERE salon_id=? AND active=1').all(s.id);
 if(profId&&!profs.some(p=>p.id===profId))return res.status(400).json({error:'Profissional inválida.'});
 if(!freeSlots(s,svc,date,profId).includes(time))return res.status(409).json({error:'Esse horário acabou de ser ocupado. Escolha outro, por favor.'});
 if(!profId&&profs.length){const free=profs.find(p=>!dayOff(s.id,date,p.id)&&!overlaps(busy(s.id,date,p.id),toMin(time),svc.duration));profId=free?free.id:null;}
 const token=crypto.randomBytes(16).toString('hex');
 const birthday=validBirthday(req.body.client_birthday)?req.body.client_birthday:'';
 // logada, o agendamento fica ligado à conta dela (aparece em
 // Agendamentos em qualquer celular). Sem login, agenda como visita.
 const cliente=customerFromToken(req);
 const q=discountQuote(s.id,svc.price_cents,req.body,date);
 if(q.error)return res.status(400).json({error:q.error});
 db.exec('BEGIN IMMEDIATE');let r;
 try{r=db.prepare(`INSERT INTO appointments(salon_id,service_id,package_id,item_name,professional_id,date,time,duration,client_name,client_phone,client_birthday,cancel_token,price_cents,customer_id,original_price_cents,discount_cents,coupon_id,coupon_code,coupon_discount_cents,voucher_id,voucher_code,voucher_cents,terms_accepted_at,terms_version)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  .run(s.id,svc.service_id,svc.package_id,svc.name,profId,date,time,svc.duration,name,phone,birthday,token,q.final_cents,cliente?cliente.id:null,svc.price_cents,q.discount_cents,q.coupon?q.coupon.id:null,q.coupon?q.coupon.code:'',q.coupon_discount_cents,q.voucher?q.voucher.id:null,q.voucher?q.voucher.code:'',q.voucher_cents,aceiteAgora(),TERMOS_VERSAO);
  applyDiscount(Number(r.lastInsertRowid),s.id,q);db.exec('COMMIT');}
 catch(e){db.exec('ROLLBACK');throw e;}
 if(birthday)saveBirthday(s.id,name,phone,birthday);
 if(cliente&&(name||phone||birthday))
  db.prepare('UPDATE customers SET name=?,phone=?,birthday=? WHERE id=?')
   .run(name||cliente.name,phone||cliente.phone,birthday||cliente.birthday,cliente.id);
 const prof=profId?db.prepare('SELECT name FROM professionals WHERE id=?').get(profId):null;
 res.json({ok:true,token,linked:!!cliente,id:Number(r.lastInsertRowid),service:svc.name,is_package:svc.kind==='package',price_cents:q.final_cents,original_price_cents:svc.price_cents,discount_cents:q.discount_cents,coupon_code:q.coupon?q.coupon.code:'',voucher_code:q.voucher?q.voucher.code:'',voucher_cents:q.voucher_cents,voucher_balance_after:q.voucher_balance_after,date,time,professional:prof?prof.name:'',salon:s.name,address:s.address,salon_phone:s.phone});});
function clientAppt(req,res){const a=db.prepare(`SELECT a.*,COALESCE(NULLIF(a.item_name,''),sv.name,'(serviço excluído)') service_name,COALESCE(a.price_cents,sv.price_cents,0) price_cents,p.name professional_name,s.name salon_name,s.slug,s.address,s.blocked salon_blocked,s.open_time,s.close_time,s.slot_minutes,s.work_days FROM appointments a LEFT JOIN services sv ON sv.id=a.service_id LEFT JOIN professionals p ON p.id=a.professional_id JOIN salons s ON s.id=a.salon_id WHERE a.id=?`).get(req.params.id);
 // comparação em tempo constante (hash dos dois lados, mesmo tamanho)
 const enviado=String((req.query&&req.query.t)||(req.body&&req.body.token)||'');
 const okToken=!!(a&&a.cancel_token&&crypto.timingSafeEqual(
  crypto.createHash('sha256').update(a.cancel_token).digest(),
  crypto.createHash('sha256').update(enviado).digest()));
 if(!okToken)return res.status(403).json({error:'Link inválido.'}),null;
 // link expira 7 dias depois do fim do atendimento (tempo de avaliar);
 // link vazado não cancela/remarca para sempre
 const fim=new Date(a.date+'T'+a.time+':00').getTime()+(a.duration||0)*60e3;
 if(!isNaN(fim)&&Date.now()>fim+7*864e5)
  return res.status(403).json({error:'Este link expirou. Fale com o salão pelo WhatsApp se precisar.'}),null;
 return a;}
app.get('/api/public/appointment/:id',(req,res)=>{const a=clientAppt(req,res);if(!a)return;const{client_phone,client_birthday,cancel_token,customer_id,client_name,terms_accepted_at,terms_version,
 payment_method,payment_status,paid_cents,paid_at,
 confirmation_sent_at,reminder_sent_at,...pub}=a;
 const review=db.prepare('SELECT rating,comment,created FROM reviews WHERE appointment_id=?').get(a.id)||null;
 res.json({...pub,review,can_review:a.status==='concluido'&&!review});});
app.post('/api/public/appointment/:id/cancel',(req,res)=>{const a=clientAppt(req,res);if(!a)return;
 if(a.status==='cancelado')return res.json({ok:true});
 db.prepare("UPDATE appointments SET status='cancelado' WHERE id=?").run(a.id);
 revertDiscount(a);res.json({ok:true});});
// avaliação da cliente: só depois de concluído, uma vez por agendamento
app.post('/api/public/appointment/:id/review',(req,res)=>{
 if(!rate('review:'+req.ip,20,10*60e3))return res.status(429).json({error:'Muitas tentativas. Aguarde um pouco.'});
 const a=clientAppt(req,res);if(!a)return;
 if(a.status!=='concluido')return res.status(400).json({error:'A avaliação abre depois que o atendimento for concluído.'});
 const rating=Math.round(+req.body.rating);
 if(!(rating>=1&&rating<=5))return res.status(400).json({error:'Escolha de 1 a 5 estrelas.'});
 if(db.prepare('SELECT id FROM reviews WHERE appointment_id=?').get(a.id))
  return res.status(400).json({error:'Você já avaliou esse atendimento. Obrigada!'});
 const parts=String(a.client_name||'Cliente').trim().split(/\s+/);
 const display=parts[0]+(parts[1]?' '+parts[1][0].toUpperCase()+'.':'');
 const r=db.prepare('INSERT INTO reviews(salon_id,appointment_id,rating,comment,display_name) VALUES(?,?,?,?,?)')
  .run(a.salon_id,a.id,rating,clean(req.body.comment,400),display);
 res.json({ok:true,id:Number(r.lastInsertRowid),rating});});
app.post('/api/public/appointment/:id/notice' ,(req,res)=>{const a=clientAppt(req,res);if(!a)return;
 const col=req.body.kind==='reminder'?'reminder_sent_at':req.body.kind==='confirmation'?'confirmation_sent_at':null;
 if(!col)return res.status(400).json({error:'Tipo de aviso inválido.'});
 db.prepare(`UPDATE appointments SET ${col}=datetime('now') WHERE id=?`).run(a.id);
 res.json({ok:true,kind:req.body.kind});});
app.post('/api/public/appointment/:id/reschedule',(req,res)=>{const a=clientAppt(req,res);if(!a)return;
 if(a.status==='cancelado')return res.status(400).json({error:'Este agendamento foi cancelado.'});
 if(a.salon_blocked)return res.status(403).json({error:ERRO_BLOQUEIO_CLIENTE,blocked:true});
 const s=db.prepare('SELECT * FROM salons WHERE id=?').get(a.salon_id);
 const svc={duration:a.duration};
 const date=clean(req.body.date,10),time=clean(req.body.time,5);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(time)||date<new Date().toISOString().slice(0,10))return res.status(400).json({error:'Escolha uma data e horário válidos.'});
 // temporarily ignore own appointment in slot check
 const slots=freeSlots(s,svc,date,a.professional_id);
 const ownFree=date===a.date&&time===a.time;
 if(!ownFree&&!slots.includes(time))return res.status(409).json({error:'Esse horário está ocupado. Escolha outro.'});
 db.prepare("UPDATE appointments SET date=?,time=?,status='pendente',confirmation_sent_at='',reminder_sent_at='' WHERE id=?").run(date,time,a.id);
 res.json({ok:true,date,time});});
// HTML/JS/CSS sempre revalidam: página velha em cache no celular não pode
// segurar correção nova (ex.: boas-vindas que não abriam).
app.use('/api',(req,res)=>res.status(404).json({error:'Não encontrado.'}));
app.use(express.static(path.join(__dirname,'public'),{
 setHeaders(res,file){if(/\.(html|js|css)$/.test(file))res.setHeader('Cache-Control','no-cache');}}));
app.use((err,req,res,next)=>{
 console.error(err);
 if(res.headersSent)return next(err);
 if(req.path.startsWith('/api/'))
  return res.status(500).json({error:'Algo deu errado. Tente de novo.'});
 res.status(500).send('Algo deu errado.');});
app.listen(PORT,()=>console.log('Bella Agenda na porta',PORT));
