# Ciclo Postural

Webapp estático **zero-build** (HTML/CSS/JS puro + PWA) em estilo Pomodoro para alternância de postura durante o expediente de home office (08:00–17:00), projetado para uso em tela cheia no **Galaxy Tab S6 Lite** (paisagem e retrato) e no desktop.

**Acesse online:** https://cassfer.github.io/ciclo-postural/

## Sequência do Ciclo
1. **Sentado (`40:00`)** — Cabeça alinhada, pés apoiados, mouse próximo.
2. **Alongamento e água (`05:00`)** — Levantar, alongar, beber água, caminhar.
3. **Trabalhando em pé (`15:00`)** — Mesa regulável elevada, monitor na altura dos olhos.

## Recursos
- **Bloqueio obrigatório entre fases:** alarme contínuo em loop (Web Audio API, sem arquivos externos) e modal bloqueante que exige confirmação explícita (`OK — Iniciar alongamento`, `OK — Iniciar em pé`, `Reiniciar ciclo` ou `Finalizar expediente`).
- **Timer resiliente por timestamp alvo:** recalcula o tempo restante ao retornar para a aba e mantém estado, fase, preferências e ciclos concluídos no dia em `localStorage` (com reset automático por data local).
- **Preset de Debug (`0:06` por fase):** acessível em **Configurar** para testar todo o fluxo sem alterar as durações padrão `40m / 5m / 15m`.
- **Wake Lock API:** toggle **Manter tela acesa na mesa** com reaquisição automática ao retornar para a aba.
- **PWA offline:** `manifest.json` e `service-worker.js` com caminhos relativos prontos para o GitHub Pages.
