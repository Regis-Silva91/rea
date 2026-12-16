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


## Atualização de preparação para venda (9 dez 2026)

### Política escolhida
- Opção A: o Timer Pro inteiro exige conta autenticada, e-mail confirmado e assinatura Premium ativa (mensal ou anual).
- A página comercial bloqueia o painel até consultar `entitlements/<uid>`; o bloqueio falha fechado se Auth/Firebase não responder.
- A área da conta mostra o botão para abrir o Timer Pro somente quando o entitlement está ativo.
- A página comercial não deve oferecer uso offline: o service worker não armazena o HTML do app e mostra erro 503 sem conexão.

### Isolamento do produto gratuito
- Decisão comercial Opção A: o Timer Pro inteiro exige conta autenticada, e-mail confirmado e assinatura Premium ativa; não há acesso gratuito ao cronômetro.
- `timerProRooms` é o caminho usado pelo aplicativo comercial; `timerRooms` legado também exige entitlement Premium ativo para impedir que clientes antigos contornem o bloqueio.
- Leitura e gravação em ambos os caminhos exigem usuário autenticado, e-mail confirmado, entitlement ativo e vencimento futuro.

### Regras de assinatura
- Mensal e anual são identificados pelos IDs reais configurados no Worker.
- Vencimento mensal/anual agora usa mês/ano de calendário (com ajuste para o último dia de fevereiro), em vez de presumir sempre 30/365 dias.
- Testes automatizados cobrem os dois IDs, períodos de calendário, cancelamento, atraso, reembolso, chargeback, assinatura HMAC e eventos de produto desconhecido.

### Verificação automática
- O workflow `.github/workflows/timer-pro-check.yml` valida sintaxe do Worker, service worker, scripts do app e da conta, isolamento das regras gratuitas/Premium e testes do Worker.
- Execução do workflow após a separação de salas: sucesso (run 46).

### Ainda bloqueia a liberação comercial
- Os arquivos JSON de regras precisam ser publicados manualmente no Firebase Console; a branch GitHub não altera as regras ativas do banco.
- O Worker atualizado na branch precisa ser implantado no Cloudflare e sua versão de produção conferida. Não presumir que a versão antiga `d571b677` contém as alterações.
- Os links reais de checkout mensal e anual ainda não foram compartilhados nem configurados na página; os botões continuam desativados.
- O webhook recebeu um evento de teste fixo, que foi ignorado com segurança; isso não prova concessão real de entitlement.
- Ainda falta validar o fluxo com uma compra de teste/sandbox da Cakto, ou uma simulação integrada que não cobre o comprador, incluindo mensal, anual, renovação, cancelamento, atraso, recuperação, reembolso e chargeback.
- A interface está hospedada como página estática. O bloqueio normal e as regras do Firebase protegem a sincronização, mas o código-fonte do cliente não é uma fronteira de segurança inviolável; para uma proteção comercial mais forte, os arquivos do app devem ser servidos por uma origem autenticada em vez de depender apenas de um bloqueio no navegador.
- Não mesclar em `main` nem ativar checkout até resolver os itens acima e revisar a divergência entre as branches.


## Validação adicional do fluxo de aprovação (9 dez 2026)
- O Worker agora rejeita/ignora eventos de compra sem `status: "paid"` antes de consultar o Firebase.
- Um mesmo `orderId` não pode estender o período duas vezes por eventos pagos diferentes, mesmo que cheguem com nomes distintos.
- Foi adicionado um teste de integração simulado: gera uma chave RSA temporária de teste, simula a troca OAuth, localiza uma conta fictícia em `checkoutIntents`, simula a leitura e a gravação em `entitlements/<uid>`, verifica plano/vencimento/ID do pedido e confirma que uma reentrega não duplica o acesso.
- O teste usa apenas `fetch` e KV simulados; não chama Firebase real, Cakto real, não usa dados de clientes e não movimenta dinheiro. Ele comprova o fluxo do código com respostas controladas, não a configuração/credenciais do ambiente de produção.
- A interface do cronômetro ainda contém uma barreira JavaScript no navegador. As regras RTDB de `timerProRooms` são a proteção efetiva para sincronização e exigem Auth, e-mail verificado e entitlement ativo com vencimento futuro. Isso não impede que uma pessoa técnica altere o HTML/JavaScript localmente para usar o cronômetro sem sincronização. Não anunciar o gate do navegador como proteção inviolável.
- O Worker de produção precisa receber a versão atualizada do código e passar por uma verificação de deploy/health antes de considerar a integração atualizada. Os botões Cakto permanecem desativados até essa etapa e a validação operacional final.


## Auditoria de pré-lançamento (16 dez 2026)

### Revisão do código e da documentação
- Revisado o Worker atual, as regras Firebase de vendas, a sincronização, a página de conta, o service worker, a configuração Wrangler e os workflows.
- A lógica do Worker já contém atualização condicional Firebase com ETag/If-Match, recibos de eventos/pedidos, rejeição de conta ambígua e testes de concorrência/idempotência. O commit de testes `733e72a3eb835a97d577070d336edb647ba242e0` cobre esses comportamentos com mocks; não foi necessária alteração da lógica do Worker nesta revisão.
- Atualizado `worker/README.md` para remover instruções antigas/inconsistentes (por exemplo, período fixo de 30/365 dias) e documentar os controles atuais e as verificações ainda necessárias.
- A configuração Wrangler aponta para um namespace KV por ID. O ID precisa ser comparado com o namespace correto no painel Cloudflare antes de qualquer implantação; não presumir que o nome do binding prova que o namespace é o certo.

### Bloqueio arquitetural obrigatório
A interface continua sendo HTML/JavaScript estático servido pelo GitHub Pages. O bloqueio Premium executado no navegador pode ser alterado por um visitante técnico; o Firebase protege os dados de sincronização, mas não impede que o código local do cronômetro seja executado sem assinatura. O service worker não resolve isso, pois também é código controlado pelo navegador.

Para cumprir a política comercial Opção A de forma robusta, o app precisa deixar de ser servido como conteúdo público diretamente acessível e passar por uma camada de servidor/edge que valide a identidade Firebase e o entitlement antes de entregar os recursos do aplicativo. Também é necessário impedir o acesso direto à origem pública antiga. Isso exige mudança de hospedagem/roteamento e validação em staging; não pode ser resolvido apenas escondendo elementos da página.

### Estado operacional nesta auditoria

- Correção adicional no Worker: uma nova compra após reembolso/chargeback agora inicia imediatamente quando o entitlement anterior está inativo, em vez de herdar uma data de vencimento futura do ciclo revogado. Código no commit `4f5b844a8a467d78fa339d8447ea8642aea9cd20`; teste de regressão no commit `4f29571b6e278b4afcbcda7cba68c58eb45be378`. A execução automatizada dessa alteração ainda precisa ser confirmada no GitHub Actions.
- GitHub: acesso disponível; testes do Worker e checks isolados passaram no commit de testes citado acima.
- Cloudflare: não há conexão administrativa disponível nesta sessão para ler secrets/variables, confirmar KV e versão ativa, ou publicar uma implantação.
- Firebase: não há conexão administrativa disponível nesta sessão para inspecionar Authentication e regras efetivamente publicadas.
- Cakto: não há conexão administrativa disponível nesta sessão para inspecionar produtos, recorrência, webhook e entregas.
- Nenhuma alteração foi feita em `main`, GitHub Pages publicado, Firebase real, Worker de produção ou painel Cakto. Nenhuma compra foi realizada.
- **Decisão:** Timer Pro continua não liberado para venda. Manter os botões de checkout desativados até corrigir a arquitetura e concluir as validações operacionais/integradas.


## Gateway de acesso protegido — staging (16 dez 2026)

Foi criada a pasta `timer-pro-edge/` com um Worker Cloudflare separado do webhook Cakto. O Worker `timer-pro-gateway-staging` serve os arquivos do aplicativo por um binding de assets e exige autorização para todas as rotas do cronômetro e seus arquivos (HTML, scripts, service worker e manifesto).

### Fluxo de autorização

- `conta.html` é a única página HTML pública do gateway; carrega a configuração pública do Firebase de staging por `/public-config`.
- O login usa Firebase Authentication. Ao abrir o cronômetro, o navegador envia o Firebase ID token para `POST /session`.
- O Worker valida identidade e e-mail confirmado no Firebase Identity Toolkit e consulta `entitlements/<uid>` com o próprio ID token, respeitando as regras do Realtime Database.
- Somente com Premium ativo o Worker emite cookie de sessão AES-GCM criptografado, `HttpOnly`, `Secure`, `SameSite=Strict`, validade de 10 minutos.
- Cada arquivo protegido e a rota `/session/validate` consultam novamente o entitlement. A página renova a sessão periodicamente; logout remove o cookie.
- Todos os arquivos protegidos recebem `Cache-Control: no-store`. O service worker não guarda o aplicativo offline.
- O gateway não exige chave privada de service account. O único secret próprio é `SESSION_SECRET`; as demais variáveis são a configuração pública do Firebase de testes.

### Testes automatizados

- Adicionados oito testes do gateway: bloqueio sem sessão, rejeição de origem externa, criação de sessão após validação Firebase/Premium, cookie HttpOnly/Secure criptografado, bloqueio de arquivos após revogação, rejeição de sessão expirada/adulterada e revalidação periódica.
- O workflow `.github/workflows/timer-pro-check.yml` agora também verifica a sintaxe dos arquivos do site protegido e executa os testes do gateway.
- GitHub Actions #84, commit `6749429a073ec5eaeb3cb25470f3677b4df3c08e`: **Success**. Os 34 testes do Worker de webhook e os 8 testes do gateway passaram; as verificações de sintaxe e regras passaram, e o Wrangler concluiu o build `--dry-run` sem publicar.

### O que ainda não foi feito

- O gateway ainda não foi implantado no Cloudflare. Não há acesso administrativo Cloudflare nesta sessão.
- As variáveis públicas do Firebase de staging e o secret `SESSION_SECRET` precisam ser configurados no novo Worker. A conta Firebase de teste precisa existir, ter e-mail confirmado e entitlement de teste ativo para validar o fluxo completo.
- As regras `firebase-sales-rules.json` precisam estar efetivamente publicadas no Firebase de staging; CI valida o arquivo no GitHub, não o console remoto.
- O gateway ainda não foi testado em navegador contra Firebase real. Os sete testes usam Firebase simulado.
- O GitHub Pages atual continua publicado e não foi alterado. Só depois de staging validado deve ocorrer o corte: retirar o cronômetro da origem pública antiga e encaminhar o domínio oficial para o gateway protegido. Não desativar Pages nem alterar `main` durante esta fase.
- Como o repositório e o código-fonte são públicos, o gateway protege a hospedagem oficial e os recursos servidos por ela, mas não torna impossível copiar/reimplementar localmente o cronômetro a partir do código público.

**Estado:** arquitetura de staging implementada no código e aprovada nos testes automatizados; implantação e validação Firebase real pendentes. Não liberar vendas nem mesclar em `main` ainda.
