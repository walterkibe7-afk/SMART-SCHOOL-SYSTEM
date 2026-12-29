# Builds and starts the whole app in Podman containers: PostgreSQL, Redis, the Rust API and the front end.
#   -NoWeb     leave the front end out (to run it with "bun run dev" instead)
#   -WebPort   port for the front end (default 3000)
#   -Test      run the Rust tests instead
#   -CreateAdmin  make an Admin account (the app must be running)
#   -DevAccounts  make one local test account per role (the app must be running)
#   -TeacherAccounts  give every dummy teacher (@example.com) a login and password, listed in test-accounts.csv
#   -DriverAccounts   give every dummy driver a login and password, listed in test-driver-accounts.csv
#   -DummyData  fill a made-up school with families, fees, marks, trips and stock; parent logins go in test-parent-accounts.csv
#   -SimulateBus  pretend to drive the buses that have a trip running, to try out the live map
#   -Tunnel    give the app a temporary public HTTPS address, to try it on a phone
#   -Stop      stop the containers and close that address (the data is kept)
param([switch]$Test, [switch]$Stop, [switch]$Tunnel,[switch]$CreateAdmin, [switch]$DevAccounts, [switch]$TeacherAccounts, [switch]$DriverAccounts, [switch]$DummyData, [switch]$SimulateBus, [switch]$NoWeb, [int]$WebPort = 3000)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$backend = Join-Path $root 'backend'
$envFile = Join-Path $root '.env'
$network = 'mlimani'

function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed." } }
function Test-Container($name) { podman container exists $name; return $LASTEXITCODE -eq 0 }
# Through cmd, so a failure sets the exit code without stopping the script.
function Test-Podman { cmd /c "podman info >nul 2>&1"; return $LASTEXITCODE -eq 0 }

# Podman keeps separate containers and data for its root and normal users, and the default can
# differ between programs on one computer. Two copies then fight over the same ports, so always use root's.
function Select-Connection {
    $name = 'podman-machine-default-root'
    if ((podman system connection list --format '{{.Name}}') -contains $name) { $env:CONTAINER_CONNECTION = $name }
}

# Gets Podman answering: a new computer, a restart, or a machine left broken by sleep.
function Start-Podman {
    if (-not (Get-Command podman -ErrorAction SilentlyContinue)) {
        throw 'Podman is not installed. Run "winget install RedHat.Podman", restart the computer, then try again.'
    }
    Select-Connection
    if (Test-Podman) { return }
    if (-not (podman machine list -q)) {
        Write-Host 'Setting up Podman for the first time. This downloads its Linux system...'
        podman machine init
        Assert-Ok 'Setting up Podman (if it mentions WSL, run "wsl --install" as administrator and restart)'
        Select-Connection
    }
    Write-Host 'Starting Podman...'
    cmd /c "podman machine start >nul 2>&1"
    if (Test-Podman) { return }
    # After sleep or a network change the machine can say it is running but not answer.
    Write-Host 'Podman is not answering. Restarting its machine...'
    cmd /c "podman machine stop >nul 2>&1"
    cmd /c "podman machine start >nul 2>&1"
    if (Test-Podman) { return }
    throw 'Podman still cannot be reached. Restart the computer and try again.'
}

# If Podman's machine restarts while WSL keeps running, port rules of old containers are left behind
# and send the browser to addresses that no longer exist. Rebuild them from the running containers.
function Reset-Ports {
    podman machine ssh 'sudo iptables -t nat -S | awk ''/^-N NETAVARK-(DN-|HOSTPORT-DNAT)/{print $2}'' | xargs -r -n1 sudo iptables -t nat -F && sudo podman network reload --all' | Out-Null
    Assert-Ok 'Refreshing the port rules'
}

Start-Podman

if ($Stop) {
    podman rm --force --ignore mlimani-tunnel | Out-Null
    podman stop --ignore mlimani-web mlimani-api mlimani-redis mlimani-db
    Assert-Ok 'Stopping'
    return
}
if ($Tunnel) {
    $web = (Test-Container 'mlimani-web') -and ((podman inspect mlimani-web --format '{{.State.Running}}') -eq 'true')
    if (-not $web) { & $PSCommandPath -WebPort $WebPort }
    # Cloudflare's quick tunnel: no account, and a new random address each time.
    podman run -d --replace --name mlimani-tunnel --network $network docker.io/cloudflare/cloudflared:latest `
        tunnel --no-autoupdate --url http://mlimani-web:3000 | Out-Null
    Assert-Ok 'Opening the tunnel'
    $address = $null
    foreach ($attempt in 1..30) {
        Start-Sleep -Seconds 2
        # The tunnel writes to its error stream, which cmd joins without stopping the script.
        $found = cmd /c "podman logs mlimani-tunnel 2>&1" | Select-String 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1
        if ($found) { $address = $found.Matches[0].Value; break }
    }
    if (-not $address) {
        podman rm --force mlimani-tunnel | Out-Null
        throw 'No address came back from the tunnel. Check the internet connection and try again.'
    }
    Write-Host "Open on the phone: $address"
    Write-Host 'Anyone with this address can reach the sign-in page. Close it with -Stop, or: podman rm -f mlimani-tunnel'
    return
}
if ($Test) {
    # The tests need real PostgreSQL and Redis: temporary ones, removed afterwards.
    $testNet = 'mlimani-test'
    podman network exists $testNet
    if ($LASTEXITCODE -ne 0) { podman network create $testNet | Out-Null; Assert-Ok 'Creating the test network' }
    try {
        podman run -d --replace --name mlimani-test-db --network $testNet -e POSTGRES_HOST_AUTH_METHOD=trust `
            -e POSTGRES_USER=test docker.io/library/postgres:18-alpine | Out-Null
        Assert-Ok 'Starting the test database'
        podman run -d --replace --name mlimani-test-redis --network $testNet docker.io/library/redis:8-alpine | Out-Null
        Assert-Ok 'Starting the test Redis'
        # The volumes keep downloads and build output, so later runs are much faster.
        podman run --rm --network $testNet -v "${backend}:/src" -w /src `
            -v mlimani-cargo:/usr/local/cargo/registry -v mlimani-target:/target -e CARGO_TARGET_DIR=/target `
            -e TEST_DATABASE_URL=postgres://test@mlimani-test-db:5432/test `
            -e TEST_REDIS_URL=redis://mlimani-test-redis:6379 `
            docker.io/library/rust:1-slim-bookworm cargo test
        Assert-Ok 'Tests'
    } finally {
        podman rm -f -v mlimani-test-db mlimani-test-redis | Out-Null
        podman network rm $testNet | Out-Null
    }
    return
}
# The account commands need the app running; start it if it is not.
if ($CreateAdmin -or $DevAccounts -or $TeacherAccounts -or $DriverAccounts -or $DummyData -or $SimulateBus) {
    $running = (Test-Container 'mlimani-api') -and ((podman inspect mlimani-api --format '{{.State.Running}}') -eq 'true')
    $database = (Test-Container 'mlimani-db') -and ((podman inspect mlimani-db --format '{{.State.Running}}') -eq 'true')
    if (-not ($running -and $database)) { & $PSCommandPath -WebPort $WebPort }
}
if ($CreateAdmin) {
    podman exec -it mlimani-api school-api create-admin
    Assert-Ok 'Creating the admin'
    return
}
if ($DummyData) {
    $lines = podman exec mlimani-api school-api dummy-data
    Assert-Ok 'Adding the dummy data'
    Set-Content -Path (Join-Path $root 'test-parent-accounts.csv') -Encoding utf8 -Value (@('phone,other_parent_phone,password,name,children') + $lines)
    Write-Host "Added. $(@($lines).Count) family logins are listed in test-parent-accounts.csv"
    return
}
if ($SimulateBus) {
    podman exec mlimani-api school-api simulate-bus
    Assert-Ok 'Simulating the bus'
    return
}
if ($TeacherAccounts) {
    $lines = podman exec mlimani-api school-api dummy-teacher-accounts
    Assert-Ok 'Creating the teacher accounts'
    Set-Content -Path (Join-Path $root 'test-accounts.csv') -Encoding utf8 -Value (@('email,password,name') + $lines)
    Write-Host "$(@($lines).Count) teacher logins are listed in test-accounts.csv"
    return
}
if ($DriverAccounts) {
    $lines = podman exec mlimani-api school-api dummy-driver-accounts
    Assert-Ok 'Creating the driver accounts'
    Set-Content -Path (Join-Path $root 'test-driver-accounts.csv') -Encoding utf8 -Value (@('phone,password,name') + $lines)
    Write-Host "$(@($lines).Count) driver logins are listed in test-driver-accounts.csv"
    return
}
if ($DevAccounts) {
    # The shared test password is made once and kept in .env.
    $entry = if (Test-Path $envFile) { Get-Content $envFile | Where-Object { $_ -match '^DEV_ACCOUNT_PASSWORD=' } | Select-Object -First 1 }
    if (-not $entry) {
        $entry = "DEV_ACCOUNT_PASSWORD=$([guid]::NewGuid().ToString('N').Substring(0, 16))"
        Add-Content -Path $envFile -Encoding ascii -Value $entry
    }
    podman exec -e $entry mlimani-api school-api dev-accounts
    Assert-Ok 'Creating the test accounts'
    Write-Host 'Their password is DEV_ACCOUNT_PASSWORD in .env'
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
Write-Host 'No account yet? Run: powershell -ExecutionPolicy Bypass -File scripts\app.ps1 -CreateAdmin'

if ($NoWeb) { Reset-Ports; return }

podman build -t mlimani-web $root
Assert-Ok 'Building the front end'

# The source is mounted so edits show without a rebuild. Windows mounts send no
# file events, so Vite has to poll for changes.
podman run -d --replace --name mlimani-web --network $network -p "127.0.0.1:${WebPort}:3000" `
    -v "${root}/src:/app/src:ro" -v "${root}/index.html:/app/index.html:ro" `
    -e API_URL=http://mlimani-api:3001 -e CHOKIDAR_USEPOLLING=true `
    mlimani-web | Out-Null
Assert-Ok "Starting the front end (is something else using port $WebPort?)"
Reset-Ports
Write-Host "App running at http://localhost:$WebPort"
