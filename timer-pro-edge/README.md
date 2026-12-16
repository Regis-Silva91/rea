# Timer Pro — gateway protegido (staging)

Este Worker é uma camada separada do webhook Cakto. Ele serve o aplicativo estático somente depois de validar a sessão e consultar o entitlement Premium no Firebase. Não altera o Worker de pagamentos.

## Rotas

- `GET /health`: diagnóstico sem dados sensíveis.
- `GET /public-config`: configuração pública do Firebase de staging.
- `GET /conta.html`: tela de login/cadastro, pública.
- `POST /session`: valida Firebase ID token, exige e-mail confirmado e Premium ativo e emite cookie AES-GCM HttpOnly, Secure, SameSite=Strict por 10 minutos.
- `POST /logout`: encerra a sessão no navegador.
- `GET /session/validate`: revalida a sessão e o Premium.
- Todas as demais rotas GET/HEAD exigem cookie válido e entitlement ativo. O Firebase é consultado em cada requisição protegida; falha de consulta bloqueia o conteúdo.

## Isolamento e segredos

O `wrangler.toml` contém somente a configuração pública do Firebase `timer-pro-testes` (API key Web e identificadores públicos). O código rejeita qualquer projeto ou URL que não corresponda ao Firebase de staging.

O único segredo necessário em runtime é:

- `SESSION_SECRET`: valor aleatório com pelo menos 32 caracteres, cadastrado como Secret no Worker Cloudflare.

O arquivo declara `secrets.required = ["SESSION_SECRET"]`, portanto a publicação deve falhar se esse segredo não estiver configurado. Nunca coloque esse valor no GitHub, no repositório, em variáveis públicas ou em logs.

O Worker valida o Firebase ID token pelo Identity Toolkit e lê `entitlements/<uid>` usando o token do próprio usuário e as regras do Realtime Database. Não precisa de service account nem de permissão administrativa ampla.

## Publicação sem GitHub Actions secrets

Este projeto usa o **Cloudflare Workers Builds / Git integration**. A autenticação GitHub↔Cloudflare e o token de build ficam gerenciados pelo próprio Cloudflare; não são necessários `CLOUDFLARE_API_TOKEN` ou `CLOUDFLARE_ACCOUNT_ID` no GitHub.

Configuração do Worker existente:

- Worker Cloudflare: `timer-pro-gateway-staging`
- Repositório: `Regis-Silva91/rea`
- Branch de produção do Worker (aqui significa somente o Worker de staging): `timer-pro-launch-prep`
- Root directory: `timer-pro-edge`
- Build command: `npm test`
- Deploy command: `npx --yes wrangler@4 deploy`
- Preview builds: desativados inicialmente.

Antes de conectar a branch, cadastrar `SESSION_SECRET` em **Workers & Pages → timer-pro-gateway-staging → Settings → Variables and Secrets → Add → Secret**. Não reutilizar nenhum segredo da produção.

Depois, em **Settings → Builds → Connect**, conectar o repositório e selecionar exatamente a branch acima. O nome do Worker deve continuar exatamente igual ao campo `name` deste `wrangler.toml`. O Cloudflare executará os testes e fará deploy a cada novo commit nessa branch.

## Validação após a publicação

1. `GET /health` deve retornar `{"service":"timer-pro-edge-staging","status":"ok"}`.
2. `GET /public-config` deve retornar o projeto `timer-pro-testes`.
3. Sem sessão, `/` e os arquivos do timer não podem ser entregues.
4. Sem Premium, login deve ser recusado.
5. Com conta de teste verificada e Premium ativo, o acesso deve funcionar.
6. Revogação e expiração devem bloquear o acesso.

Não desligar GitHub Pages nem alterar domínio, Worker ou Firebase de produção. O corte de tráfego exige etapa separada e aprovação após staging validado.

## Limite importante

O gateway impede o acesso ao aplicativo hospedado por esta origem sem assinatura ativa. Como o repositório GitHub e o código-fonte do cronômetro são públicos, isso não torna impossível copiar ou reimplementar o cronômetro localmente. Para proteção absoluta do código seria necessário mudar a distribuição e/ou mover funções essenciais para servidor.

## Cache e offline

O Worker envia `Cache-Control: private, no-store, no-cache` em todos os recursos protegidos. O service worker desta versão não mantém cópia offline do aplicativo. A autorização é revalidada em cada requisição protegida.


## Primeiro build (dezembro de 2026)

O primeiro build do gateway de staging é iniciado por um commit nesta branch. O comando de implantação configurado no Cloudflare usa `npx --yes wrangler@4 deploy` para fixar a versão principal do Wrangler e evitar prompts interativos.
