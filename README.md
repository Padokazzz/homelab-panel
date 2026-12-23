<div align="center">

<img src="web/public/logo-512.png" alt="Logo do Homelab Panel: Banguela, gato preto de olhos verdes e asinhas de dragão, guardando a casa" width="160" />

# Homelab Panel

**Um painel próprio, leve e bonito para cuidar de um servidor improvável.**

Monitoramento e gerenciamento em tempo real de um homelab rodando num notebook Positivo Smash
(Atom x5-Z8350, 1,8 GiB de RAM, Debian 13 e Docker), acessível de qualquer lugar via Tailscale,
sem nenhuma porta aberta no roteador.

[![CI/CD](https://github.com/Padokazzz/homelab-panel/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/Padokazzz/homelab-panel/actions/workflows/ci-cd.yml)
![.NET 10](https://img.shields.io/badge/.NET-10-512BD4?style=flat-square&logo=dotnet&logoColor=white)
![React](https://img.shields.io/badge/React-TypeScript-61DAFB?style=flat-square&logo=react&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-GHCR-2496ED?style=flat-square&logo=docker&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white)

</div>

---

## Por que ele existe

Troquei uma RX 580 defeituosa por um notebook Positivo fraco e transformei ele no servidor da casa:
AdGuard Home, Uptime Kuma, Nginx Proxy Manager, Portainer e Samba rodando em Docker a partir de um HD
externo de 1 TB que já deu sinais de falha.

Dashboards prontos eram pesados demais ou genéricos demais. Então construí o meu: um container só,
limite de 192 MiB de memória, build fora do notebook e atualização automática a cada merge na `main`.
A identidade é do Banguela, meu gato preto, que guarda a casa na logo.

## Telas

![Visão geral do painel com métricas em tempo real](docs/images/painel-visao-geral.png)

![Serviços gerenciados com consumo de CPU e RAM](docs/images/painel-servicos.png)

## O que ele faz

- **Tempo real de verdade**: CPU, RAM, rede, discos e uptime atualizando via Server-Sent Events, com gráficos vivos e inspeção ao tocar.
- **Serviços sob controle**: estado, consumo e logs de cada container, com iniciar, parar e reiniciar mediante confirmação.
- **Mobile-first**: navegação inferior, cards expansíveis ao toque e folha de confirmação, pensado para cuidar do servidor pelo celular.
- **Seguro por desenho**: lista fechada de containers e ações, login com sessão em cookie HttpOnly, rate limit, auditoria de tudo que é executado e acesso remoto só pela rede privada do Tailscale.
- **Leve por obrigação**: um único container, front estático servido pela própria API, SQLite local e nenhum polling desnecessário.

## Arquitetura

```mermaid
flowchart LR
    subgraph Casa["Homelab (Positivo Smash)"]
        Painel["Homelab Panel<br/>ASP.NET Core + React<br/>1 container, 192 MiB"]
        Proxy["Docker Socket Proxy<br/>ações fechadas"]
        Servicos["Uptime Kuma · AdGuard<br/>Proxy Manager · Portainer · Samba"]
        Painel --> Proxy --> Servicos
    end
    Celular["Celular / Mac"] -->|Tailscale| Painel
    GitHub["GitHub Actions"] -->|testes + imagem| GHCR["GHCR"]
    GHCR -->|timer a cada 5 min| Painel
```

O painel nunca fala direto com o socket do Docker. Ele passa por um proxy com lista fechada de
operações e só enxerga os containers permitidos: `uptime-kuma`, `adguardhome`,
`nginx-proxy-manager`, `portainer` e `samba`. Qualquer outro nome retorna `404`.

## CI/CD: merge vira deploy

1. Push ou merge na `main` dispara o GitHub Actions.
2. Testes do back-end e do front-end rodam; se passarem, a imagem é buildada e publicada no GHCR com as tags `latest` e o SHA do commit.
3. Um timer systemd no homelab verifica a cada 5 minutos, baixa a imagem nova e reinicia o painel sozinho.
4. Rollback é trocar a tag pela do SHA anterior.

O notebook nunca builda nada. Ele só baixa imagem pronta.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Back-end | ASP.NET Core minimal API (.NET 10), SQLite, SSE |
| Front-end | React, TypeScript, Vite, Tailwind CSS |
| Infra | Docker, Docker Socket Proxy, GitHub Actions, GHCR, Tailscale |
| Hardware | Positivo Smash, Atom x5-Z8350, 1,8 GiB RAM, Debian 13, HD externo de 1 TB |

## Rodar localmente

Modo mock, sem precisar de Docker nem do homelab:

```bash
cd web && npm ci && npm run build && cd ..
rm -rf src/HomelabPanel.Api/wwwroot && cp -R web/dist src/HomelabPanel.Api/wwwroot
PANEL_MOCK=true PANEL_DB_PATH=./data/panel.db PANEL_ADMIN_PASSWORD=troque-esta-senha dotnet run --project src/HomelabPanel.Api
```

Abra `http://localhost:5080`, usuário `admin`, senha definida em `PANEL_ADMIN_PASSWORD`.

Desenvolvimento com hot reload: API num terminal e `cd web && npm run dev` em outro, abrindo `http://localhost:5173`.

## Testes

```bash
dotnet test
cd web && npm test && npm run build
```

## API

| Método | Rota | Autenticação | Descrição |
| --- | --- | --- | --- |
| `GET` | `/health` | Pública | Healthcheck da aplicação |
| `POST` | `/api/auth/login` | Pública (rate limit) | Login do usuário único `admin`, cookie HttpOnly |
| `POST` | `/api/auth/logout` | Pública | Encerra a sessão |
| `GET` | `/api/auth/me` | Sessão | Sessão ativa e flag de troca de senha |
| `POST` | `/api/auth/change-password` | Sessão | Troca a senha e revoga as demais sessões |
| `GET` | `/api/audit?limit=50` | Sessão | Histórico de auditoria |
| `GET` | `/api/system` | Sessão | CPU, memória, discos, HD externo, uptime e rede |
| `GET` | `/api/services` | Sessão | Estado e consumo dos containers permitidos |
| `GET` | `/api/services/{nome}/logs?tail=200` | Sessão | Logs recentes do serviço |
| `POST` | `/api/services/{nome}/start\|stop\|restart` | Sessão | Ação permitida, com auditoria |
| `GET` | `/api/events` | Sessão | Stream SSE de métricas a cada 5 segundos |

## Deploy no homelab

A imagem final usa `mcr.microsoft.com/dotnet/aspnet:10.0-alpine`, roda como usuário não-root
(`app`, UID/GID 1654) e traz `wget` para o healthcheck. Antes de subir, a pasta do banco precisa
pertencer a esse usuário:

```bash
sudo mkdir -p /mnt/homelab/appdata/homelab-panel
sudo chown -R 1654:1654 /mnt/homelab/appdata/homelab-panel
```

Os arquivos de produção ficam em `deploy/`: compose com o proxy do Docker e o script de
atualização automática usado pelo timer.

## O que aprendi construindo isso

- Hardware fraco é um ótimo professor: cada megabyte e cada milissegundo precisaram de justificativa.
- Segurança não é feature, é desenho: lista fechada, proxy restrito e rede privada desde o primeiro dia.
- CI/CD completo não é luxo de empresa grande. Merge na main virar deploy em casa muda a relação com o projeto.

---

<div align="center">

Feito por [Leonardo Padilha Kawashaki](https://github.com/Padokazzz), guardado pelo Banguela.

</div>
