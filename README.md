# Homelab Panel

Painel leve de monitoramento e gerenciamento do homelab (Positivo Smash — Atom x5-Z8350, 1,8 GiB RAM, Debian 13, Docker).

## Estado atual — MVP completo (Etapas 1 a 4)

- **Back-end**: ASP.NET Core minimal API (.NET 10) + SQLite (`Microsoft.Data.Sqlite`) + SSE a cada 5s + lista fechada de 5 containers e 3 ações (`start`, `stop`, `restart`) + auditoria.
- **Front-end**: React + TypeScript + Vite + Tailwind (`web/`), tema escuro preto/carmesim, servido estaticamente pelo próprio back-end em `wwwroot/`.

Endpoints principais:

| Método | Rota | Autenticação | Descrição |
| --- | --- | --- | --- |
| `GET` | `/health` | Pública | Healthcheck da aplicação (`200 OK`) |
| `POST` | `/api/auth/login` | Pública (rate limit) | Autentica usuário único (`admin`) e emite cookie `HttpOnly` |
| `POST` | `/api/auth/logout` | Pública | Encerra a sessão atual e remove o cookie |
| `GET` | `/api/auth/me` | Sessão | Dados da sessão ativa e flag `mustChangePassword` |
| `POST` | `/api/auth/change-password` | Sessão | Troca a senha e revoga demais sessões |
| `GET` | `/api/audit?limit=50` | Sessão | Histórico de auditoria (`limit` entre `1` e `200`) |
| `GET` | `/api/system` | Sessão | CPU, memória, disco do sistema, HD externo (`/mnt/homelab`), uptime e rede |
| `GET` | `/api/services` | Sessão | Estado, CPU/memória, tempo ligado e link dos 5 containers permitidos |
| `GET` | `/api/services/{nome}/logs?tail=200` | Sessão | Logs recentes (`tail` padrão `200`, intervalo permitido `1..1000`) |
| `POST` | `/api/services/{nome}/start\|stop\|restart` | Sessão | Executa ação permitida com registro em auditoria |
| `GET` | `/api/events` | Sessão | Stream SSE (`event: metrics`) atualizado a cada 5 segundos |

Containers permitidos (lista fechada e exata):
`uptime-kuma`, `adguardhome`, `nginx-proxy-manager`, `portainer`, `samba`.
O próprio painel aparece na interface como serviço do sistema, mas não faz parte da API de containers nem aceita ações Docker.
Qualquer outro nome retorna `404`.

## Rodar localmente (modo mock com front-end)

### Opção 1 — Tudo em um processo (igual produção)

```bash
cd web && npm ci && npm run build && cd ..
rm -rf src/HomelabPanel.Api/wwwroot && cp -R web/dist src/HomelabPanel.Api/wwwroot
PANEL_MOCK=true PANEL_DB_PATH=./data/panel.db PANEL_ADMIN_PASSWORD="sua-senha-de-dev" dotnet run --project src/HomelabPanel.Api
```

Abra `http://localhost:5080`, usuário `admin`, senha definida em `PANEL_ADMIN_PASSWORD`.

### Opção 2 — Desenvolvimento com hot reload

Terminal 1 (API):

```bash
PANEL_MOCK=true PANEL_DB_PATH=./data/panel.db PANEL_ADMIN_PASSWORD="sua-senha-de-dev" dotnet run --project src/HomelabPanel.Api
```

Terminal 2 (Vite com proxy `/api` e `/health`):

```bash
cd web && npm run dev
```

Abra `http://localhost:5173`.

## Build e testes

```bash
dotnet build
dotnet test
cd web && npm run build && npm test
```

## Container Docker e healthcheck

A imagem final usa `mcr.microsoft.com/dotnet/aspnet:10.0-alpine`, que já inclui o utilitário `wget` (usado pelo `HEALTHCHECK` e por `deploy/docker-compose.yml`) e executa como o usuário não-root `app` (UID `1654`, GID `1654`).

## Permissão do volume `/data` no homelab

Como o container roda como usuário não-root (`app`, UID `1654` / GID `1654`), garanta que a pasta montada em `/data` pertença a esse usuário antes de subir o painel (ou ao usar o banco SQLite a partir da Etapa 2):

```bash
sudo mkdir -p /mnt/homelab/appdata/homelab-panel
sudo chown -R 1654:1654 /mnt/homelab/appdata/homelab-panel
```

Assim a API consegue criar e atualizar `/data/panel.db` (incluindo arquivos `-wal` e `-shm`) sem precisar rodar como `root`.
