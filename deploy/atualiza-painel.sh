#!/usr/bin/env bash
# Roda no homelab por timer: baixa imagem nova do GHCR e reinicia o painel.
set -euo pipefail
cd /mnt/homelab/painel
docker compose pull painel
nova=$(docker image inspect ghcr.io/padokazzz/homelab-panel:latest --format "{{.Id}}")
atual=$(docker inspect homelab-panel --format "{{.Image}}" 2>/dev/null || echo nenhuma)
if [ "$nova" != "$atual" ]; then
  docker compose up -d painel
  docker image prune -f >/dev/null
  echo "painel atualizado"
else
  echo "sem imagem nova"
fi
