# TikTok Snake Live AI

Central de controle para lives interativas no TikTok com o jogo da cobrinha:
espectadores enviam presentes e mudam o jogo ao vivo (macas, bombas, combos e o
presente Leao que encerra a composicao). A cobra joga sozinha com IA local
(BFS/A*), voce controla tudo pelo Admin e transmite a janela **Live Mode**
capturada pelo **TikTok LIVE Studio**.

---

## 1. Arquitetura (4 componentes independentes)

- ADMIN (raiz /): sprites .html/.css/.js servidos do disco (pasta public).
  Fala com o backend por WebSocket/POST e com a Live por BroadcastChannel.
- BACKEND (Render, Node.js - server.js): serve Admin+Live, /health, recebe
  eventos em POST /api/events, deduplica, guarda os ultimos 200 e retransmite.
- LIVE MODE (/live): Canvas 2D local + IA local BFS/A*, video,
  textos e alertas. E a janela capturada pelo TikTok LIVE Studio.
- PONTE TIKTOK (opcional, na sua maquina): tiktok-bridge.example.js posta os
  eventos reais detectados para o backend.

| Componente | Onde roda | Responsabilidade |
|---|---|---|
| ADMIN | seu navegador | configuracoes, editor de presentes/temas, simulacao, conexoes, Dashboard |
| GAME ENGINE | navegador (previa do Admin + Live) | logica da cobra, IA 5 niveis, colisoes, vidas, bombas com expiracao |
| LIVE MODE (/live) | janela separada do navegador | somente o que o publico ve: jogo, HUD, video, textos, alertas (9:16) |
| BACKEND | Render Web Service | servir as paginas, health check, receber eventos, WebSocket, dedupe |

> O jogo NAO e processado no Render: la so trafegam eventos pequenos
> (presente/seguidor/comentario). Toda a renderizacao e local (Canvas 2D).

### Sincronizacao Admin x Live
Mesma origem => localStorage (config) + BroadcastChannel (+ evento storage
como fallback) + IndexedDB (arquivos). Mudou no Admin, refletiu na Live **sem
recarregar**. Por isso o recomendado e servir Admin e Live pelo mesmo backend
(local ou Render), como ja esta montado.

### Desempenho (prioridade J1 Mini)
- Sem libs de UI, sem Three.js/WebGL. Canvas 2D, DOM atualizado so quando muda.
- Logica (celulas/seg) independente do FPS de desenho.
- ULTRA LEVE 20 FPS sem particulas/sombras/gradientes/imagem de fundo;
  EQUILIBRADO 30 FPS; VISUAL 60 FPS - trocavel ao vivo na aba Live Studio.
- IA com teto de busca (max. 4000 nos) e descarte de atraso acumulado.

---

## 2. Como rodar localmente (para testar hoje)

**Pre-requisito:** Node.js 18+ instalado nesta maquina (nodejs.org, versao LTS).
Sem Node, use direto o deploy no Render (passo 3).

    cd tiktok-snake-live-ai
    npm install
    $env:EVENT_API_KEY="uma-chave-local-de-teste"    (PowerShell, opcional p/ demo)
    npm start

- Admin: http://localhost:3000/
- Live Mode: http://localhost:3000/live
- Health: http://localhost:3000/health

1. No Admin, aba Jogo: clique nos presentes para simular (Rosa, Galaxia...).
2. Clique em ABRIR LIVE MODE - a cobrinha reage na outra janela.
3. Clique uma vez na janela da Live (libera o audio do navegador).
4. Mude cores/velocidade/IA durante o teste: tudo reflete ao vivo.

Funciona **sem TikTok**: todo o fluxo de presentes/combos/alertas e simulavel.

---

## 3. Deploy no Render (backend)

1. Envie esta pasta para um repositorio Git (GitHub) - **sem** node_modules.
2. No painel do Render: New > Web Service e conecte o repo
   (ou use o Blueprint render.yaml da raiz: New > Blueprint).
3. Build: npm install - Start: npm start - Health check: /health.
4. Em Environment, crie EVENT_API_KEY com uma chave longa e secreta
   (o render.yaml ja referencia a variavel sem valor versionado).
5. Abra https://SEU-SERVICO.onrender.com - Admin e Live ja estao la.
6. No Admin > Conexoes: cole a URL do serviço + a mesma chave em
   "Chave do cliente", clique em Testar conexao e depois Conectar.

**Limitacoes do plano free do Render:** o servico *dorme* sem trafego e leva
~30-60 s para acordar (a primeira conexao/health pode parecer "fora do ar");
WebSockets caem no sleep e sao reconectados automaticamente com backoff.
Faca um teste de conexao antes de entrar ao vivo.

> Seguranca: a chave real vive **so** nas variaveis do Render (e na ponte,
> fora do repo). No navegador fica apenas a chave digitada na aba Conexoes
> (localStorage deste PC). Sem EVENT_API_KEY o backend roda em modo demo local
> com endpoints abertos - **nao use assim em producao**.

---

## 4. Transmitir com o TikTok LIVE Studio

1. Abra o Admin (local ou Render) e clique em ABRIR LIVE MODE.
2. No TikTok LIVE Studio, adicione uma fonte de **captura de janela** e
   selecione a janela da Live Mode.
3. Deixe a janela em formato vertical **9:16** (720x1280 ou 1080x1920 -
   a composicao se adapta ao tamanho da janela).
4. Deixe o Admin aberto ao lado: alteracoes la aparecem na transmissao na hora.
5. Para arrastar video/textos com o mouse, use "Abrir Live em modo edicao".

Nao usamos OBS nem camera virtual: a fonte e a propria janela do navegador.

---

## 5. Integracao com eventos do TikTok - limitacao importante

O TikTok **nao oferece API publica oficial** de eventos de live (presentes,
seguidores, comentarios) para contas comuns. Portanto nao existe um botao
"conectar TikTok" magico. As vias reais:

**A) Ponte local (recomendado para comecar)** - arquivo
tiktok-bridge.example.js (Node, na sua maquina, fora do Render):

    npm install tiktok-live-connector
    $env:BACKEND_URL="https://SEU-SERVICO.onrender.com"
    $env:EVENT_API_KEY="sua-chave"
    node tiktok-bridge.example.js SEU_USUARIO_TIKTOK

Com a sua conta **ao vivo**, ela escuta os eventos e posta no backend.
**Capture os giftId reais dos logs** e cadastre-os no editor de presentes
(campo "ID real TikTok") - IDs variam por regiao/conta.

**B) Webhook/POST direto** em POST /api/events (ou /api/tiktok/webhook),
header x-api-key: SUA_CHAVE, corpo JSON:

    { "type": "gift", "id": "unico-por-presente",
      "user": { "id": "u1", "name": "maria" },
      "giftId": "12345", "giftName": "Galaxia", "count": 3, "coins": 3000 }

Tipos aceitos: gift, follow, share, comment, like. O backend valida,
deduplica por id (janela de 10 min) e retransmite via WebSocket para Admin
e Live. Enquanto a ponte nao estiver ligada, use a **simulacao** do Admin.

**Presente Leao (29.999 moedas):** executa animacao especial, som e mensagem
de encerramento **na composicao local** e para o jogo. Encerrar a live dentro
do TikTok continua manual, no LIVE Studio/plataforma - nenhum programa externo
consegue fazer isso pela sua conta sem violar os termos.

---

## 6. Mapa de arquivos

    tiktok-snake-live-ai/
    |-- server.js                  backend: estatico + /health + /api/events + WS /ws
    |-- package.json               Node >=18, dependencia unica: ws
    |-- render.yaml                Blueprint do Render (web service free)
    |-- .env.example               variaveis esperadas
    |-- tiktok-bridge.example.js   ponte OPCIONAL com o TikTok (nao roda no Render)
    |-- README.md                  este arquivo
    +-- public/
        |-- index.html             ADMIN (11 secoes)
        |-- live.html              LIVE MODE (/live)
        |-- css/admin.css
        |-- css/live.css
        +-- js/
            |-- config.js          padroes/temas/presentes, storage, IndexedDB, audio
            |-- snake.js           engine Canvas 2D + IA BFS/A* (5 niveis)
            |-- admin.js           central de controle completa
            +-- live.js            composicao transmitida + fila de eventos

## 7. Etapas x status

| Etapa | Conteudo | Status |
|---|---|---|
| 1 | Interface, jogo, configuracoes | OK |
| 2 | Presentes, combos, fila, simulacao | OK |
| 3 | Backend Render + WebSocket + health | OK |
| 4 | Integracao TikTok LIVE | via ponte externa (ver secao 5) - sem API oficial |
| 5 | Editor visual, videos/camera, audio, alertas | OK (crop de video fora do escopo: pesado demais p/ J1 Mini) |
| 6 | Live Mode independente p/ LIVE Studio | OK |
| 7 | Otimizacao J1 Mini (3 perfis) | estrutura pronta; o teste de FPS real precisa ser feito no seu J1 Mini |

## 8. Problemas comuns

| Sintoma | Causa provavel / solucao |
|---|---|
| Live nao reage ao presente simulado | Live em outra origem (http vs https/localhost) => config nao sincroniza. Use a mesma origem do Admin. |
| Sem som na Live | Politica de autoplay: clique uma vez na janela da Live ao abrir. |
| Video/camera nao aparece na Live | Video fica no IndexedDB **deste navegador/PC** (nao vai ao Render): rode a Live no mesmo navegador do Admin. Camera exige HTTPS ou localhost + permissao. |
| "Testar conexao" falha na 1a vez | Render free dormindo: aguarde ~1 min e tente de novo. |
| Presente real nao dispara | giftId nao cadastrado ou ponte desligada/conta offline: confira o log da ponte e o campo "ID real TikTok". |
| Admin abre, Live nao | Rode pelo backend (npm start) - o caminho /live e uma rota do servidor. Abrir o HTML por file:// nao funciona. |

## 9. Licenca / uso

Projeto pessoal para as suas lives. A ponte do TikTok usa biblioteca de
terceiros e pode parar de funcionar se a plataforma mudar - a simulacao local
e todo o restante continuam operando independentemente.
