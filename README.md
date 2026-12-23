# Homelab Panel

Painel leve de monitoramento e gerenciamento do homelab (Positivo Smash — Atom x5-Z8350, 1,8 GiB RAM, Debian 13, Docker).

## Estado atual — Etapa 1 (API de leitura)

Endpoints disponíveis:

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/health` | Healthcheck da aplicação (`200 OK`) |
| `GET` | `/api/system` | CPU, memória, disco do sistema, HD externo (`/mnt/homelab`), uptime e rede |
| `GET` | `/api/services` | Estado, CPU/memória, tempo ligado e link dos 6 containers permitidos |
| `GET` | `/api/services/{nome}/logs?tail=200` | Logs recentes (`tail` padrão `200`, intervalo permitido `1..1000`) |
| `GET` | `/api/events` | Stream SSE (`event: metrics`) atualizado a cada 5 segundos |

Containers permitidos (lista fechada e exata):
`uptime-kuma`, `adguardhome`, `nginx-proxy-manager`, `portainer`, `netdata`, `samba`.
Qualquer outro nome retorna `404`.

## Rodar localmente (modo mock)

```bash
PANEL_MOCK=true dotnet run --project src/HomelabPanel.Api
```

Por padrão a API sobe em `http://localhost:5080`. Exemplos:

```bash
curl -s http://localhost:5080/health
curl -s http://localhost:5080/api/system
curl -s http://localhost:5080/api/services
curl -s "http://localhost:5080/api/services/uptime-kuma/logs?tail=20"
curl -N http://localhost:5080/api/events
```

## Build e testes

```bash
dotnet build
dotnet test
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
