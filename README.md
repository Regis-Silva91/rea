# Timer do Palestrante

## Projeto
Aplicativo de cronômetro para palestrantes com tela de monitor e avisos.

## Estado do desenvolvimento — 30/11/2026
- Versão 2.0 preparada localmente: timer regressivo, pausar/retomar, reiniciar, ajustes de ±1 minuto, presets e duração personalizada.
- Cores de contagem e alerta configuráveis.
- Avisos rápidos e personalizados.
- Modo monitor separado, abrir em outra aba e tela cheia.
- Sessões salvas localmente; sincronização entre abas do mesmo navegador.
- Preparação PWA (manifest e service worker) para cache/offline em hospedagem HTTPS.
- Teste de sintaxe JavaScript concluído.

## Limitações atuais
- A versão 2.0 completa foi preparada como pacote local, mas **o arquivo principal index.html ainda não foi substituído neste commit**.
- Sincronização remota entre aparelhos e login seguro requerem backend.
- Deploy Render pode estar bloqueado por quota de build; não confirmado online.

## Arquivos
- `index.html`: versão atualmente publicada no repositório.
- `manifest.json`: metadados PWA.
- `service-worker.js`: cache offline básico.

## Próximas etapas
1. Substituir index.html pela v2 completa.
2. Testar os modos painel/monitor em navegadores diferentes.
3. Hospedar em HTTPS e verificar instalação/offline.
4. Implementar sincronização online e controle remoto, se possível com opção gratuita.
