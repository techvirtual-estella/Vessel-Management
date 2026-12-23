<#
.SYNOPSIS
  Restores the Vessel Management Portal from a database dump and optional
  storage zip produced by scripts\backup.ps1.

.DESCRIPTION
  1. Stops the app container (so nobody writes during the restore).
  2. Recreates the vessel_portal database and loads the pg_dump custom-format
     dump with pg_restore.
  3. Optionally replaces the private storage folder with the contents of a
     storage zip (the current folder is kept as storage.before-restore-<stamp>).
  4. Starts the app container again.

  WARNING: the current database contents are replaced. Take a fresh backup
  first (scripts\backup.ps1) if you are unsure.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 `
    -DbDump backups\db_20261222_080000.dump `
    -StorageZip backups\storage_20261222_080000.zip
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$DbDump,
  [string]$StorageZip = "",
  [string]$DbContainer = "vessel-portal-db",
  [string]$AppContainer = "vessel-portal-app",
  [string]$DbUser = "vessel",
  [string]$DbName = "vessel_portal"
)

$ErrorActionPreference = "Stop"

function Invoke-Native {
  param([string]$Label, [scriptblock]$Command)
  & $Command
  if ($LASTEXITCODE -ne 0) {
    throw "$Label failed (exit code $LASTEXITCODE)."
  }
}

function Resolve-InputPath {
  param([string]$Path)
  if (-not (Test-Path -LiteralPath $Path)) {
    throw "File not found: $Path"
  }
  return (Resolve-Path -LiteralPath $Path).Path
}

$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
$tempDir = $null
$wasRunning = $false
try {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker was not found on PATH. Start Docker Desktop and try again."
  }

  $dumpPath = Resolve-InputPath $DbDump
  $zipPath = ""
  if ($StorageZip -ne "") {
    $zipPath = Resolve-InputPath $StorageZip
  }

  $dbRunning = (& docker ps --filter "name=^/${DbContainer}$" --format "{{.Names}}")
  if ("$dbRunning".Trim() -ne $DbContainer) {
    throw "Database container '$DbContainer' is not running. Start it with: docker compose up -d db"
  }

  # 1. Stop the app so no connections or writes are active.
  $appRunning = (& docker ps --filter "name=^/${AppContainer}$" --format "{{.Names}}")
  if ("$appRunning".Trim() -eq $AppContainer) {
    $wasRunning = $true
    Write-Host "[restore] Stopping app container $AppContainer ..."
    Invoke-Native "docker stop" { docker stop $AppContainer | Out-Null }
  }

  # 2. Wait for PostgreSQL to be ready.
  Write-Host "[restore] Waiting for PostgreSQL in $DbContainer ..."
  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    & docker exec $DbContainer pg_isready -U $DbUser -d postgres | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
  }
  if (-not $ready) { throw "PostgreSQL in $DbContainer did not become ready." }

  # 3. Recreate the database and load the dump.
  Write-Host "[restore] Recreating database $DbName ..."
  $sql = "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DbName' AND pid <> pg_backend_pid();"
  Invoke-Native "terminate connections" {
    docker exec $DbContainer psql -U $DbUser -d postgres -v ON_ERROR_STOP=1 -c $sql | Out-Null
  }
  Invoke-Native "drop database" {
    docker exec $DbContainer psql -U $DbUser -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DbName;" | Out-Null
  }
  Invoke-Native "create database" {
    docker exec $DbContainer psql -U $DbUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $DbName OWNER $DbUser;" | Out-Null
  }

  Write-Host "[restore] Copying dump into container ..."
  Invoke-Native "docker cp (dump)" { docker cp $dumpPath "${DbContainer}:/tmp/vessel_portal_restore.dump" }

  Write-Host "[restore] Loading database dump (pg_restore) ..."
  Invoke-Native "pg_restore" {
    docker exec $DbContainer pg_restore -U $DbUser -d $DbName --no-owner --no-privileges --exit-on-error /tmp/vessel_portal_restore.dump
  }
  & docker exec $DbContainer rm -f /tmp/vessel_portal_restore.dump | Out-Null

  # 4. Restore private storage if a zip was supplied.
  if ($zipPath -ne "") {
    $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
    $tempDir = Join-Path $projectRoot "backups\_restore_tmp_$stamp"
    New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
    Write-Host "[restore] Extracting storage archive ..."
    Expand-Archive -LiteralPath $zipPath -DestinationPath $tempDir -Force

    $candidate = Join-Path $tempDir "storage"
    $sourceStorage = $null
    if (Test-Path -LiteralPath $candidate) {
      $sourceStorage = $candidate
    } elseif (Test-Path -LiteralPath (Join-Path $tempDir "uploads")) {
      $sourceStorage = $tempDir
    } else {
      $nested = @(Get-ChildItem -Path $tempDir -Directory -Recurse -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -eq "storage" -and (Test-Path -LiteralPath (Join-Path $_.FullName "uploads")) } |
        Select-Object -First 1)
      if ($nested.Count -gt 0) { $sourceStorage = $nested[0].FullName }
    }
    if (-not $sourceStorage) {
      throw "The storage zip does not contain a 'storage' folder (or 'uploads' folder). Restore the database was completed; re-run with a valid storage archive if needed."
    }

    $storageDir = Join-Path $projectRoot "storage"
    if (Test-Path -LiteralPath $storageDir) {
      $previous = Join-Path $projectRoot "storage.before-restore-$stamp"
      Write-Host "[restore] Moving current storage to $(Split-Path -Leaf $previous) ..."
      Move-Item -LiteralPath $storageDir -Destination $previous
    }
    Write-Host "[restore] Restoring private storage files ..."
    if ($sourceStorage -eq $tempDir) {
      Copy-Item -Path $tempDir -Destination $storageDir -Recurse -Force
    } else {
      Move-Item -LiteralPath $sourceStorage -Destination $storageDir
    }
    Write-Host "[restore] Previous storage kept at storage.before-restore-$stamp (delete it once verified)."
  }

  # 5. Start the app again if it was running before.
  if ($wasRunning) {
    Write-Host "[restore] Starting app container $AppContainer ..."
    Invoke-Native "docker start" { docker start $AppContainer | Out-Null }
    Write-Host "[restore] App started. Follow startup with: docker logs -f $AppContainer"
  }

  Write-Host ""
  Write-Host "[restore] Done. Sign in at http://localhost:3001 (or your APP_PORT) and spot-check the Dashboard, a certificate PDF, and the Audit Log."
} finally {
  if ($tempDir -and (Test-Path -LiteralPath $tempDir)) {
    Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
  Pop-Location
}
