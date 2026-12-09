# Timer Pro — ambiente isolado de testes

Este ambiente existe para validar concessão, renovação e revogação Premium sem tocar na produção.

## Proteções incluídas nesta branch

- Worker com nome separado: `timer-pro-staging`.
- Banco permitido no modo staging: `timer-pro-testes-default-rtdb`.
- Bloqueio explícito se a URL do Firebase de produção aparecer.
- Bloqueio HTTP 503 se o Worker estiver marcado como staging e receber qualquer URL de banco diferente do projeto de testes.
- IDs de produto fictícios exclusivos de staging; nunca reutilizar os IDs dos produtos reais.
- KV separado, sem compartilhar o namespace `EVENTS` da produção.
- O webhook de produção da Cakto não deve ser alterado.

## Configuração pendente no Cloudflare

1. Criar um Worker novo chamado `timer-pro-staging`, sem editar o Worker `timer-pro`.
2. Criar um KV namespace novo chamado `TIMER_PRO_STAGING_EVENTS`.
3. Usar este arquivo como base de configuração Wrangler e substituir o ID de KV pelo ID do namespace recém-criado.
4. Configurar os três secrets exclusivamente no Worker de staging:
   - `CAKTO_WEBHOOK_SECRET`: segredo aleatório novo, exclusivo de staging.
   - `FIREBASE_SERVICE_ACCOUNT_EMAIL`: email da conta de serviço criada no projeto Firebase `timer-pro-testes`.
   - `FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY`: chave privada dessa mesma conta de serviço.
5. Confirmar que `FIREBASE_DATABASE_URL` é exatamente `https://timer-pro-testes-default-rtdb.firebaseio.com`.
6. Manter o Worker de produção e o webhook Cakto de produção intocados.

## Configuração pendente no Firebase

No projeto `timer-pro-testes`, criar uma conta de serviço dedicada com acesso apenas ao projeto de teste e gerar uma chave JSON. Não compartilhar a chave privada em chats, issues ou commits. As regras públicas do Realtime Database devem permanecer bloqueadas; o acesso administrativo é feito pela conta de serviço do próprio projeto de testes.

Criar também um usuário de teste no Authentication e um registro de checkout em `checkoutIntents` com o mesmo email de teste. Não reutilizar email/UID de clientes reais.

## Validação

Depois de configurar os secrets e o KV no Worker de staging, executar `npm test` em `worker/` e fazer chamadas assinadas apenas para o endpoint de staging com os IDs fictícios acima. Conferir no banco `timer-pro-testes` a concessão, renovação, idempotência e revogação. Nunca enviar eventos de teste para o endpoint de produção.

## Estado

A branch contém as barreiras de isolamento e os testes de proteção. A implantação real permanece pendente até a criação do KV e da conta de serviço do projeto de testes; essas credenciais não estão disponíveis via repositório e não devem ser publicadas.
