# Timer Pro — estrutura de vendas (em preparação)

## Decisões
- Cakto como único processador de pagamentos.
- Firebase Authentication + Realtime Database.
- Cloudflare Worker para validar webhooks Cakto.
- GitHub Pages para a interface.
- Planos: mensal R$ 19,90; anual R$ 197,00.
- Sem Supabase, Stripe ou serviços pagos.

## Página de conta criada
- `conta.html` foi adicionada nesta branch isolada.
- Cadastro por e-mail/senha, login, redefinição de senha e confirmação de e-mail.
- Consulta de entitlement Premium por UID.
- Cria checkout intent para usuário com e-mail confirmado.
- Não há checkout ativo e a página informa que o pagamento está desativado.
- A página não foi integrada ao cronômetro publicado e não está acessível pela versão principal até merge/deploy.

## Ativação necessária no painel
1. Firebase Console → projeto `timer-do-palestrante` → Authentication → Sign-in method → Email/Password → Enable → Save.
2. Criar credencial de serviço no Google Cloud/Firebase para o Worker; guardar JSON localmente e cadastrar os campos como secrets no Cloudflare (nunca commitar nem enviar no chat).
3. Criar namespace KV e substituir o ID placeholder em `worker/wrangler.toml`.
4. Configurar secrets do Worker: segredo Cakto, e-mail da service account, chave privada, URL RTDB e IDs dos produtos mensal/anual.
5. Criar produtos/assinaturas e copiar os IDs reais e URLs de checkout da Cakto.
6. Configurar as regras do RTDB somente depois de comparar o ruleset completo atual. Não aplicar `firebase-sales-rules.json` sem validação final.
7. Assinar eventos e validar payloads reais, renovação, cancelamento, atraso, recuperação, reembolso e chargeback.

## Estado e limitações
A branch é isolada da versão publicada. Não houve deploy nem alteração do cronômetro principal. O Worker ainda é um protótipo e NÃO está pronto para produção: cálculo de período, cancelamento, atraso, reativação, associação de compra/usuário e idempotência exigem revisão e testes com payloads oficiais reais. O código não deve liberar Premium com evento de teste ou produto desconhecido. Não publique checkout até a bateria de testes passar.

## Testes automatizados
O workflow `.github/workflows/timer-pro-check.yml` valida a sintaxe do Worker e do JavaScript da página de conta. Isso não substitui testes de integração com Firebase/Cakto.

## Preservação
`index.html`, `firebase-sync.js` e o deploy Pages da branch `main` permanecem intocados.
