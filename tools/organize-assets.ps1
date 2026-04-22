$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$scriptPath = Join-Path $PSScriptRoot "organize-assets.mjs"

if (!(Test-Path $scriptPath)) {
  throw "Node organize script bulunamadi: $scriptPath"
}

node $scriptPath
