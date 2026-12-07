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
6. Revisar e publicar firebase-sales-rules.json no Firebase Realtime Database. O arquivo mantém timerRooms, permite ao usuário autenticado e com e-mail confirmado gravar somente sua própria intenção de checkout, permite ler somente seu próprio entitlement e proíbe gravação de entitlement pelo navegador. A publicação no Console Firebase ainda é uma ação manual e não foi feita.
7. Assinar eventos e validar payloads reais, renovação, cancelamento, atraso, recuperação, reembolso e chargeback.

## Estado e limitações
A branch é isolada da versão publicada. Não houve deploy nem alteração do cronômetro principal. O Worker continua em protótipo e NÃO está pronto para produção: ainda faltam integração com Firebase/Cakto, validação de payloads reais, revisão da associação compra/usuário, concorrência/idempotência e confirmação do cálculo de período com os produtos reais. O código não deve liberar Premium com produto desconhecido. Não publique checkout até a bateria de testes de integração passar.

## Testes automatizados
O workflow `.github/workflows/timer-pro-check.yml` valida a sintaxe do Worker e do JavaScript da página de conta. Isso não substitui testes de integração com Firebase/Cakto.

## Preservação
`index.html`, `firebase-sync.js` e o deploy Pages da branch `main` permanecem intocados.


## Regras de ciclo de assinatura implementadas na branch
- `subscription_canceled`: marca cancelamento ao fim do período e mantém o acesso até `expiresAt`; não apaga dias já pagos.
- `subscription_resumed`: remove o cancelamento programado, sem acrescentar dias que não foram pagos.
- `subscription_late` e `subscription_renewal_refused`: mantêm o acesso somente até o vencimento já registrado.
- `refund` e `chargeback`: revogam o Premium imediatamente.
- `refund_requested`: não revoga sozinho; aguarda confirmação de reembolso.
- `purchase_approved`, `subscription_renewed` e `subscription_late_recovered`: estendem o período somente quando o status recebido é `paid` e o ID do produto corresponde a um plano cadastrado.

## Testes automatizados
O arquivo `worker/src/index.test.js` contém 12 testes de regras de entitlement e assinatura HMAC. A execução do GitHub Actions no commit atual concluiu com sucesso. Esses testes são unitários: não simulam uma compra real, nem substituem a validação de webhooks com a Cakto e gravação no Firebase.

## Correções de segurança e integração (4 dez 2026)
- Corrigida a consulta de `checkoutIntents`: a chamada agora envia o token OAuth da service account ao Realtime Database. Sem isso, as regras autenticadas do Firebase rejeitariam a leitura.
- Removido o fallback que reaproveitava o plano antigo quando um evento pago chegava com ID de produto desconhecido. Eventos de pagamento agora falham fechados e não podem estender um Premium com base em uma compra não identificada.
- A resposta pública de erro do webhook não expõe detalhes internos de Firebase/autorização; o detalhe fica apenas no log do Worker.
- Essas correções ainda dependem de CI e de teste integrado com um projeto Firebase/conta Cakto de teste. Não equivalem a uma compra real validada.

- Nova revisão encontrou também um risco de ordem de eventos: notificações não pagas de cancelamento/atraso/pausa poderiam reativar um registro que já havia sido revogado. Agora esses eventos preservam o estado revogado; a função `isActive` também exige `active === true`, além de vencimento futuro.
- Foram adicionados testes para esses casos. A execução GitHub Actions #9 passou (checagem de sintaxe, página de conta e testes de webhook/entitlement).
- A documentação oficial atual da Cakto confirma o formato do pedido, `product.id`, `customer.email`, HMAC e os eventos de assinatura. Ela também confirma que os payloads de teste são exemplos fixos e não representam uma compra real. Ainda precisamos comparar uma entrega de teste da sua conta e confirmar a forma de datas/ciclo da assinatura antes de fechar o prazo de acesso.


## Regras Firebase de vendas (7 dez 2026)
- Atualizado firebase-sales-rules.json com caminhos checkoutIntents e entitlements, mantendo as regras de salas do cronômetro.
- O cliente autenticado só pode criar/atualizar a própria intenção de checkout com e-mail confirmado; não pode ler intenções de terceiros nem escrever Premium.
- Cada cliente pode ler somente o próprio entitlement. A escrita do entitlement fica reservada ao Worker com credencial de serviço.
- Adicionado índice por e-mail para a consulta do Worker e validação JSON/estrutura no CI.
- Atenção: o arquivo atualizado ainda precisa ser publicado no Firebase Console. Não substituir as regras atuais antes de confirmar que o projeto e o banco selecionados são os corretos.
