#!/usr/bin/env bash
# Roda no homelab por timer: baixa imagem nova do GHCR e reinicia o painel.
set -euo pipefail
cd /mnt/homelab/painel
antes=$(docker compose images -q painel || true)
docker compose pull painel
depois=$(docker compose images -q painel || true)
if [ "$antes" != "$depois" ]; then
  docker compose up -d painel
  docker image prune -f >/dev/null
  echo "painel atualizado: $antes -> $depois"
else
  echo "sem imagem nova"
fi
