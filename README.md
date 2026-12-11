# Bella Agenda (nome provisório)

Agendamento online para salão, estética e unhas — mesma base do MenuFlixx
(Node + Express + SQLite), visual sofisticado creme/vinho/rosa suave.

## Rodar local

```bash
npm install
npm start          # http://localhost:3000
npm test           # teste da API
```

- Página inicial: `/`
- Salão de demonstração: `/salao.html?r=studio-bella` (criado sozinho na primeira vez)
- Demonstração da Sara Oliveira (maquiagem e sobrancelhas, primeira cliente/piloto):
  `/salao.html?r=sa-natural-beauty` — criada uma vez só, mesmo em banco que já
  existe (marcador em `meta`); preços de exemplo e fotos de tema, nada do
  Instagram dela. Se for apagada depois, não recria.
- Visual: topo do salão com foto de fundo + degradê vinho/marrom, logo e
  saudação em branco/creme sobre a foto e busca logo abaixo; transições
  suaves (tela desliza/desvanece, cartões sobem em cascata, seleção com
  leve mola, check da confirmação desenhado), respeitando
  `prefers-reduced-motion`.
- Painel da dona: `/auth.html` → criar conta → `/dashboard.html`
  - A **primeira conta criada vira administradora** (vê todos os salões).
  - Para travar o admin num e-mail: variável `ADMIN_EMAIL`.
- Cliente agenda pelo link do salão, escolhe serviço → data → horário livre →
  profissional → nome/WhatsApp. Horário ocupado (respeitando a duração) é recusado.
- A cliente recebe link para ver/remarcar/cancelar o próprio horário.
- No painel: agendamentos, confirmar/concluir/cancelar, botão
  "Lembrar no WhatsApp" com mensagem pronta, serviços (foto da galeria ou URL),
  profissionais e horários de funcionamento.
- Barra de baixo na tela do salão: Início, Serviços, Agendamentos e Perfil.
  Perfil (nome/WhatsApp) e agendamentos da cliente ficam salvos só no aparelho
  dela; dona logada vê atalho para o painel no Perfil.
- Avisos de WhatsApp: na confirmação, botão "Receber aviso no WhatsApp" para a
  cliente; no painel, lista "Lembretes de hoje/amanhã" com enviar confirmação e
  enviar lembrete (mensagem pronta, um toque da equipe — não é automático).
  O envio fica registrado (`confirmation_sent_at`/`reminder_sent_at`), pronto
  para automação futura via API oficial do WhatsApp.

## Colocar no ar (quando o Nicolas aprovar)

1. Criar repositório no GitHub e subir o código.
2. Railway (ou Render): novo serviço a partir do repositório.
3. Variáveis: `SESSION_SECRET` (texto longo e aleatório) e `ADMIN_EMAIL`.
4. Volume persistente montado em `/data` (banco e fotos sobrevivem a redeploy) —
   o código usa `RAILWAY_VOLUME_MOUNT_PATH`/`DB_PATH` automaticamente.
5. Nicolas cria a primeira conta (admin) e troca a senha só dele.

## Ainda não tem (depois)

Comissão/caixa/financeiro, pagamento online, lembrete automático sem toque
(hoje é um toque no botão do WhatsApp), recuperação de senha por e-mail,
domínio próprio e app na Play Store.
