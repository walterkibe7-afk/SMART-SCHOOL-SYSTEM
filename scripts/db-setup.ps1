# Creates (or starts) the local PostgreSQL container and writes DATABASE_URL to .env.
$ErrorActionPreference = 'Stop'
$name = 'mlimani-db'
$envFile = Join-Path $PSScriptRoot '..\.env'

podman container exists $name
if ($LASTEXITCODE -eq 0) {
    podman start $name | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not start $name." }
    Write-Host "Database container started."
    return
}

if ((Test-Path $envFile) -and (Select-String -Path $envFile -Pattern '^DATABASE_URL=' -Quiet)) {
    throw ".env already has DATABASE_URL but there is no '$name' container. Remove that line and run again."
}

$password = [guid]::NewGuid().ToString('N')
podman run -d --name $name -e POSTGRES_USER=mlimani -e "POSTGRES_PASSWORD=$password" -e POSTGRES_DB=mlimani `
    -p 127.0.0.1:5432:5432 -v mlimani-pgdata:/var/lib/postgresql docker.io/library/postgres:18-alpine | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not create $name." }

Add-Content -Path $envFile -Encoding ascii -Value "DATABASE_URL=postgres://mlimani:$password@127.0.0.1:5432/mlimani"
Write-Host "Database container created and DATABASE_URL written to .env."
