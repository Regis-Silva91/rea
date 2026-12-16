# Timer Pro — gateway protegido (staging)

Este Worker é uma camada separada do webhook Cakto. Ele serve o aplicativo estático somente depois de validar a sessão e consultar o entitlement Premium no Firebase. Não altera o Worker de pagamentos.

## Rotas

- `GET /health`: diagnóstico sem dados sensíveis.
- `GET /public-config`: configuração pública do Firebase de staging (a chave Web é pública por definição).
- `GET /conta.html`: tela de login/cadastro, pública.
- `POST /session`: recebe um Firebase ID token no cabeçalho Bearer, valida a identidade pelo endpoint oficial Firebase Identity Toolkit, exige e-mail confirmado e Premium ativo e emite cookie assinado, HttpOnly, Secure, SameSite=Strict, com validade de 10 minutos.
- `POST /logout`: encerra a sessão no navegador.
- Todas as demais rotas GET/HEAD, incluindo `/`, `/index.html`, `/firebase-sync.js`, `/service-worker.js` e o manifesto, exigem cookie válido e entitlement ativo. O Firebase é consultado em cada requisição protegida; falha de consulta bloqueia o conteúdo.

## Variáveis e secrets do Worker

Variáveis públicas de staging:
- `FIREBASE_WEB_API_KEY`
- `FIREBASE_AUTH_DOMAIN`
- `FIREBASE_DATABASE_URL`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_APP_ID`
- `FIREBASE_STORAGE_BUCKET` (opcional)
- `FIREBASE_MESSAGING_SENDER_ID` (opcional)

Secret:
- `SESSION_SECRET` (segredo aleatório com pelo menos 32 caracteres).

O Worker valida o Firebase ID token pelo Identity Toolkit e lê `entitlements/<uid>` usando o próprio token do usuário e as regras do Realtime Database. Assim, o gateway não precisa de chave privada de service account nem de permissão administrativa ampla. O cookie de sessão é criptografado com AES-GCM, HttpOnly, Secure e SameSite=Strict. O ID token fica dentro do cookie criptografado e é renovado pelo navegador a cada cinco minutos. Configure somente os dados públicos do projeto `timer-pro-testes` e o secret de sessão de staging; nunca use dados de produção.

## Publicação de staging

1. Criar o Worker `timer-pro-gateway-staging` no Cloudflare, separado de `timer-pro-staging` (webhook).
2. Configurar as variáveis e secrets acima com os dados do Firebase de testes.
3. Conferir que o banco staging contém as regras de `firebase-sales-rules.json`, Auth Email/Senha está habilitado e a conta de teste tem e-mail confirmado.
4. Executar `npm test --prefix timer-pro-edge`.
5. Publicar somente com `npx wrangler deploy --config timer-pro-edge/wrangler.toml` após confirmar as variáveis e secrets. Validar /health, /public-config, login, bloqueio sem Premium, acesso com Premium, expiração e revogação.
6. Não desligar GitHub Pages nem alterar o domínio de produção durante o teste. O corte de tráfego exige etapa separada e aprovação após staging validado.

## Limite importante

O gateway impede o acesso ao aplicativo hospedado por esta origem sem assinatura ativa. Como o repositório GitHub e o código-fonte do cronômetro são públicos, isso não torna impossível copiar ou reimplementar o cronômetro localmente. Para uma política de proteção absoluta do código seria necessário mudar a distribuição e/ou mover funções essenciais para servidor. O objetivo desta etapa é fechar o bypass pela hospedagem oficial e proteger todos os arquivos servidos pela origem de staging.

## Cache e offline

O Worker envia `Cache-Control: private, no-store, no-cache` em todos os recursos protegidos. O service worker da versão gateway não mantém cópia offline do aplicativo. A autorização é revalidada em cada requisição protegida.
