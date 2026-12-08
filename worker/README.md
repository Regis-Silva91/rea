# Timer Pro — webhook Cakto

## Endpoint

- Health check: `GET /health`
- Recebimento: `POST /webhooks/cakto`

O Worker valida os cabeçalhos `X-Cakto-Timestamp` e `X-Cakto-Signature` com HMAC-SHA256 sobre `{timestamp}.{corpo bruto}`, tolerância de cinco minutos, e confere também o campo `secret` do JSON. O processamento duplicado é controlado pelo namespace KV `EVENTS`.

## Configuração pendente

1. Criar um namespace KV chamado `EVENTS` no Cloudflare Workers.
2. Copiar o ID gerado para `kv_namespaces[0].id` em `wrangler.toml`. O valor atual é um marcador e não permite deploy.
3. Cadastrar no Worker, como secrets (nunca no GitHub ou no frontend):
   - `CAKTO_WEBHOOK_SECRET`
   - `FIREBASE_SERVICE_ACCOUNT_EMAIL`
   - `FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY`
   - `FIREBASE_DATABASE_URL`
   - `CAKTO_MONTHLY_PRODUCT_ID`
   - `CAKTO_YEARLY_PRODUCT_ID`
4. Depois do deploy, cadastrar na Cakto a URL `https://<nome-do-worker>.<subdominio>.workers.dev/webhooks/cakto`.

## Eventos tratados

- Compra aprovada: `purchase_approved`
- Renovação paga: `subscription_renewed`, `subscription_late_recovered`
- Cancelamento: mantém acesso até o fim do período já pago
- Reembolso e chargeback: revogam o acesso
- Atraso/recusa de renovação: mantém acesso somente até o vencimento já pago

O plano mensal usa 30 dias; o anual, 365 dias. O frontend também precisa conferir `expiresAt` antes de liberar Premium.

## Testes e segurança

Execute `npm test` nesta pasta. Os testes existentes cobrem períodos, renovação, cancelamento, reembolso, chargeback, assinatura HMAC e evento fictício da Cakto.

**Estado:** código preparado na branch `timer-pro-sales`, mas ainda não implantado. O KV ID e os secrets dependem do painel Cloudflare. Os botões de pagamento devem permanecer desativados até os testes reais passarem.
