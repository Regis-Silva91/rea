# Timer Pro — Worker de integração Cakto

## Endpoints implementados

- `GET /health`: responde com o estado básico do Worker.
- `POST /webhooks/cakto`: valida timestamp, assinatura HMAC-SHA256 e o campo `secret`; processa eventos de assinatura.

## Configuração do Worker

O arquivo `wrangler.toml` define o Worker `timer-pro` e o binding KV `EVENTS`. **Antes de qualquer deploy, confirme no painel Cloudflare que o ID configurado corresponde ao namespace de produção correto.** Não substitua o ID com base apenas no nome do binding.

Configurar no painel Cloudflare:
- Secrets: `CAKTO_WEBHOOK_SECRET`, `FIREBASE_SERVICE_ACCOUNT_EMAIL` e `FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY`.
- Variables: `FIREBASE_DATABASE_URL`, `CAKTO_MONTHLY_PRODUCT_ID` e `CAKTO_YEARLY_PRODUCT_ID`.
- Binding KV: `EVENTS`, apontando para o namespace validado para o ambiente.

Nunca coloque credenciais no repositório, no frontend ou no chat.

## Eventos e regras de acesso

- Eventos pagos: `purchase_approved`, `subscription_renewed` e `subscription_late_recovered`.
- Cancelamento, pausa e atraso preservam somente o período que já foi pago.
- Reembolso e chargeback revogam o acesso quando correspondem ao ciclo mais recente.
- Produtos desconhecidos e fixtures de teste não concedem Premium.
- O mensal usa mês-calendário e o anual usa ano-calendário, com ajuste para o último dia do mês.
- A atualização do entitlement usa ETag + `If-Match` no Realtime Database e recibos de eventos/pedidos para evitar extensão duplicada em entregas concorrentes.

A associação de uma compra é feita pelo e-mail do pedido contra `checkoutIntents`. O Worker recusa quando não encontra uma conta ou quando encontra mais de uma correspondência.

## Testes

Execute `npm test --prefix worker`. Os testes automatizados incluem regras de período, assinatura HMAC, eventos de ciclo, pedidos duplicados, concorrência simulada e e-mail ambíguo.

Esses testes usam mocks. Eles **não** comprovam que os secrets, o KV, as regras Firebase, a conta Cakto ou o webhook real estão configurados corretamente.

## Bloqueios antes do lançamento

1. Confirmar no Cloudflare a versão ativa do Worker, o binding KV e todas as variables/secrets, sem revelar valores secretos.
2. Confirmar no Firebase Authentication que Email/Senha está habilitado e publicar/revisar `firebase-sales-rules.json` no projeto correto.
3. Confirmar no Firebase que as regras ativas realmente protegem `checkoutIntents`, `entitlements` e as salas.
4. Confirmar no painel Cakto os dois produtos, os IDs, as formas de pagamento, renovação e a URL do webhook.
5. Fazer uma validação integrada segura, sem cobrança real, cobrindo concessão, renovação, cancelamento, atraso, recuperação, reembolso e chargeback.
6. Resolver a limitação arquitetural da interface: GitHub Pages entrega HTML/JavaScript público. O bloqueio Premium no navegador pode ser alterado pelo próprio usuário. As regras do Firebase protegem a sincronização, mas não impedem o uso local do cronômetro. Não anunciar essa barreira de frontend como proteção comercial inviolável.

**Estado atual:** preparação isolada. Não ativar checkout, não mesclar em `main` e não implantar em produção até todos os bloqueios acima serem verificados.
