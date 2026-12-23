# Stage 1: build do front-end (React + TypeScript + Vite + Tailwind)
FROM node:22-alpine AS web-build
WORKDIR /web

COPY web/package.json web/package-lock.json ./
RUN npm ci

COPY web/ ./
RUN npm run build

# Stage 2: build da API (.NET 10)
FROM mcr.microsoft.com/dotnet/sdk:10.0-alpine AS api-build
WORKDIR /src

COPY HomelabPanel.sln ./
COPY src/HomelabPanel.Api/HomelabPanel.Api.csproj src/HomelabPanel.Api/
RUN dotnet restore src/HomelabPanel.Api/HomelabPanel.Api.csproj

COPY src/ src/
RUN dotnet publish src/HomelabPanel.Api/HomelabPanel.Api.csproj \
    -c Release \
    -o /app/publish \
    --no-restore

# Stage 3: runtime enxuto não-root (Alpine já inclui busybox wget para o healthcheck)
FROM mcr.microsoft.com/dotnet/aspnet:10.0-alpine AS final
WORKDIR /app

ENV ASPNETCORE_URLS=http://+:8080 \
    PANEL_DB_PATH=/data/panel.db \
    DOTNET_EnableDiagnostics=0

# Garante diretório /data com permissão para o usuário não-root padrão (app / UID 1654)
RUN mkdir -p /data /app/wwwroot && chown -R app:app /data /app

COPY --from=api-build --chown=app:app /app/publish ./
COPY --from=web-build --chown=app:app /web/dist ./wwwroot

USER app
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
    CMD wget -qO- http://localhost:8080/health || exit 1

ENTRYPOINT ["dotnet", "HomelabPanel.Api.dll"]
