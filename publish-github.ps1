param(
  [string]$Repo = "response",
  [string]$Visibility = "private",
  [string]$Tag = "v1.1.2",
  [string]$Installer = "release-v4-setup\MOVA-Chaos-Drop-Setup-1.1.2.exe"
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
  throw "GitHub CLI (gh) bulunamadi. Once https://cli.github.com/ uzerinden kurup 'gh auth login' calistirin."
}

if (-not (Test-Path -LiteralPath $Installer)) {
  throw "Installer bulunamadi: $Installer"
}

$status = git status --porcelain
if ($status) {
  throw "Git calisma alani temiz degil. Once degisiklikleri commit edin."
}

$remote = git remote get-url origin 2>$null
if (-not $remote) {
  gh repo create $Repo --source . --remote origin --push --$Visibility
} else {
  git push -u origin HEAD
}

$releaseExists = $false
try {
  gh release view $Tag | Out-Null
  $releaseExists = $true
} catch {
  $releaseExists = $false
}

if ($releaseExists) {
  gh release upload $Tag $Installer --clobber
} else {
  gh release create $Tag $Installer --title "MOVA Chaos Drop 1.1.2" --notes-file RELEASE_NOTES.md
}

Write-Host "GitHub yayinlama tamamlandi: $Repo / $Tag"
