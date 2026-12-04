# Timer Pro — estrutura de vendas (em preparação)

## Decisões
- Cakto como único processador de pagamentos.
- Firebase Authentication + Realtime Database.
- Cloudflare Worker para validar webhooks Cakto.
- GitHub Pages para a interface.
- Planos: mensal R$ 19,90; anual R$ 197,00.
- Sem Supabase, Stripe ou serviços pagos.

## Ativação necessária
1. Habilitar Email/Senha em Firebase Authentication.
2. Criar regras para checkoutIntents e entitlements sem alterar timerRooms.
3. Criar Worker timer-pro e vincular KV EVENTS.
4. Configurar secrets no Worker (não versionar): segredo Cakto e credencial service account Firebase.
5. Configurar os IDs reais dos produtos mensal/anual.
6. Assinar os eventos purchase_approved, subscription_renewed, subscription_late, subscription_late_recovered, subscription_canceled, subscription_paused, subscription_resumed, subscription_renewal_refused, refund e chargeback.
7. Validar payload real e realizar testes antes de liberar vendas.

## Estado
Esta branch é isolada da versão publicada. O Worker é um esqueleto inicial e NÃO está pronto para produção. A associação email/UID, regras do Firebase, cálculo de vigência, eventos de cancelamento e idempotência precisam ser validados com payloads reais. O código falha fechado quando não encontra conta ou produto correspondente. Não publique checkout até finalizar testes de segurança e fluxo completo.

## Próxima etapa
Construir a tela de cadastro/login e o bloqueio Premium no app, sem alterar o cronômetro atual. Revisar o Worker e testar todos os eventos.
