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
  suaves e **elásticas** (tela/aba desliza com leve impulso e assenta,
  telinha que sobe — boas-vindas, reserva, ajuda, avisos e modais —
  passa um pouquinho do lugar e, ao fechar, desce com uma molinha no
  fim, sem receber toque enquanto sai; cartões sobem em cascata,
  seleção com leve mola, check da confirmação desenhado), respeitando
  `prefers-reduced-motion` (quem prefere menos movimento fecha na hora).
- **Princípios de movimento e UX** (`public/movimento.js` + CSS, na
  página da cliente, reserva, painel e entrada, sem copiar vídeo):
  números do caixa/comanda/relatórios/tabela e nota média **rolando**
  até o valor novo (partindo do anterior quando muda), **tela
  esqueleto** creme/rosa enquanto carrega (salão, painel, meu horário,
  horários livres e troca de salão), **card tocado crescendo e virando
  a reserva** (clone voa até o topo da tela, sem travar o toque),
  formulário/modal **nascendo de onde tocou**, **rolagem com encaixe**
  nas categorias/dias/filtros, **esmagar e esticar** discreto ao tocar,
  elástico nas telinhas/abas, entrada em sequência, botão grande perto
  do polegar, selecionado e ação principal em destaque, **item novo ou
  mudado pulsando uma vez** (pagamento, status, remarcação, agendamento
  manual, serviço/pacote/profissional/cupom/vale salvos, desconto
  aplicado, avaliação enviada), resposta imediata ao toque e movimento
  **interrompível** (trocar de dia cancela os horários antigos). Tudo
  curto, sem atrasar o uso, respeitando `prefers-reduced-motion`.
- Avisos bonitos (`public/avisos.js`, em todas as páginas): nada de
  caixinha branca do navegador. Sucesso/erro vira recado creme/vinho que
  aparece e some sozinho; excluir/cancelar abre modal próprio arredondado,
  com Cancelar e o botão da ação (Esc/clique fora cancela).
- Painel da dona: `/auth.html` → criar conta → `/dashboard.html`
  - Administrador é só o e-mail da variável `ADMIN_EMAIL` (vê todos os
    salões). Cadastro por senha com esse e-mail é travado: conta admin
    nova só nasce pelo Google com e-mail verificado. Conta admin que já
    existe continua entrando normalmente.
- Cliente agenda pelo link do salão, escolhe serviço → data → horário livre →
  profissional → nome/WhatsApp. Horário ocupado (respeitando a duração) é recusado.
- A cliente recebe link para ver/remarcar/cancelar o próprio horário.
- Painel completo da dona, com barra de baixo igual à da cliente
  (Início, Agenda, Clientes, Serviços, Perfil), creme/vinho, pontas
  arredondadas e transições suaves:
  - **Início:** resumo do dia (agendamentos, próximos, recebido hoje,
    serviço mais procurado), link do salão, lembretes e próximos horários.
    O link (aqui e no Perfil) tem **"Compartilhar meu link"** — abre o
    compartilhamento do celular com título e convite prontos para agendar
    (para colar na bio do Instagram, mandar para cliente etc.) —, além de
    **Copiar link** (com aviso bonito; se o celular não tiver
    compartilhamento nativo, compartilhar copia o link) e **Mandar no
    WhatsApp** com a mensagem pronta.
  - **Fluxo de caixa:** recebido hoje/semana/mês, a receber, gráfico simples
    de entradas dos últimos 14 dias e total por Pix/cartão/dinheiro.
  - **Agenda:** hoje/amanhã/semana/próximos/todos, confirmar/concluir/
    cancelar/remarcar, WhatsApp da cliente, agendamento manual
    (telefone/presencial) e **tabela completa filtrável** (busca + status).
  - **Pagamento:** por agendamento, Pix/cartão/dinheiro, pago ou pendente,
    "marcar como pago" — já cai no fluxo de caixa e nos relatórios.
    É só registro da dona: **não cobra de verdade**; pagamento online da
    cliente fica para depois, com a conta dela (estrutura pronta:
    `payment_method`/`payment_status`/`paid_cents`/`paid_at`).
  - **Clientes:** quem já agendou, WhatsApp, visitas, último serviço e
    próximo horário; tocar abre o WhatsApp.
  - **Serviços:** cada bloco da área (serviços, pacotes, profissionais,
    horários, folgas, cupons, vale-presente) **minimiza e expande
    tocando no título**, com setinha, contagem e transição suave; a
    tela abre limpa (tudo minimizado na primeira vez) e o que a dona
    deixar aberto/minimizado fica guardado no aparelho, por salão.
    Só esconde/mostra — nenhuma função muda; editando um item, o
    bloco dele abre sozinho. Cadastrar/editar/excluir/pausar, foto da galeria ou URL,
    **vídeo curto do produto** (galeria/pasta ou URL .mp4/.webm/.mov, até
    15 MB, com prévia e excluir; toca mudo em loop no cartão da cliente,
    com a foto de reserva se falhar ou se ela economizar dados/prefere
    menos movimento), preço, duração, categoria; profissionais
    (editar/pausar), horários de
    funcionamento com dias da semana e **folgas** (salão inteiro ou por
    profissional — bloqueia a disponibilidade).
  - **Perfil:** cada bloco da área (visual do salão, vídeos de fundo,
    link do salão, relatórios, administração, criar salão — só
    administrador — e sua conta)
    **minimiza e expande tocando no título**, igual a Serviços — setinha,
    resumo embaixo do nome, transição suave, tela abre limpa (tudo
    minimizado na primeira vez) e a escolha fica guardada no aparelho,
    por salão. Só esconde/mostra, nenhuma função muda; sem salão, o
    bloco de criar abre sozinho, e o aviso de transferência abre a
    administração. Visual do salão (nome, descrição, foto de capa,
    endereço, WhatsApp, Instagram), vídeos de fundo tipo story, link
    público para copiar/compartilhar, relatórios simples (7 dias/mês/
    próximos 7 dias, por serviço e por profissional, recebido x a
    receber), administração (só Nicolas) e criar outro salão (só
    administrador).
  - **Métricas do administrador (só agendamento):** na administração
    do Perfil, total de agendamentos, hoje, semana (últimos 7 dias),
    mês (desde o dia 1), concluídos, cancelados e fila de espera, no
    geral e por salão, com o último login da dona de cada salão
    (gravado ao entrar por senha, cadastro ou Google; conta antiga
    mostra "ainda sem registro" até o próximo login). Nada de dinheiro
    dos salões: o servidor nem seleciona coluna de valor nessa rota.
  - **Transferir salão (só administrador, igual ao MenuFlixx):** na
    administração do Perfil, botão "Transferir" em cada salão abre modal
    próprio (sem diálogo nativo) com resumo de quem para quem. A conta de
    destino precisa já existir — ex.: criar a conta fictícia da Sara agora
    e, quando for definitivo, transferir de novo para o e-mail dela.
    Só o dono muda: serviços, profissionais, agendamentos, clientes,
    relatórios e fotos acompanham o salão; o dono antigo perde o acesso
    de dono e o administrador continua vendo todos.
  - **Criar salão (só administrador):** a dona comum não vê o bloco
    "Criar outro salão" no Perfil e o servidor recusa `POST /api/salons`
    para quem não é administrador (403) — senão ela cria vários. O
    administrador cria e transfere para a conta da dona; dona ainda sem
    salão vê o aviso para falar com o administrador.
  - **Bloquear salão (só administrador):** botão "Bloquear" na
    administração vale de verdade — a dona não entra no painel daquele
    salão (vê só o aviso para regularizar, dados guardados) e a página
    pública não abre para a cliente (aviso de temporariamente
    indisponível; sem horários, fila nem agendamento novo). Outro salão
    liberado da mesma dona continua normal, o administrador continua
    vendo e mexendo em tudo, nada é apagado e "Desbloquear" libera na
    hora. Cliente com horário já marcado ainda vê/cancela pelo link do
    agendamento; remarcar fica travado até desbloquear.
- Barra de baixo na tela do salão: Início, Serviços, Agendamentos e Perfil.
  Dona logada vê atalho para o painel no Perfil.
- **Entrada limpa (ideia do reel, arte própria):** entrada da dona
  (`/auth.html`) e boas-vindas da cliente sem abas — ilustração própria
  no topo (flor em arco com calendário, SVG creme/vinho), título curto
  e botões grandes descidos para o polegar: **"Continuar com Google"**
  (só quando ligado, ver abaixo) acima do e-mail, **"Continuar com
  e-mail"** abre o formulário de entrar e **"Criar conta"** o de criar,
  com etiqueta **"Último usado"** no botão que a pessoa usou da última
  vez naquele aparelho (`ba_ultimo_uso_dona` / `ba_ultimo_uso_cliente`,
  incluindo `google`) e **Termos** (`/termos.html`) e **Privacidade**
  pequenos embaixo. Sem Apple e sem botão quebrado: sem as variáveis
  do Google, o botão nem aparece.
- **Login com Google (OAuth):** ligado pelas variáveis de ambiente
  `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no Railway (o segredo
  fica só no servidor, nunca no código nem no navegador).
  Redirecionamento registrado no Google:
  `https://bella-agenda-production-4bdc85a0.up.railway.app/api/auth/google/callback`
  (se o domínio mudar, registrar o novo endereço lá também).
  `/api/auth/google?para=dona|cliente&salao=<slug>` começa o fluxo com
  state assinado de 10 min + cookie HttpOnly do mesmo nonce (o retorno
  só vale no navegador que começou) e PKCE; o callback confere state e
  cookie, troca o código no servidor e só aceita **e-mail verificado**
  pelo Google. Conta existente com o mesmo e-mail entra na **mesma**
  conta (vincula o `google_sub`, sem duplicar); conta nova nasce sem
  senha nossa (`pass ''`, não entra por senha; cliente só-Google apaga
  a própria conta sem senha). E-mail de dona nas boas-vindas entra na
  conta de dona, sem virar cliente. Sessões e isolamento iguais aos de
  sempre (dona e cliente 7 dias, tokens separados), limite de
  tentativas no começo e no retorno, e o token volta no fragmento
  (`#`) do endereço, apagado pela página na hora.
- **Conta da cliente (igual ao Nobre):** ao abrir o link do salão, telinha
  flutuante de boas-vindas creme/vinho aparece já de cara, com
  **X grande e bem visível** no canto e **"Ver sem entrar"**
  bem claro — agendar sem login continua funcionando. Quem fechou no X
  ou em "Ver sem entrar" vê a página normalmente naquela abertura;
  recarregar ou abrir o link de novo mostra a telinha de cara outra vez
  (a dispensa não fica guardada). Cliente logada e dona logada neste
  salão não recebem a telinha; token vencido ou de outro salão não
  esconde as boas-vindas. HTML/JS/CSS revalidam sempre, para página
  velha em cache não segurar correção nova. Conta com nome, e-mail, senha,
  WhatsApp e aniversário opcional; agendamento feito logada fica ligado à
  conta e aparece em Agendamentos em qualquer celular (os guardados no
  aparelho entram junto, sem duplicar; agendamento antigo de visita não é
  "reivindicado" pelo telefone, por segurança). Perfil mostra a conta,
  editar, sair e **apagar a própria conta** (com senha; anonimiza os
  agendamentos antigos e mantém o relatório do salão).
- **Segurança:** conta da cliente em tabela/token próprios — nunca abre
  painel nem dado de outra cliente, e token da dona não abre conta de
  cliente. Senha de 8 a 128 caracteres, guardada com hash bcrypt; limite
  de tentativas de login/cadastro/exclusão; sessão da cliente e da dona
  de 7 dias, com **revogação no servidor ao sair** (versão de sessão:
  token antigo/copiado morre); erro genérico sem revelar se o e-mail
  existe. Cadastro por senha com o e-mail do administrador é travado
  (admin novo só pelo Google verificado) e, ao vincular o Google a uma
  conta que tinha senha nunca confirmada, a senha antiga é invalidada e
  as sessões dela revogadas. Eventos de login/cadastro/logout e ações
  do administrador vão para o log do servidor (e-mail mascarado, sem
  senha/token). Upload tem cota por salão (foto+vídeo somados, padrão
  250 MB / 400 arquivos, ajustável por `BELLA_UPLOAD_QUOTA_BYTES` /
  `BELLA_UPLOAD_QUOTA_FILES`) e corpo JSON grande só nas rotas de
  upload (resto da API: 256 KB). Código de cupom/vale gerado tem 10
  caracteres sorteados; código manual precisa de pelo menos 8; conferir
  desconto não revela o saldo que sobra no vale. Foto/vídeo de serviço,
  pacote, profissional, capa e fundo só aceitam upload do próprio salão
  ou link https direto. Link do agendamento expira 7 dias depois do
  atendimento. Em produção, `SESSION_SECRET` com pelo menos 32
  caracteres é obrigatório — sem ele o servidor não sobe. Cabeçalhos de
  segurança (CSP, nosniff, frame, referrer, permissions, HSTS em HTTPS)
  e API sem cache. **CSP ainda usa `'unsafe-inline'`** em script/estilo:
  as páginas têm script inline e centenas de `onclick`/`style` inline;
  tirar sem quebrar exige migrar tudo para arquivos externos e trocar os
  handlers inline por `addEventListener` (trabalho futuro, com teste
  visual). O resto da CSP já é fechado (`default-src`, `connect-src`,
  `frame-ancestors`, `base-uri` e `form-action` só `'self'`; imagem e
  mídia https porque a dona pode usar foto/vídeo externo https). Página
  de privacidade simples em `/privacidade.html`, ligada nas
  boas-vindas, no Perfil, no início e no login da dona.
- **Vídeos de fundo tipo story:** no Perfil → Visual do salão, a dona
  adiciona vários vídeos de uma vez da galeria/pasta (ou um por URL
  .mp4/.webm/.mov), até 6 vídeos de até 15 MB cada, com reordenar
  (↑ Antes / ↓ Depois) e excluir. No topo da página da cliente eles
  passam em sequência (mudo, sem controles, barrinhas de story, troca
  em até 12s por vídeo) atrás do degradê vinho, com nome/saudação/busca
  legíveis por cima. Sem vídeo, continua a foto de capa; quem prefere
  menos movimento (`prefers-reduced-motion`) ou economiza dados também
  fica na foto. Upload validado pelos bytes reais (MP4/MOV `ftyp`, WebM
  EBML), salvo em `uploads/<salon_id>` no volume; excluir apaga o
  arquivo. Na demonstração da Sara nenhum vídeo foi baixado do Instagram:
  fica a foto até ela subir os dela.
- **Vídeo nos produtos:** serviço e pacote têm `video_url` (migração
  automática). Upload em `POST /api/salons/:id/item-video`, só a dona
  daquele salão, validado pelos bytes reais e salvo em
  `uploads/<salon_id>` no volume; trocar/excluir o vídeo (ou excluir o
  serviço/pacote) apaga o arquivo se ninguém mais usa. Na página da
  cliente o vídeo aparece no pacote em destaque, nos recomendados, na
  lista de serviços e na tela de reserva, pausando fora da tela; tocar
  continua abrindo o agendamento.
- **Ícones flutuantes na lateral** da página da cliente: coluna fixa à
  direita, acima da barra de baixo, acompanhando a tela, um em cima do
  outro — 📍 local (abre o mapa com o endereço), WhatsApp (mensagem pronta)
  e Instagram (abre o perfil), redondos em creme/vinho/rosa com sombra
  suave (WhatsApp em verde discreto, Instagram em degradê rosé/dourado).
  Cada ícone só aparece se o dado estiver cadastrado no Perfil → Visual
  do salão (endereço, WhatsApp e Instagram @ ou link, guardado só o @);
  nada de botão quebrado. Na demonstração da Sara o Instagram
  @sa.naturalbeauty já vem preenchido uma vez; local/WhatsApp aparecem
  quando forem cadastrados.
- **Pacotes:** a dona cadastra em Serviços → Pacotes (nome, descrição, foto
  da galeria ou URL, **vídeo curto do pacote** igual ao do serviço, preço,
  serviços inclusos com caixinhas, duração total
  sugerida pela soma e editável, pausar). Na página da cliente, "Pacotes em
  destaque"; agenda como um serviço, com conflito pela duração total e preço
  do pacote gravado no agendamento (relatório/comanda usam esse preço).
  Pacotes de exemplo criados uma vez: "Pacote Noiva" (Sara, preço de
  exemplo) e "Pacote Dia de Beleza" (Studio Bella).
- **Aniversariantes (Clientes):** data de nascimento opcional no agendamento
  da cliente, no agendamento manual e editável na lista de clientes do
  painel (guardada por salão + WhatsApp). Lista do mês com destaque para
  hoje e botão "Parabéns" no WhatsApp com mensagem pronta.
- **Clientes sumidas (Clientes):** quem já veio, está sem horário marcado e
  não agenda há 30+ dias (selo 30/60 dias), com botão "Chamar de volta" no
  WhatsApp com convite pronto.
- **Comanda do dia (Início):** atendimentos de hoje com horário, cliente,
  serviço/pacote, valor, pago/pendente e forma de pagamento (marcar pago
  ali mesmo); totais previsto/recebido (por Pix/cartão/dinheiro)/a receber
  e **fechar o caixa do dia** (guarda a foto dos totais; fechar de novo
  atualiza, reabrir desfaz).
- Avisos de WhatsApp: na confirmação, botão "Receber aviso no WhatsApp" para a
  cliente; no painel, lista "Lembretes de hoje/amanhã" com enviar confirmação e
  enviar lembrete (mensagem pronta, um toque da equipe — não é automático).
  O envio fica registrado (`confirmation_sent_at`/`reminder_sent_at`), pronto
  para automação futura via API oficial do WhatsApp.

- **Avaliações:** depois do atendimento concluído, a cliente avalia de 1 a 5
  estrelas com comentário opcional pelo link do agendamento, uma vez por
  agendamento. Nota média e avaliações aparecem na página do salão e no
  painel. Nunca são inventadas.
- **Cupons (Serviços):** a dona cria cupom com código, desconto em % ou R$,
  validade, limite de uso e ativo/pausado. A cliente digita ao agendar (dá
  para conferir o valor antes), o desconto fica gravado no agendamento e cai
  no fluxo/relatório. Vencido, esgotado, pausado ou de outro salão é
  recusado com aviso claro. Cancelar devolve o uso do cupom.
- **Vale-presente (Serviços):** a dona cria vales com valor, código (ou gera
  um), para quem, quem comprou e validade; a cliente usa o código ao
  agendar como desconto até o saldo, e o que sobrar fica guardado. Painel
  mostra criados, usos e saldo. Sem cobrança online por enquanto — a dona
  vende e registra, estrutura pronta para pagamento futuro. Cancelar
  devolve o saldo.
- **Fila de espera:** sem horário bom, a cliente entra na fila na tela de
  reserva com nome, WhatsApp, serviço/pacote e dia que quer. No painel
  (Início), a dona vê a fila na ordem e chama pelo WhatsApp com mensagem
  pronta, um toque; fica registrado quem já foi chamada. Estrutura pronta
  para aviso automático futuro, sem fingir envio automático.

- **Ajuda / Assistente no painel:** botão flutuante "💬 Ajuda / Assistente"
  acima da barra de baixo, só para a dona logada (o botão só aparece depois
  que o servidor confirma o login em `/api/auth/me`), abrindo um chat
  creme/vinho arredondado. Perguntas rápidas: cadastrar serviço, foto/vídeo,
  cupom e vale-presente, compartilhar o link, fila de espera, fluxo de caixa
  e comanda, aniversariantes e clientes sumidas, folga e horários e esqueci
  a senha. Pergunta digitada é respondida por palavras-chave sem
  acento/caixa (também pacote, WhatsApp/lembretes, pagamento, avaliações,
  agenda, relatórios, profissionais e visual); o que não sabe, responde
  honestamente que ainda não sabe e sugere as perguntas rápidas. As
  respostas dizem os limites atuais: sem cobrança online, WhatsApp não é
  automático e sem recuperação de senha por e-mail. Botão "Quero um
  assistente pessoal ↗" abre https://muse.ai em nova aba, explicando que
  é uma conta separada. Genérico para todas as donas: não lê dados de salão
  nem de cliente.

## Colocar no ar (quando o Nicolas aprovar)

1. Criar repositório no GitHub e subir o código.
2. Railway (ou Render): novo serviço a partir do repositório.
3. Variáveis: `SESSION_SECRET` (obrigatório em produção, texto longo e
   aleatório com pelo menos 32 caracteres) e `ADMIN_EMAIL`.
4. Volume persistente montado em `/data` (banco e fotos sobrevivem a redeploy) —
   o código usa `RAILWAY_VOLUME_MOUNT_PATH`/`DB_PATH` automaticamente.
5. Nicolas entra como admin pelo Google com o e-mail de `ADMIN_EMAIL`
   (cadastro por senha desse e-mail é travado de propósito).

## Ainda não tem (depois)

Comissão, pagamento online da cliente (hoje o pagamento é só registrado pela dona), lembrete automático sem toque
(hoje é um toque no botão do WhatsApp), recuperação de senha por e-mail,
domínio próprio e app na Play Store.
