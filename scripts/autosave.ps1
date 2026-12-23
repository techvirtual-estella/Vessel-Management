# Vessel Portal - 15-minute autosave
# Creates a timestamped snapshot of the live app + implementation plan on G::
#   - PostgreSQL dump of vessel_portal via pg_dump (custom format), verified
#     with pg_restore --list before the run counts as OK
#   - app source via robocopy (excludes node_modules, .next, backups, storage, logs)
#   - storage\ and logs\ copied separately (bind mounts, live data)
#   - Implementation-Batch-Plan.md copied from the Vessel Management folder
# Snapshots land in $DestRoot\<stamp>\{db,app,storage,logs}. Retention is tiered:
#   - newest $KeepRecent snapshots (15-min cadence -> ~6 hours)
#   - newest snapshot in each of the last $KeepHourlyHours hours
#   - newest snapshot in each of the last $KeepDailyDays days
# Logs go to logs\autosave\, status to autosave_status.txt; a Windows toast is
# shown when a run fails. Exit code 0 = success, 1 = failure.
#
# Usage (manual or Task Scheduler):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\autosave.ps1

$ErrorActionPreference = "Stop"

$projectRoot  = Split-Path -Parent $PSScriptRoot
$DbContainer  = "vessel-portal-db"
$DbUser       = "vessel"
$DbName       = "vessel_portal"
$DestRoot     = "G:\My Drive\My Files\Vessel Management\AutoSave"
$PlanFile     = "G:\My Drive\My Files\Vessel Management\Implementation-Batch-Plan.md"
$StorageSrc   = Join-Path $projectRoot "storage"
$LogsSrc      = Join-Path $projectRoot "logs"
$LogDir       = Join-Path $LogsSrc "autosave"
$StatusFile   = Join-Path $projectRoot "autosave_status.txt"

$KeepRecent      = 24
$KeepHourlyHours = 48
$KeepDailyDays   = 30

$Stamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
$Dest  = Join-Path $DestRoot $Stamp
$Log   = Join-Path $LogDir "autosave-$Stamp.log"

function Log($msg) {
    $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
    Add-Content -Path $Log -Value $line
    Write-Host $line
}

function Write-Status($state, $msg) {
    try {
        $now = Get-Date
        Set-Content -Path $StatusFile -Encoding UTF8 -Value (
            "[{0}] {1} {2}" -f $now.ToString("yyyy-MM-dd HH:mm:ss"), $state, $msg
        )
    } catch { }
}

function Show-FailureToast($msg) {
    # Best effort: only appears when the task runs in the logged-on user's session.
    try {
        [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
        [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
        $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
        $title = [System.Security.SecurityElement]::Escape("Vessel Portal autosave failed")
        $text  = [System.Security.SecurityElement]::Escape($msg)
        $xml.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$title</text><text>$text</text></binding></visual></toast>")
        $toast = New-Object Windows.UI.Notifications.ToastNotification $xml
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("Vessel Portal Autosave").Show($toast)
    } catch { }
}

function Invoke-Native {
    param([string]$Label, [scriptblock]$Command)
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "$Label failed (exit code $LASTEXITCODE)."
    }
}

try {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw "Docker was not found on PATH. Start Docker Desktop and try again."
    }
    $running = (& docker ps --filter "name=^/${DbContainer}$" --format "{{.Names}}")
    if ("$running".Trim() -ne $DbContainer) {
        throw "Database container '$DbContainer' is not running. Start it with: docker compose up -d db"
    }
    if (-not (Test-Path $DestRoot))   { New-Item -ItemType Directory -Path $DestRoot -Force | Out-Null }
    if (-not (Test-Path $LogsSrc))    { New-Item -ItemType Directory -Path $LogsSrc -Force | Out-Null }
    if (-not (Test-Path $LogDir))     { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
    if (-not (Test-Path $StorageSrc)) { New-Item -ItemType Directory -Path $StorageSrc -Force | Out-Null }
    New-Item -ItemType Directory -Path $Dest -Force | Out-Null

    Log "Starting autosave -> $Dest"

    # 1) Database dump (custom format), verified before the run counts as OK.
    New-Item -ItemType Directory -Path (Join-Path $Dest "db") -Force | Out-Null
    Invoke-Native "pg_dump" {
        docker exec $DbContainer pg_dump -U $DbUser -d $DbName -F c -f /tmp/vessel_portal.dump
    }
    $list = & docker exec $DbContainer pg_restore --list /tmp/vessel_portal.dump
    if ($LASTEXITCODE -ne 0) { throw "Dump verification failed (pg_restore --list exit code $LASTEXITCODE)" }
    if (-not (("$list" -replace '\s', ''))) { throw "Dump verification returned an empty table of contents" }
    Invoke-Native "docker cp (dump)" {
        docker cp "${DbContainer}:/tmp/vessel_portal.dump" (Join-Path $Dest "db\vessel_portal.dump")
    }
    & docker exec $DbContainer rm -f /tmp/vessel_portal.dump | Out-Null
    Log "Database dump written and verified"

    # 2) App source (code, config, .env, prisma) - exclude heavy/generated dirs.
    robocopy $projectRoot (Join-Path $Dest "app") /E /XD node_modules .next backups storage logs /NFL /NDL /NJH /NP /R:2 /W:5 | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy (app) failed with exit code $LASTEXITCODE" }
    Log "App source copied"

    # 3) Live data: storage (uploads) and logs are bind mounts; copy as-is.
    robocopy $StorageSrc (Join-Path $Dest "storage") /MIR /NFL /NDL /NJH /NP /R:2 /W:5 | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy (storage) failed with exit code $LASTEXITCODE" }
    robocopy $LogsSrc (Join-Path $Dest "logs") /MIR /NFL /NDL /NJH /NP /R:2 /W:5 | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy (logs) failed with exit code $LASTEXITCODE" }
    Log "Storage and logs copied"

    # 4) Implementation plan copy.
    if (Test-Path $PlanFile) {
        Copy-Item -LiteralPath $PlanFile -Destination $Dest -Force
        Log "Plan file copied"
    } else {
        Log "Plan file not found, skipped: $PlanFile"
    }

    # 5) Tiered retention: recent + hourly + daily snapshots.
    $Snaps = @(Get-ChildItem $DestRoot -Directory |
        Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$' } |
        Sort-Object Name -Descending)
    $Keep = New-Object 'System.Collections.Generic.HashSet[string]'
    $SeenHours = @{}
    $SeenDays  = @{}
    $Now = Get-Date
    $Inv = [Globalization.CultureInfo]::InvariantCulture
    for ($i = 0; $i -lt $Snaps.Count; $i++) {
        $Snap = $Snaps[$i]
        if ($i -lt $KeepRecent) { [void]$Keep.Add($Snap.Name); continue }
        try {
            $Ts = [datetime]::ParseExact($Snap.Name, 'yyyy-MM-dd_HH-mm-ss', $Inv)
        } catch {
            [void]$Keep.Add($Snap.Name)  # never delete a folder we cannot parse
            continue
        }
        $Age = $Now - $Ts
        if ($Age.TotalHours -le $KeepHourlyHours) {
            $Key = $Ts.ToString('yyyy-MM-dd HH')
            if (-not $SeenHours.ContainsKey($Key)) { $SeenHours[$Key] = $true; [void]$Keep.Add($Snap.Name) }
            continue
        }
        if ($Age.TotalDays -le $KeepDailyDays) {
            $Key = $Ts.ToString('yyyy-MM-dd')
            if (-not $SeenDays.ContainsKey($Key)) { $SeenDays[$Key] = $true; [void]$Keep.Add($Snap.Name) }
        }
    }
    $Removed = 0
    foreach ($Snap in $Snaps) {
        if (-not $Keep.Contains($Snap.Name)) {
            Remove-Item -LiteralPath $Snap.FullName -Recurse -Force
            $Removed++
            Log "Removed old snapshot $($Snap.Name)"
        }
    }
    Log "Retention: kept $($Keep.Count) of $($Snaps.Count) snapshots, removed $Removed (recent=$KeepRecent, hourly=${KeepHourlyHours}h, daily=${KeepDailyDays}d)"

    # 6) Log retention: drop autosave logs older than 30 days.
    Get-ChildItem $LogDir -File |
        Where-Object { $_.Name -match '^autosave-.+\.log$' -and $_.FullName -ne $Log -and $_.LastWriteTime -lt (Get-Date).AddDays(-30) } |
        Remove-Item -Force -ErrorAction SilentlyContinue

    Write-Status "OK" "Autosave complete: $Dest"
    Log "Autosave complete: $Dest"
    Write-Host ""
    Write-Host "Autosave OK: $Dest" -ForegroundColor Green
    exit 0
}
catch {
    Log "ERROR: $($_.Exception.Message)"
    Write-Status "FAILED" $_.Exception.Message
    Show-FailureToast $_.Exception.Message
    Write-Host ""
    Write-Host "AUTOSAVE FAILED: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
