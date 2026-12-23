# Painel do homelab: repositório, CI/CD e deploy automático

Fluxo escolhido: push na `main` → GitHub Actions testa, builda e publica a imagem no GHCR → um timer no homelab percebe a imagem nova em até 5 minutos, baixa e reinicia o painel sozinho. Nenhuma porta aberta no roteador, nenhum segredo do homelab no GitHub, e o notebook nunca builda nada.

## 1. Criar o repositório

Nome sugerido: `homelab-panel`, público (vira portfólio; segredo nenhum mora nele).

```bash
gh repo create homelab-panel --public --clone
cd homelab-panel
```

Sem o `gh`, crie pelo site do GitHub e clone. Depois copie para dentro do repo:

- `.github/workflows/ci-cd.yml` (desta pasta)
- `deploy/docker-compose.yml` e `deploy/atualiza-painel.sh` (desta pasta)

E cole o `PROMPT-DESENVOLVIMENTO.md` no Codex para gerar o código.

## 2. CI/CD no GitHub

O workflow já faz tudo com o token automático do Actions (`GITHUB_TOKEN`), sem criar segredo nenhum:

- Pull request: só testes.
- Push na `main`: testes, build da imagem e publicação no GHCR com tags `latest` e o SHA do commit (rollback é trocar a tag no compose do homelab).

Um ajuste único depois do primeiro push: no GitHub, abra o pacote publicado em **Packages → homelab-panel → Package settings** e deixe a visibilidade **pública**. Assim o homelab baixa a imagem sem precisar de login nem token guardado nele.

## 3. Preparar o homelab (uma vez)

Do Mac:

```bash
ssh homelab 'mkdir -p /mnt/homelab/painel /mnt/homelab/appdata/homelab-panel'
scp deploy/docker-compose.yml deploy/atualiza-painel.sh homelab:/mnt/homelab/painel/
ssh -t homelab 'cd /mnt/homelab/painel && chmod +x atualiza-painel.sh && printf "PANEL_ADMIN_PASSWORD=" > .env && read -s senha && echo "$senha" >> .env && chmod 600 .env && echo OK'
```

A senha do painel é digitada sem aparecer na tela e fica só no `.env` do homelab, fora do Git.

Subir a primeira vez e conferir:

```bash
ssh homelab 'cd /mnt/homelab/painel && docker compose pull && docker compose up -d && sleep 5 && curl -s http://localhost:8085/health; docker ps --filter name=homelab-panel'
```

## 4. Atualização automática a cada push

Timer do systemd no homelab, a cada 5 minutos:

```bash
ssh -t homelab 'sudo tee /etc/systemd/system/atualiza-painel.service >/dev/null <<EOF
[Unit]
Description=Atualiza o painel do homelab a partir do GHCR
After=docker.service network-online.target

[Service]
Type=oneshot
User=padoka
ExecStart=/mnt/homelab/painel/atualiza-painel.sh
EOF
sudo tee /etc/systemd/system/atualiza-painel.timer >/dev/null <<EOF
[Unit]
Description=Verifica imagem nova do painel a cada 5 minutos

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
Unit=atualiza-painel.service

[Install]
WantedBy=timers.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable --now atualiza-painel.timer && systemctl list-timers atualiza-painel.timer --no-pager'
```

Daí em diante: push na `main` → imagem nova no GHCR → em até 5 minutos o painel reinicia atualizado. Para ver o que aconteceu: `ssh homelab 'journalctl -u atualiza-painel.service -n 20 --no-pager'`.

## 5. Acesso

- Em casa: `http://192.168.1.103:8085`. Depois, cadastrar `painel.home.arpa` no AdGuard + Proxy Manager igual aos outros links.
- De qualquer lugar: Tailscale no homelab e no celular/Mac, acessando pelo IP da rede privada. Nada exposto direto na internet.

## Segurança do desenho

- O painel não toca o socket do Docker: fala com o `docker-socket-proxy`, que só libera listar/inspecionar/iniciar/parar/reiniciar/logs. E a API ainda restringe aos seis containers conhecidos.
- Imagem pública no GHCR não expõe nada: código aberto, segredos só no `.env` do homelab.
- Rollback: trocar `latest` pela tag do SHA anterior no compose do homelab e `docker compose up -d`.
