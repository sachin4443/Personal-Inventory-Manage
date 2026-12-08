# Seetaram: push the code in apps-script/ into YOUR Apps Script project and update the
# EXISTING web-app deployment (the /exec URL stays the same, the Android app keeps working).
# Run from the downloaded repository folder:  double-click tools\update-apps-script.bat
# Uses Google's official "clasp" tool. Your Google login stays on your PC only.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
Write-Host "`n=== Seetaram: update Apps Script ===`n" -ForegroundColor Cyan

if (-not (Test-Path "$root\apps-script\Mobile.html")) { throw "apps-script\Mobile.html not found. Download the repository ZIP of branch claude/sleepy-cray-ht1ie1 and run this from inside it." }

# 1. Node.js + clasp
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Node.js is not installed. Install the LTS version from https://nodejs.org , then run this again." -ForegroundColor Yellow
  Start-Process "https://nodejs.org/en/download"; exit 1
}
if (-not (Get-Command clasp -ErrorAction SilentlyContinue)) {
  Write-Host "Installing clasp (Google's Apps Script command-line tool)..."
  npm install -g @google/clasp
  if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
}

# 2 + 3. First run only: Apps Script API ON, then login (choose the SAME Google account that owns the app)
if (-not (Test-Path "$env:USERPROFILE\.clasprc.json")) {
  Write-Host "`nOne time: turn ON 'Google Apps Script API' on the page that opens now, then come back." -ForegroundColor Yellow
  Start-Process "https://script.google.com/home/usersettings"
  Read-Host "Press Enter when it is ON"
  clasp login; if ($LASTEXITCODE -ne 0) { throw "clasp login failed" }
}

# 4. Which project / deployment (remembered on this PC in %USERPROFILE%\.seetaram-update.json; not secret)
$cfgFile = "$env:USERPROFILE\.seetaram-update.json"
$cfg = $null
if (Test-Path $cfgFile) { $cfg = Get-Content $cfgFile -Raw | ConvertFrom-Json }
if ($cfg -and $cfg.scriptId -and $cfg.url) {
  Write-Host "Using saved project $($cfg.scriptId)  (delete $cfgFile to change it)"
  $scriptId = $cfg.scriptId; $url = $cfg.url
} else {
  Write-Host "`nIn the Apps Script editor: Project Settings (gear icon) -> copy 'Script ID'." -ForegroundColor Yellow
  $scriptId = (Read-Host "Paste Script ID").Trim()
  $url = (Read-Host "Paste your web-app URL (https://script.google.com/macros/s/.../exec)").Trim()
}
if ($scriptId -notmatch '^[A-Za-z0-9_-]{20,}$') { throw "That does not look like a Script ID." }
if ($url -notmatch '/macros/s/([A-Za-z0-9_-]+)/exec') { throw "That does not look like a web-app /exec URL." }
$deploymentId = $Matches[1]
@{ scriptId = $scriptId; url = $url } | ConvertTo-Json | Set-Content -Encoding UTF8 $cfgFile

@{ scriptId = $scriptId; rootDir = "apps-script" } | ConvertTo-Json | Set-Content -Encoding UTF8 "$root\.clasp.json"

# 5. Push all files (replaces the project's files with the repository's)
Write-Host "`nUploading code..." -ForegroundColor Cyan
clasp push --force
if ($LASTEXITCODE -ne 0) { throw "clasp push failed (is the Script ID right and the Apps Script API ON?)" }

# 6. New version on the SAME deployment (same URL)
Write-Host "Deploying a new version to the same URL..." -ForegroundColor Cyan
clasp deploy --deploymentId $deploymentId --description "Seetaram v1.2"
if ($LASTEXITCODE -ne 0) { throw "clasp deploy failed (is the URL from this project?)" }

Write-Host "`nDONE. Open your URL and press Ctrl+F5. You should see 'Seetaram' and 'Invoices' in the menu." -ForegroundColor Green
Write-Host "Phone design: Android app (Seetaram 1.2.0) or add ?ui=mobile to the URL in a browser." -ForegroundColor Green
Start-Process $url
