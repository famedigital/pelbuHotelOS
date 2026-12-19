<#
.SYNOPSIS
  Direct tarball ship path for Hotel OS v2 (`hos-v2-api`, `hos-v2-desk`, `hos-v2-web`).
  Coolify is not required. Always archive a clean git commit (GitHub backup), never a dirty tree.
  - Single-writer PID+TTL lock (`.hos-v2-deploy.lock`) with explicit `-ForceTakeover`.
  - Emits SHA-256 digest of the archive before upload (never prints or bundles `.env*` or `backups/`).
  - Never touches `v1/web/` or runs `docker prune --volumes`.
#>
param(
  [string]$Commit = "HEAD",
  [string]$OutDir = "tmp-deploy",
  [switch]$ForceTakeover,
  [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$LockFile = Join-Path $RepoRoot ".hos-v2-deploy.lock"
$LockTtlMinutes = 30

function Acquire-DeployLock {
  if (Test-Path $LockFile) {
    $raw = Get-Content $LockFile -Raw
    $ageMin = ((Get-Date) - (Get-Item $LockFile).LastWriteTime).TotalMinutes
    if (-not $ForceTakeover -and $ageMin -lt $LockTtlMinutes) {
      throw "Deploy lock active ($([math]::Round($ageMin, 1)) min old): $raw. Wait or re-run with -ForceTakeover."
    }
    Write-Warning "Clearing stale/foreign deploy lock (age $([math]::Round($ageMin, 1)) min)."
    Remove-Item $LockFile -Force
  }
  $stamp = "pid=$PID user=$env:USERNAME at=$((Get-Date).ToString('o')) commit=$Commit"
  Set-Content -Path $LockFile -Value $stamp -NoNewline
}

function Release-DeployLock {
  if (Test-Path $LockFile) {
    Remove-Item $LockFile -Force -ErrorAction SilentlyContinue
  }
}

Push-Location $RepoRoot
try {
  Acquire-DeployLock

  $status = git status --porcelain -- v2 package.json pnpm-lock.yaml
  if ($status) {
    throw "Working tree has uncommitted changes in v2/. Commit first so deploys come strictly from a clean git commit."
  }

  $sha = (git rev-parse --short $Commit).Trim()
  $fullOut = Join-Path $RepoRoot $OutDir
  New-Item -ItemType Directory -Force -Path $fullOut | Out-Null
  $tarPath = Join-Path $fullOut "hos-v2-$sha.tar.gz"

  Write-Host "Running local ship gate (typecheck:v2 + test:v2)..."
  pnpm typecheck:v2
  if ($LASTEXITCODE -ne 0) { throw "pnpm typecheck:v2 failed" }
  pnpm test:v2
  if ($LASTEXITCODE -ne 0) { throw "pnpm test:v2 failed" }

  if ($DryRun) {
    Write-Host "DRY RUN passed for commit $sha. No archive or upload performed."
    return
  }

  Write-Host "Archiving clean commit $sha -> $tarPath"
  git archive --format=tar.gz -o $tarPath $Commit -- v2 package.json pnpm-lock.yaml
  $hash = (Get-FileHash -Path $tarPath -Algorithm SHA256).Hash.ToLowerInvariant()
  Set-Content -Path "$tarPath.sha256" -Value "$hash  hos-v2-$sha.tar.gz"

  Write-Host "Archive ready:"
  Write-Host "  File:   $tarPath"
  Write-Host "  SHA256: $hash"
  Write-Host "Next: push commit $sha to GitHub for backup, then scp $tarPath to the droplet direct IP and verify sha256sum -c."
} finally {
  Release-DeployLock
  Pop-Location
}
