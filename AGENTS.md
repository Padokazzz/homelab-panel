Painel próprio de controle do homelab de Leonardo: monitorar e gerenciar os serviços de casa (Uptime Kuma, AdGuard Home, Nginx Proxy Manager, Portainer, Samba, Netdata) rodando em Docker num notebook Positivo Smash (Atom x5-Z8350, 1.8 GiB RAM, Debian 13), acessível de qualquer lugar via Tailscale.
Stack
Front-end: React + TypeScript
Back-end: ASP.NET Core (C#)
Banco: SQLite
Deploy: um único container Docker, imagem publicada no GHCR pelo GitHub Actions a cada push na main; o homelab baixa a imagem nova sozinho (timer) e reinicia o painel. O notebook nunca builda nada.
Comandos
Testes back-end: dotnet test
Build back-end: dotnet build
Front-end: npm run build e npm test (ajustar se o projeto usar outro gerenciador)
Rodar local: docker compose up --build
Regras de segurança (não negociáveis)
Ações no Docker somente por lista fechada e explícita no código (ex.: reiniciar serviço X). Nunca executar comando arbitrário vindo da interface ou de entrada do usuário.
Acesso ao Docker pelo socket somente através do proxy configurado; nunca expor a API do Docker na rede.
Nenhum segredo no código, no prompt ou no repositório: variáveis de ambiente, .env no .gitignore.
Painel acessível só via Tailscale; não abrir porta no roteador.
Hardware fraco: nada de processo pesado, polling agressivo ou dependência grande sem necessidade. Preferir solução leve.
Como trabalhar neste projeto
Antes de codar tarefa grande, apresente um plano curto e aguarde aprovação.
Um escopo por vez; não refatore o que não foi pedido.
Ao terminar: rode build e testes e mostre o resultado. Sem teste verde, não está pronto.
Commits pequenos e descritivos, em português.
Branch por tarefa (feat/..., fix/...); nunca commitar direto na main sem revisão do diff.
Se algo falhar duas vezes do mesmo jeito, pare e explique a causa provável antes de tentar de novo.