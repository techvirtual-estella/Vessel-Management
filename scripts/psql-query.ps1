param(
  [Parameter(Mandatory = $true)]
  [string]$SqlFile
)

# Runs a SQL file against vessel-portal-db via docker exec stdin,
# avoiding all inline quoting issues.
Get-Content -Raw $SqlFile | docker exec -i vessel-portal-db psql -U vessel -d vessel_portal -v ON_ERROR_STOP=1
exit $LASTEXITCODE