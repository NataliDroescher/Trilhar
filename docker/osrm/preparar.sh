#!/usr/bin/env sh
# Baixa o mapa da região (Geofabrik) e prepara os arquivos do OSRM (perfil carro, algoritmo MLD).
# Uso: ./preparar.sh [link .osm.pbf]   (padrão: Região Sul do Brasil)
set -e
URL="${1:-https://download.geofabrik.de/south-america/brazil/sul-latest.osm.pbf}"
DIR="$(cd "$(dirname "$0")" && pwd)/dados"
IMG="ghcr.io/project-osrm/osrm-backend:v5.27.1"
mkdir -p "$DIR"
[ -f "$DIR/regiao.osm.pbf" ] || curl -L "$URL" -o "$DIR/regiao.osm.pbf"
docker run --rm -t -v "$DIR:/data" "$IMG" osrm-extract -p /opt/car.lua /data/regiao.osm.pbf
docker run --rm -t -v "$DIR:/data" "$IMG" osrm-partition /data/regiao.osrm
docker run --rm -t -v "$DIR:/data" "$IMG" osrm-customize /data/regiao.osrm
echo "Pronto. Rode: docker compose up -d"
