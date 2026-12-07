# Timer do Palestrante

Cronômetro para apresentações, com painel de controle, tela monitor e avisos.

## Versão 2 — registrada no GitHub (30/11/2026)
- Contagem regressiva, iniciar/pausar, reiniciar e ajustes de ±1 minuto.
- Presets de 5, 10, 15, 20, 30, 45 e 60 minutos, duração personalizada.
- Cor normal/alerta e limite de alerta configurável.
- Avisos rápidos e personalizados.
- Monitor em outra aba ou modo monitor na mesma página, tela cheia.
- Sessões salvas no navegador (localStorage).
- Sincronização entre abas do mesmo navegador (BroadcastChannel/storage).
- Manifest e service worker para PWA/cache offline em hospedagem HTTPS.

## Status de hospedagem
- O repositório contém a v2.0 (commit `ef9d242`).
- Render está configurado com deploy automático, porém os deploys recentes falharam com evento `pipeline_minutes_exhausted` (quota de minutos de build). A v2 ainda não foi confirmada no site online.
- Há workflow GitHub Pages em `.github/workflows/pages.yml`; publicação depende da configuração/ativação do Pages no repositório e confirmação de uma execução.

## Sincronização entre dispositivos
A integração beta com Firebase Realtime Database está implementada em `firebase-sync.js`. Ela permite compartilhar o estado do cronômetro e avisos entre dispositivos por uma sala identificada por um código aleatório de 256 bits. A sincronização depende de criar um projeto Firebase, criar o Realtime Database e salvar a configuração Web em cada dispositivo. Não inclua informações privadas nos avisos.

## Próximas etapas
1. Confirmar hospedagem HTTPS gratuita e publicação v2.
2. Testar controle e monitor em dispositivos distintos.
3. Escolher e configurar backend gratuito com segurança/limites (sem afetar outros projetos Supabase).
4. Implementar sala/pairing, sincronização ao vivo e reconexão.
5. Testes de funcionamento, acessibilidade e PWA offline.

## Sincronização remota (Firebase Realtime Database)
O código de integração está no repositório. A conexão fica ativa após configurar o Firebase em cada dispositivo. Não é necessário cartão para o plano Spark.

### Configuração inicial (uma vez)
1. Abra https://console.firebase.google.com/ e acesse o projeto **Timer do Palestrante** no plano gratuito Spark.
2. Em Build → Realtime Database, confirme que o banco está criado.
3. Em Realtime Database → Rules, substitua as regras pelas regras completas do arquivo `database.rules.json` neste repositório e clique em **Publicar**. As regras permitem somente IDs de sala com 64 caracteres hexadecimais e validam a estrutura e os tipos dos dados enviados.
4. Na página hospedada, cole a configuração do app Web Firebase no campo **Configuração Firebase (JSON)** e clique **Salvar configuração**. Depois, clique **Criar sala e link**. No segundo aparelho, use a mesma configuração e clique **Entrar / reconectar** com o link/código.

### Segurança e limites
- O link da sala funciona como uma chave secreta de acesso (256 bits). Quem receber o link poderá ler e alterar o cronômetro daquela sala. Não publique o link e não use avisos com dados privados.
- Não há login individual, senha por usuário ou controle de participantes. Portanto, a sala não deve ser considerada adequada para informações confidenciais.
- As regras do arquivo `database.rules.json` limitam o formato e o tamanho dos dados aceitos, mas não substituem autenticação. As regras precisam ser publicadas no console Firebase; atualizar o arquivo no GitHub, sozinho, não altera as regras do banco já em funcionamento.
- O plano Spark tem cotas gratuitas; não vincule faturamento nem mude para Blaze sem decisão explícita.

## Publicação GitHub Pages
O proprietário confirmou que **Source = GitHub Actions** está selecionado nas configurações do repositório. O workflow `.github/workflows/pages.yml` publica automaticamente após um push na branch `main`. Endereço: https://regis-silva91.github.io/rea/.


Página de cadastro de teste do Timer Pro: `conta.html` (pagamentos ainda desativados).
