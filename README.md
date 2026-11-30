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
**Ainda não implementada.** A sincronização atual é apenas entre abas do mesmo navegador e armazenamento local. Para controle ao vivo entre computadores/celulares, precisamos de um serviço remoto (backend/realtime) e configuração de credenciais. Não incluir credenciais secretas no código público.

## Próximas etapas
1. Confirmar hospedagem HTTPS gratuita e publicação v2.
2. Testar controle e monitor em dispositivos distintos.
3. Escolher e configurar backend gratuito com segurança/limites (sem afetar outros projetos Supabase).
4. Implementar sala/pairing, sincronização ao vivo e reconexão.
5. Testes de funcionamento, acessibilidade e PWA offline.
