<#
.SYNOPSIS
  Creates one draft item per task card of MIGRATION_PLAN.md in a GitHub Project (v2).

.DESCRIPTION
  Reads headings of the form:  ### T205 00B7 OPUS 00B7 Authorization library
  The milestone comes from the closest preceding "## M2 - ..." heading.
  Item title:  [M2][OPUS] T205 Authorization library
  Item body:   the card text up to the next heading.
  Skips titles that already exist in the project. Creates DRAFT items only (no repo issues).
  Requires: GitHub CLI `gh` authenticated with the `project` scope (gh auth refresh -s project).

.EXAMPLE
  pwsh scripts/plan-to-github-project.ps1 -Owner timothymapps -Project 1 -DryRun
  pwsh scripts/plan-to-github-project.ps1 -Owner timothymapps -Project 1
#>
param(
  [Parameter(Mandatory)][string]$Owner,
  [Parameter(Mandatory)][int]$Project,
  [string]$PlanPath = 'MIGRATION_PLAN.md',
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'gh (GitHub CLI) is not installed.' }

$lines = Get-Content -LiteralPath $PlanPath -Encoding UTF8
$tasks = New-Object System.Collections.Generic.List[object]
$milestone = 'M?'
$current = $null
$dot = [string][char]0xB7

foreach ($line in $lines) {
  if ($line -match '^## (M\d+)\b') { $milestone = $Matches[1]; $current = $null; continue }
  if ($line -match ("^### (T\d+) $dot (OPUS|HAIKU\*?|HUMAN(?: \+ OPUS)?) $dot (.+)`$")) {
    $current = [pscustomobject]@{
      Id = $Matches[1]; Tag = $Matches[2]; Name = $Matches[3].Trim(); Milestone = $milestone
      Body = New-Object System.Text.StringBuilder
    }
    $tasks.Add($current)
    continue
  }
  if ($line -match '^(#{1,3} |---|\*\*Gate )') { $current = $null; continue }
  if ($null -ne $current) { [void]$current.Body.AppendLine($line) }
}

if ($tasks.Count -eq 0) { throw 'No task headings found. Heading format changed?' }
Write-Host "Found $($tasks.Count) tasks."

$existing = @()
if (-not $DryRun) {
  $json = gh project item-list $Project --owner $Owner --limit 1000 --format json | ConvertFrom-Json
  $existing = @($json.items | ForEach-Object { $_.title })
}

$created = 0; $skipped = 0
foreach ($t in $tasks) {
  $title = "[$($t.Milestone)][$($t.Tag)] $($t.Id) $($t.Name)"
  $body = ($t.Body.ToString().Trim() + "`n`nSource: MIGRATION_PLAN.md (see docs/plan/*.md for specs).")
  if ($existing -contains $title) { $skipped++; Write-Host "skip   $title"; continue }
  if ($DryRun) { Write-Host "would  $title"; continue }
  $body = $body.Replace('"', [string][char]0x201D)   # PS 5.1 mangles embedded double quotes in native args
  $out = gh project item-create $Project --owner $Owner --title $title --body $body 2>&1
  if ($LASTEXITCODE -ne 0) { Write-Warning "FAILED $title : $out"; continue }
  $created++; Write-Host "created $title"
}
Write-Host "Done. created=$created skipped=$skipped total=$($tasks.Count)$(if ($DryRun) { ' (dry run)' })"
