# Builds and starts PostgreSQL, Redis and the Rust API in Podman containers.
#   -Test   run the Rust tests instead
#   -Stop   stop the three containers (the data is kept)
param([switch]$Test, [switch]$Stop)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$backend = Join-Path $root 'backend'
$envFile = Join-Path $root '.env'
$network = 'mlimani'

function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed." } }
function Test-Container($name) { podman container exists $name; return $LASTEXITCODE -eq 0 }

if ($Stop) {
    podman stop --ignore mlimani-api mlimani-redis mlimani-db
    Assert-Ok 'Stopping'
    return
}
if ($Test) {
    podman build --target test -t mlimani-api-test $backend
    Assert-Ok 'Tests'
    return
}

podman network exists $network
if ($LASTEXITCODE -ne 0) { podman network create $network | Out-Null; Assert-Ok 'Creating the network' }

# Database password: kept in .env, generated the first time.
$line = if (Test-Path $envFile) { Get-Content $envFile | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1 }
if ($line -match '^DATABASE_URL=postgres://mlimani:([^@]+)@') {
    $password = $Matches[1]
} else {
    $password = [guid]::NewGuid().ToString('N')
    Add-Content -Path $envFile -Encoding ascii -Value "DATABASE_URL=postgres://mlimani:$password@127.0.0.1:5432/mlimani"
}

# A database container from the earlier setup is not on the network. Its data is in the volume.
if (Test-Container 'mlimani-db') {
    $networks = podman inspect mlimani-db --format '{{json .NetworkSettings.Networks}}'
    if ($networks -notmatch $network) { podman rm -f mlimani-db | Out-Null; Assert-Ok 'Replacing the database container' }
}
if (Test-Container 'mlimani-db') {
    podman start mlimani-db | Out-Null
} else {
    podman run -d --name mlimani-db --network $network -e POSTGRES_USER=mlimani -e "POSTGRES_PASSWORD=$password" `
        -e POSTGRES_DB=mlimani -p 127.0.0.1:5432:5432 -v mlimani-pgdata:/var/lib/postgresql `
        docker.io/library/postgres:18-alpine | Out-Null
}
Assert-Ok 'Starting the database'

if (Test-Container 'mlimani-redis') {
    podman start mlimani-redis | Out-Null
} else {
    podman run -d --name mlimani-redis --network $network docker.io/library/redis:8-alpine | Out-Null
}
Assert-Ok 'Starting Redis'

podman build -t mlimani-api $backend
Assert-Ok 'Building the API'

$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null
podman run -d --replace --name mlimani-api --network $network -p 127.0.0.1:3001:3001 -v "${logs}:/app/logs" `
    -e "DATABASE_URL=postgres://mlimani:$password@mlimani-db:5432/mlimani" -e REDIS_URL=redis://mlimani-redis:6379 `
    mlimani-api | Out-Null
Assert-Ok 'Starting the API'
Write-Host 'API running at http://127.0.0.1:3001/api/health'
