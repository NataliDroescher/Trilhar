# Baixa o mapa da região (Geofabrik) e prepara os arquivos do OSRM (perfil carro, algoritmo MLD).
# Uso: .\preparar.ps1 [-Url <link .osm.pbf>]
# Padrão: Região Sul do Brasil (~400 MB de download; o preparo leva alguns minutos e usa vários GB de RAM).
param(
  [string]$Url = "https://download.geofabrik.de/south-america/brazil/sul-latest.osm.pbf"
)
$ErrorActionPreference = "Stop"
$dados = Join-Path $PSScriptRoot "dados"
New-Item -ItemType Directory -Force $dados | Out-Null
$pbf = Join-Path $dados "regiao.osm.pbf"
if (-not (Test-Path $pbf)) {
  Write-Host "Baixando $Url ..."
  Invoke-WebRequest -Uri $Url -OutFile $pbf
}
$imagem = "ghcr.io/project-osrm/osrm-backend:v5.27.1"
docker run --rm -t -v "${dados}:/data" $imagem osrm-extract -p /opt/car.lua /data/regiao.osm.pbf
docker run --rm -t -v "${dados}:/data" $imagem osrm-partition /data/regiao.osrm
docker run --rm -t -v "${dados}:/data" $imagem osrm-customize /data/regiao.osrm
Write-Host "Pronto. Rode: docker compose up -d"
