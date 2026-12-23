# Prompt para desenvolver o painel do homelab

Cole isto no Codex dentro do repositório novo:

---

Você vai desenvolver o **Homelab Panel**, um painel web que eu vou hospedar em casa num notebook Positivo fraco (Atom x5-Z8350, 1,8 GiB de RAM, Debian 13, Docker). Ele gerencia os serviços do meu homelab e precisa ser bonito, rápido no celular e no computador, e leve o bastante para rodar nesse hardware.

## Stack obrigatória

- Front-end: React + TypeScript + Vite + Tailwind, build estático servido pelo próprio back-end.
- Back-end: ASP.NET Core minimal API (.NET 10), um único processo.
- Banco: SQLite, só para usuário, sessões, auditoria e configurações do painel.
- Tempo real: Server-Sent Events para métricas e logs. Nada de WebSocket.
- Um único Dockerfile multi-stage: build do front, build do back, imagem final enxuta rodando como usuário não-root, com healthcheck em `/health`.
- A imagem é construída no GitHub Actions e publicada no GHCR. O notebook nunca builda nada, só baixa a imagem pronta.

## Serviços que o painel gerencia

Containers Docker já existentes no homelab, por nome exato:
`uptime-kuma`, `adguardhome`, `nginx-proxy-manager`, `portainer`, `netdata`, `samba`.
Links internos: `uptime.home.arpa`, `adguard.home.arpa`, `portainer.home.arpa`, `netdata.home.arpa`.

## MVP, nesta ordem

1. **API de leitura**
   - `GET /api/system`: CPU, memória, disco do sistema, HD externo (`/mnt/homelab`), uptime, rede.
   - `GET /api/services`: estado, consumo de CPU/memória, tempo ligado e link de cada container conhecido.
   - `GET /api/services/{nome}/logs?tail=200`: logs recentes.
   - `GET /api/events`: SSE com métricas a cada 5 segundos.
2. **Login e auditoria**
   - Usuário único, senha com hash forte (PBKDF2 ou Argon2), cookie HttpOnly, rate limit no login.
   - Senha inicial vem de variável de ambiente no primeiro boot e é trocada no painel.
   - Tabela de auditoria: quem fez o quê e quando.
3. **Ações**
   - `POST /api/services/{nome}/start|stop|restart`, sempre com confirmação na interface e registro em auditoria.
4. **Tela inicial**
   - Visual escuro premium, preto com vermelho/carmesim pontual, simétrico, minimalista, adulto, nada infantil nem colorido demais.
   - Cabeçalho com estado geral, CPU, memória, disco do sistema, HD externo, uptime e rede.
   - Cards dos seis serviços com estado, consumo, tempo ligado, link e ações abrir/reiniciar/parar/logs.
   - Alertas recentes, estado do backup diário e histórico de ações.
   - Navegação: Visão geral, Serviços, Logs, Arquivos, Rede, Configurações. Visão geral completa primeiro; as outras podem começar simples.
   - Português do Brasil em toda a interface.

## Segurança, sem exceção

- O painel fala com o Docker por um proxy de socket com lista de permissões (variável `DOCKER_PROXY_URL`), nunca com o socket cru.
- Ações permitidas no Docker: listar, inspecionar, iniciar, parar, reiniciar e ler logs **somente** dos containers conhecidos. Qualquer outro nome retorna 404.
- Nada de executar comando arbitrário, criar container, montar pastas do sistema ou expor o socket ao front-end.
- Nenhum segredo no código ou no Git. Configuração só por variável de ambiente.
- Acesso externo é pela rede privada do Tailscale. Não adicione nada que exponha o painel direto na internet.

## Performance

- Limite de memória do container: 192 MiB. Projete para isso.
- Métricas a cada 5 segundos, sem guardar histórico pesado. Histórico é papel do Netdata.
- Sem renderização no servidor, sem bibliotecas pesadas de gráfico se um desenho simples resolver.

## Entregáveis do repositório

- Código do front e do back, com README explicando como rodar localmente.
- `Dockerfile` multi-stage e `.dockerignore`.
- `docker-compose.yml` de produção usando a imagem do GHCR, com limite de memória, healthcheck, volume para o SQLite e variáveis de ambiente documentadas em `.env.example`.
- Workflow do GitHub Actions: em push na `main`, rodar testes, buildar a imagem e publicar no GHCR com tags `latest` e o SHA do commit.
- Testes das regras importantes: lista de containers permitidos, login, auditoria e ações.
- Ao final de cada etapa, me diga o que foi feito, como testar e o que falta. Não avance para a etapa seguinte sem eu aprovar a anterior.

Comece pela estrutura do repositório e pela API de leitura com dados reais do Docker via proxy. Para desenvolver localmente sem o homelab, crie um modo `PANEL_MOCK=true` com dados de exemplo fiéis aos serviços reais.
