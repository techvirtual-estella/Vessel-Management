<#
.SYNOPSIS
  Backs up the Vessel Management Portal: PostgreSQL database dump, private
  storage folder (certificate PDFs + NCR evidence) and digest logs.

.DESCRIPTION
  Run from anywhere; paths are resolved relative to the project folder.
  Produces in .\backups:
    db_<timestamp>.dump        pg_dump custom-format dump of vessel_portal
    storage_<timestamp>.zip    private uploads (certificates, NCR evidence)
    logs_<timestamp>.zip       expiry digest + any other log files
  Copies older than -KeepDays are pruned. Copy the backups folder off this PC
  regularly (USB drive / cloud) - a backup on the same disk is not enough.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\backup.ps1
  powershell -ExecutionPolicy Bypass -File scripts\backup.ps1 -KeepDays 30
#>
[CmdletBinding()]
param(
  [int]$KeepDays = 14,
  [string]$BackupDir = "backups",
  [string]$DbContainer = "vessel-portal-db",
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

$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
try {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker was not found on PATH. Start Docker Desktop and try again."
  }

  $running = (& docker ps --filter "name=^/${DbContainer}$" --format "{{.Names}}")
  if ("$running".Trim() -ne $DbContainer) {
    throw "Database container '$DbContainer' is not running. Start it with: docker compose up -d db"
  }

  if (-not (Test-Path $BackupDir)) {
    New-Item -ItemType Directory -Path $BackupDir | Out-Null
  }
  if (-not (Test-Path "logs")) {
    New-Item -ItemType Directory -Path "logs" | Out-Null
  }
  if (-not (Test-Path "storage")) {
    New-Item -ItemType Directory -Path "storage" | Out-Null
  }

  $stamp = Get-Date -Format "yyyyMMdd_HHmmss"
  $dumpFile = Join-Path $BackupDir "db_$stamp.dump"
  $storageZip = Join-Path $BackupDir "storage_$stamp.zip"
  $logsZip = Join-Path $BackupDir "logs_$stamp.zip"

  Write-Host "[backup] Dumping database $DbName from $DbContainer ..."
  Invoke-Native "pg_dump" {
    docker exec $DbContainer pg_dump -U $DbUser -d $DbName -F c -f /tmp/vessel_portal.dump
  }
  Invoke-Native "docker cp (dump)" {
    docker cp "${DbContainer}:/tmp/vessel_portal.dump" $dumpFile
  }
  & docker exec $DbContainer rm -f /tmp/vessel_portal.dump | Out-Null

  Write-Host "[backup] Archiving private storage (certificates, evidence) ..."
  Compress-Archive -Path "storage" -DestinationPath $storageZip -CompressionLevel Optimal -Force

  Write-Host "[backup] Archiving logs ..."
  $logFiles = @(Get-ChildItem -Path "logs" -File -ErrorAction SilentlyContinue)
  if ($logFiles.Count -eq 0) {
    # Keep the backup set uniform: create a tiny placeholder archive.
    $readme = Join-Path $env:TEMP "vessel-portal-logs-readme-$stamp.txt"
    "No log files existed when this backup ran." | Set-Content -Path $readme -Encoding ASCII
    Compress-Archive -Path $readme -DestinationPath $logsZip -Force
    Remove-Item $readme -ErrorAction SilentlyContinue
  } else {
    Compress-Archive -Path "logs" -DestinationPath $logsZip -CompressionLevel Optimal -Force
  }

  # Prune old backup files.
  if ($KeepDays -gt 0) {
    $cutoff = (Get-Date).AddDays(-$KeepDays)
    Get-ChildItem -Path $BackupDir -File -ErrorAction SilentlyContinue |
      Where-Object { $_.LastWriteTime -lt $cutoff -and $_.Name -match "^(db|storage|logs)_\d{8}_\d{6}\.(dump|zip)$" } |
      ForEach-Object {
        Write-Host "[backup] Removing expired backup $($_.Name)"
        Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue
      }
  }

  $dbSize = [math]::Round((Get-Item $dumpFile).Length / 1KB, 1)
  $storageSize = [math]::Round((Get-Item $storageZip).Length / 1KB, 1)
  Write-Host ""
  Write-Host "[backup] Done. Files written to $(Join-Path $projectRoot $BackupDir):"
  Write-Host ("  - {0} ({1} KB)" -f (Split-Path -Leaf $dumpFile), $dbSize)
  Write-Host ("  - {0} ({1} KB)" -f (Split-Path -Leaf $storageZip), $storageSize)
  Write-Host ("  - {0}" -f (Split-Path -Leaf $logsZip))
  Write-Host "[backup] Copy these files off this PC (USB / cloud) to protect against disk failure."
} finally {
  Pop-Location
}
