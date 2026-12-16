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

## Teste temporário de Premium (somente staging)

A tela da conta mostra ferramentas internas somente para a conta verificada definida em `STAGING_TEST_EMAIL`. No momento, essa lista contém o e-mail do proprietário de testes. O servidor também valida o token Firebase e o e-mail em cada operação; ocultar os botões não é a barreira de segurança.

- `POST /__staging/premium/test-access`: informa se a conta autenticada está autorizada a usar as ferramentas.
- `POST /__staging/premium/grant`: concede Premium por exatamente 60 minutos no projeto `timer-pro-testes`.
- `POST /__staging/premium/restore`: restaura o entitlement anterior (ou remove o registro se não existia).

A concessão guarda uma cópia anterior em `stagingPremiumTestBackups/<uid>`. Uma segunda concessão é recusada até a restauração. O vencimento de 60 minutos bloqueia o acesso mesmo que a restauração não seja chamada. A gravação administrativa usa uma service account cuja configuração é validada para o projeto `timer-pro-testes`; ela não é enviada ao navegador. As regras do RTDB continuam fechadas para escrita pelo cliente.

### Configuração obrigatória antes do primeiro uso

1. No Google Cloud/Firebase, crie uma service account exclusiva no projeto `timer-pro-testes` (nunca use uma chave da produção).
2. Conceda a essa conta somente a função administrativa necessária no Realtime Database desse projeto (`Firebase Realtime Database Admin`).
3. Gere uma chave JSON e cadastre o conteúdo completo como **Secret** no Worker Cloudflare `timer-pro-gateway-staging`, com o nome exato `FIREBASE_STAGING_SERVICE_ACCOUNT_JSON`.
4. Preserve o segredo `SESSION_SECRET` já existente. Não coloque a chave JSON no GitHub, em `wrangler.toml`, no navegador ou nesta conversa.
5. Aguarde o deploy do Worker após cadastrar o secret. O código falha de forma fechada se a credencial não estiver configurada ou se o projeto da service account não for `timer-pro-testes`.

A conta autorizada é configurada por `STAGING_TEST_EMAIL` em `wrangler.toml`. Para trocar a conta de teste, altere esse valor somente com revisão do responsável.

## Isolamento e segredos

O `wrangler.toml` contém somente a configuração pública do Firebase `timer-pro-testes` (API key Web e identificadores públicos). O código rejeita qualquer projeto ou URL que não corresponda ao Firebase de staging.

Os segredos usados em runtime são:

- `SESSION_SECRET`: valor aleatório com pelo menos 32 caracteres, cadastrado como Secret no Worker Cloudflare.
- `FIREBASE_STAGING_SERVICE_ACCOUNT_JSON`: chave JSON da service account exclusiva do projeto `timer-pro-testes`, cadastrada como Secret no Worker Cloudflare; usada somente pelas rotas de concessão/restauração de teste.

O arquivo declara `secrets.required = ["SESSION_SECRET"]`, portanto a publicação deve falhar se esse segredo não estiver configurado. A credencial administrativa é opcional para manter o gateway e a consulta Premium funcionando; as rotas de concessão/restauração permanecem indisponíveis até ela ser cadastrada. Nunca coloque esse valor no GitHub, no repositório, em variáveis públicas ou em logs.

A consulta normal do Premium valida o Firebase ID token pelo Identity Toolkit e lê `entitlements/<uid>` usando as regras do Realtime Database, sem service account. Somente as rotas internas de concessão/restauração usam a service account de staging descrita acima.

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
