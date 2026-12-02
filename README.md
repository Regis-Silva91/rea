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
A integração beta com Firebase Realtime Database está implementada em `firebase-sync.js`. Ela permite compartilhar o estado do cronômetro e avisos entre dispositivos por uma sala identificada por um código aleatório de 256 bits. A ativação depende de criar um projeto Firebase, criar o Realtime Database e salvar a configuração Web em cada dispositivo. A sincronização ainda precisa ser validada com uma sala real após a configuração. Não inclua informações privadas nos avisos.

## Próximas etapas
1. Confirmar hospedagem HTTPS gratuita e publicação v2.
2. Testar controle e monitor em dispositivos distintos.
3. Escolher e configurar backend gratuito com segurança/limites (sem afetar outros projetos Supabase).
4. Implementar sala/pairing, sincronização ao vivo e reconexão.
5. Testes de funcionamento, acessibilidade e PWA offline.


## Sincronização remota (beta) — Firebase Realtime Database

O código de integração está no repositório. A conexão só fica ativa após criar um projeto Firebase gratuito e colar sua configuração Web no campo da app (cada dispositivo precisa da configuração). Não é necessário cartão para o plano Spark. A v2 usa salas com código secreto aleatório de 256 bits; não use avisos contendo informações privadas.

### Configuração inicial (uma vez)
1. Abra https://console.firebase.google.com/ e crie um projeto exclusivo **Timer Palestrante** no plano gratuito Spark.
2. Adicione um aplicativo Web (ícone </>) e copie o objeto de configuração fornecido.
3. No menu Build → Realtime Database, crie o banco de dados. Copie o URL `databaseURL` que aparece no console.
4. Em Realtime Database → Rules, substitua pelas regras abaixo e publique. Elas permitem acesso apenas a salas cujo identificador tem 64 caracteres hexadecimais; o identificador é uma chave secreta compartilhada, portanto não compartilhe links publicamente. Não inclua informações sensíveis nas salas.

```json
{
  "rules": {
    "timerRooms": {
      "$room": {
        ".read": "$room.matches(/^[a-f0-9]{64}$/)",
        ".write": "$room.matches(/^[a-f0-9]{64}$/)",
        ".validate": "newData.hasChildren(['state', 'updatedAt'])"
      }
    }
  }
}
```

5. Na página hospedada, cole o objeto de configuração Web no campo **Configuração Firebase (JSON)** e clique **Salvar configuração**. Depois, clique **Criar sala e link**. No segundo aparelho, cole/salve a mesma configuração e clique **Entrar / reconectar** com o link/código.
6. Alterações no timer e avisos serão compartilhadas ao vivo. A sala pode ser reutilizada enquanto o link secreto não for exposto.

**Limites/segurança:** plano Spark inclui cota gratuita de Realtime Database (1 GB armazenado e 10 GB/mês downloads conforme documentação Firebase). Se ultrapassar, o serviço pode ser interrompido até o próximo ciclo. Não vincule faturamento/Blaze. Sala usa link secreto como autorização, sem login individual; beta não adequado para informações privadas.

## Publicação GitHub Pages

O proprietário confirmou que **Source = GitHub Actions** já está selecionado nas configurações do repositório. Não é necessário procurar botão Salvar nessa tela. O workflow `.github/workflows/pages.yml` publica automaticamente após um novo push na branch `main`. Endereço esperado: https://regis-silva91.github.io/rea/.
