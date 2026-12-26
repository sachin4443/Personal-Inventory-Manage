# 369numis - install or update on Windows Server with IIS.
# The folder, IIS site and task keep the old name 'SeetaramHisab' so existing data stays where it is.
#
#  What it does (safe to run again to update):
#   1. Installs Node.js LTS if it is missing.
#   2. Copies the app to C:\SeetaramHisab\app and installs its packages.
#   3. First run only: asks for the PostgreSQL password and the Gmail sender, writes C:\SeetaramHisab\config.env
#      (this file stays on the server - it is never put in git).
#   4. Creates the database "SitaramHisabKhata" and its tables (if they do not exist yet).
#   5. Runs the app in the background (Windows scheduled task "SeetaramHisab", starts with Windows, restarts on crash).
#   6. Creates the IIS site for the domain (URL Rewrite + ARR reverse proxy to the app).
#   7. Gets a free SSL certificate with win-acme and turns on HTTP -> HTTPS redirect.
#
# Run it through install-server.bat (it asks for administrator rights).

param(
  [string]$Domain = '369numis.shop',
  # Old addresses: moved to $Domain and removed from IIS (with their HTTPS binding).
  [string[]]$OldDomains = @('seetaramhisab.panditbazar.com'),
  [string]$InstallDir = 'C:\SeetaramHisab',
  [int]$Port = 5310,
  [string]$WacsDir = 'C:\Users\Administrator\Downloads\win-acme.v2.2.9.1701.x64.pluggable',
  [string]$SiteName = 'SeetaramHisab',
  [switch]$SkipSsl,
  [switch]$ForceSsl,
  [switch]$Reconfigure
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Step($t) { Write-Host ''; Write-Host "==> $t" -ForegroundColor Cyan }
function Ok($t) { Write-Host "    OK  $t" -ForegroundColor Green }
function Warn($t) { Write-Host "    !!  $t" -ForegroundColor Yellow }
function Fail($t) { Write-Host ''; Write-Host "    ERROR: $t" -ForegroundColor Red; Write-Host ''; exit 1 }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
function Download($url, $out) {
  Write-Host "    downloading $url"
  Invoke-WebRequest -Uri $url -OutFile $out -UseBasicParsing
}
function Plain($secure) {
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
function Write-Utf8($path, $text) { [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($false))) }

$id = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Fail 'Please run install-server.bat as Administrator (right-click > Run as administrator).'
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Source = Join-Path $RepoRoot 'server'
$App = Join-Path $InstallDir 'app'
$Data = Join-Path $InstallDir 'data'
$IisDir = Join-Path $InstallDir 'iis'
$ConfigFile = Join-Path $InstallDir 'config.env'
$TaskName = 'SeetaramHisab'
if (-not (Test-Path (Join-Path $Source 'src\index.js'))) { Fail "App files not found in $Source. Run this from the downloaded project folder." }

Write-Host ''
Write-Host '  369numis - server setup' -ForegroundColor Magenta
Write-Host "  Domain : https://$Domain"
Write-Host "  Folder : $InstallDir"

# ------------------------------------------------------------------ 1. Node.js
Step 'Node.js'
Refresh-Path
$node = Get-Command node -ErrorAction SilentlyContinue
$needNode = $true
if ($node) {
  $ver = (& node -v) -replace '^v', ''
  if ([int]($ver.Split('.')[0]) -ge 20) { $needNode = $false; Ok "Node.js $ver found" } else { Warn "Node.js $ver is too old, installing a newer one" }
}
if ($needNode) {
  $msiUrl = 'https://nodejs.org/dist/v22.12.0/node-v22.12.0-x64.msi'
  try {
    $idx = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -UseBasicParsing
    $lts = $idx | Where-Object { $_.lts -and $_.version -like 'v22.*' } | Select-Object -First 1
    if ($lts) { $msiUrl = "https://nodejs.org/dist/$($lts.version)/node-$($lts.version)-x64.msi" }
  } catch { Warn 'Could not read the Node.js version list, using v22.12.0' }
  $msi = Join-Path $env:TEMP 'node-lts-x64.msi'
  Download $msiUrl $msi
  $p = Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn /norestart" -Wait -PassThru
  if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010) { Fail "Node.js setup failed (code $($p.ExitCode))." }
  Refresh-Path
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail 'Node.js was installed but is not on PATH. Close this window and run install-server.bat again.' }
  Ok "Node.js $(& node -v) installed"
}
$NodeExe = (Get-Command node).Source
$NpmCmd = Join-Path (Split-Path $NodeExe) 'npm.cmd'

# ------------------------------------------------------------------ 2. stop old copy, copy files
Step 'Copying app files'
foreach ($d in @($InstallDir, $App, $Data, (Join-Path $Data 'logs'), $IisDir)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }

function Stop-App {
  $t = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if ($t) { Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue }
  $pidFile = Join-Path $Data 'server.pid'
  if (Test-Path $pidFile) { $old = Get-Content $pidFile -ErrorAction SilentlyContinue; if ($old) { Stop-Process -Id ([int]$old) -Force -ErrorAction SilentlyContinue } }
  Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='cmd.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and ($_.CommandLine -like "*$App*" -or $_.CommandLine -like "*run-server.cmd*") } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 2
}
Stop-App

& robocopy $Source $App /MIR /XD node_modules data test /XF config.env *.log /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { Fail "Copying files failed (robocopy code $LASTEXITCODE)." }
Ok "Copied to $App"

$apk = Get-ChildItem -Path (Join-Path $RepoRoot 'dist') -Include '369numis*.apk', 'SeetaramHisab*.apk' -Recurse -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($apk) { Copy-Item $apk.FullName (Join-Path $Data '369numis.apk') -Force; Write-Utf8 (Join-Path $Data '369numis-apk.txt') $apk.Name; Remove-Item (Join-Path $Data 'SeetaramHisab.apk') -Force -ErrorAction SilentlyContinue; Ok "Android app $($apk.Name) is downloadable at https://$Domain/download/android" }

Step 'Installing packages (npm ci)'
Push-Location $App
& $NpmCmd ci --omit=dev --no-audit --no-fund --loglevel=error
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Fail 'npm ci failed. Check the internet connection and try again.' }
Ok 'Packages installed'

# Photo sizes for the shop need the "sharp" image library. It is optional, so npm can skip it silently;
# without it every photo size is sent as the full photo (slow pages, slow zoom). Check it and repair once.
Push-Location $App
& node -e "require('sharp')" 2>$null
if ($LASTEXITCODE -ne 0) {
  Warn 'Image library (sharp) missing - installing it for Windows'
  & $NpmCmd install --no-save --no-audit --no-fund --loglevel=error --os=win32 --cpu=x64 sharp | Out-Null
  & node -e "require('sharp')" 2>$null
}
if ($LASTEXITCODE -eq 0) { Ok 'Image library (sharp) works: photos are sent in the right size' }
else { Warn 'Image library (sharp) does not load: photos are sent full size. Send this window to support.' }
Pop-Location

# ------------------------------------------------------------------ 3. config.env
Step 'Settings (config.env)'
if ((Test-Path $ConfigFile) -and -not $Reconfigure) {
  Ok "Keeping existing $ConfigFile (run with -Reconfigure to enter the settings again)"
  $existing = Get-Content $ConfigFile -Raw
  $m = [regex]::Match($existing, '(?m)^PORT=(\d+)'); if ($m.Success) { $Port = [int]$m.Groups[1].Value }
  $m = [regex]::Match($existing, '(?m)^SMTP_USER=(.+)$'); $AdminMail = if ($m.Success) { $m.Groups[1].Value.Trim() } else { '' }
  # New domain: move PUBLIC_URL (links in emails, WhatsApp, Facebook) from an old address to the new one.
  $m = [regex]::Match($existing, '(?m)^PUBLIC_URL=(.*)$')
  $cur = if ($m.Success) { ($m.Groups[1].Value.Trim() -replace '^https?://', '').TrimEnd('/') } else { '' }
  if ($cur -ne $Domain -and (-not $cur -or $OldDomains -contains $cur)) {
    $updated = if ($m.Success) { [regex]::Replace($existing, '(?m)^PUBLIC_URL=.*$', "PUBLIC_URL=https://$Domain") } else { $existing.TrimEnd() + "`r`nPUBLIC_URL=https://$Domain`r`n" }
    $updated = $updated -replace '(?m)^SMTP_FROM_NAME=Seetaram Hisab\s*$', 'SMTP_FROM_NAME=369numis'
    Write-Utf8 $ConfigFile $updated
    Ok "Website address changed to https://$Domain (was $cur)"
  }
} else {
  # pick a free port (other apps may already use 5310)
  while (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { $Port++ }
  Write-Host '    PostgreSQL connection (press Enter to accept the value in [brackets])'
  $dbHost = Read-Host '    Host [localhost]'; if (-not $dbHost) { $dbHost = 'localhost' }
  $dbPort = Read-Host '    Port [5432]'; if (-not $dbPort) { $dbPort = '5432' }
  $dbName = Read-Host '    Database name [SitaramHisabKhata]'; if (-not $dbName) { $dbName = 'SitaramHisabKhata' }
  $dbUser = Read-Host '    User [postgres]'; if (-not $dbUser) { $dbUser = 'postgres' }
  $dbPass = Plain (Read-Host '    Password' -AsSecureString)
  Write-Host ''
  Write-Host '    Email for sign-in codes and reminders (Gmail). Press Enter to skip - you can fill it later in Admin > Email.'
  $AdminMail = (Read-Host '    Gmail address').Trim()
  $smtpPass = ''
  if ($AdminMail) { $smtpPass = (Plain (Read-Host '    Gmail app password (16 letters)' -AsSecureString)) -replace '\s', '' }
  $bytes = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  $lines = @(
    '# 369numis settings - written by install-server.bat. Keep this file private; it is not in git.',
    "PUBLIC_URL=https://$Domain",
    "PORT=$Port",
    'HOST=127.0.0.1',
    "DB_HOST=$dbHost", "DB_PORT=$dbPort", "DB_NAME=$dbName", "DB_USER=$dbUser", "DB_PASSWORD=$dbPass",
    "DATA_DIR=$Data",
    "SECRET_KEY=$secret"
  )
  if ($AdminMail) { $lines += @('SMTP_HOST=smtp.gmail.com', 'SMTP_PORT=587', 'SMTP_SECURE=false', "SMTP_USER=$AdminMail", "SMTP_PASS=$smtpPass", "SMTP_FROM=$AdminMail", 'SMTP_FROM_NAME=369numis') }
  Write-Utf8 $ConfigFile (($lines -join "`r`n") + "`r`n")
  & icacls $ConfigFile /inheritance:r /grant:r 'Administrators:F' 'SYSTEM:F' | Out-Null
  Ok "Saved $ConfigFile (readable only by Administrators and SYSTEM)"
}
$env:SH_CONFIG = $ConfigFile

# ------------------------------------------------------------------ 4. database
Step 'Database'
Push-Location $App
& $NodeExe src\cli.js check-db
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Fail "Could not set up the database. Fix the DB settings and run again with:  install-server.bat -Reconfigure" }

# ------------------------------------------------------------------ 5. background service
Step 'Starting the app'
$runner = Join-Path $InstallDir 'run-server.cmd'
$log = Join-Path $Data 'logs\server.log'
Write-Utf8 $runner (@(
  '@echo off',
  'rem Keeps 369numis running. Started by the scheduled task "SeetaramHisab".',
  "set SH_CONFIG=$ConfigFile",
  "set NODE_ENV=production",
  "cd /d `"$App`"",
  ':loop',
  "for %%F in (`"$log`") do if %%~zF GTR 10485760 move /y `"$log`" `"$log.old`" >nul",
  "`"$NodeExe`" src\index.js >> `"$log`" 2>&1",
  'timeout /t 5 /nobreak >nul',
  'goto loop'
) -join "`r`n")

$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$runner`""
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

$up = $false
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 2
  try { $r = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -UseBasicParsing -TimeoutSec 3; if ($r.ok) { $up = $true; break } } catch { }
}
if (-not $up) {
  Write-Host '    Last lines of the log:'; Get-Content $log -Tail 15 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "      $_" }
  Fail "The app did not start on port $Port. See $log"
}
Ok "App is running on http://127.0.0.1:$Port (task '$TaskName', starts with Windows)"

# ------------------------------------------------------------------ 6. IIS site + reverse proxy
Step 'IIS'
$feature = Get-WindowsFeature -Name Web-Server -ErrorAction SilentlyContinue
if ($feature -and -not $feature.Installed) { Install-WindowsFeature -Name Web-Server -IncludeManagementTools | Out-Null; Ok 'IIS installed' }
Import-Module WebAdministration

if (-not (Test-Path "$env:windir\System32\inetsrv\rewrite.dll")) {
  $msi = Join-Path $env:TEMP 'rewrite_amd64.msi'
  Download 'https://download.microsoft.com/download/1/2/8/128E2E22-C1B9-44A4-BE2A-5859ED1D4592/rewrite_amd64_en-US.msi' $msi
  Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn /norestart" -Wait | Out-Null
  Ok 'URL Rewrite installed'
} else { Ok 'URL Rewrite found' }

if (-not (Test-Path "$env:ProgramFiles\IIS\Application Request Routing\requestRouter.dll")) {
  $msi = Join-Path $env:TEMP 'requestRouter_amd64.msi'
  Download 'https://download.microsoft.com/download/E/9/8/E9849D6A-020E-47E4-9FD0-A023E99B54EB/requestRouter_amd64.msi' $msi
  Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn /norestart" -Wait | Out-Null
  Ok 'Application Request Routing installed'
} else { Ok 'Application Request Routing found' }

$ps = 'MACHINE/WEBROOT/APPHOST'
Set-WebConfigurationProperty -PSPath $ps -Filter 'system.webServer/proxy' -Name 'enabled' -Value 'True'
Set-WebConfigurationProperty -PSPath $ps -Filter 'system.webServer/proxy' -Name 'preserveHostHeader' -Value 'True'
Set-WebConfigurationProperty -PSPath $ps -Filter 'system.webServer/proxy' -Name 'reverseRewriteHostInResponseHeaders' -Value 'False'
# do not announce the proxy ("X-Powered-By: ARR/3.0") – a security scan reports it as version disclosure
try { Set-WebConfigurationProperty -PSPath $ps -Filter 'system.webServer/proxy' -Name 'arrResponseHeader' -Value 'False' -ErrorAction Stop } catch { }
$sv = Get-WebConfigurationProperty -PSPath $ps -Filter "system.webServer/rewrite/allowedServerVariables/add[@name='HTTP_X_FORWARDED_PROTO']" -Name 'name' -ErrorAction SilentlyContinue
if (-not $sv) { Add-WebConfigurationProperty -PSPath $ps -Filter 'system.webServer/rewrite/allowedServerVariables' -Name '.' -Value @{ name = 'HTTP_X_FORWARDED_PROTO' } }
Ok 'Reverse proxy enabled'

function Write-WebConfig([bool]$https) {
  # With HTTPS, plain-HTTP requests also go to the app (marked X-Forwarded-Proto: http); the app answers with the redirect
  # to https, so even the redirect carries the security headers (CSP, nosniff, frame options) that a scanner checks.
  $httpRule = ''
  if ($https) {
    $httpRule = @"
        <rule name="369numis app (http)" stopProcessing="true">
          <match url="(.*)" />
          <conditions><add input="{HTTPS}" pattern="off" ignoreCase="true" /></conditions>
          <serverVariables><set name="HTTP_X_FORWARDED_PROTO" value="http" /></serverVariables>
          <action type="Rewrite" url="http://127.0.0.1:$Port{UNENCODED_URL}" appendQueryString="false" />
        </rule>

"@
  }
  $proto = if ($https) { 'https' } else { 'http' }
  # IIS 10 (Windows Server 2016 and later) can leave out its "Server: Microsoft-IIS/…" header
  $build = 0; try { $build = [int](Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').CurrentBuildNumber } catch { }
  $iisMajor = 0; try { $iisMajor = [int](Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\InetStp').MajorVersion } catch { }
  $noServer = if ($iisMajor -ge 10 -and $build -ge 14393) { ' removeServerHeader="true"' } else { '' }
  $xml = @"
<?xml version="1.0" encoding="UTF-8"?>
<!-- 369numis: IIS forwards every request to the Node.js app. Written by install-server.bat. -->
<configuration>
  <system.webServer>
    <rewrite>
      <rules>
        <clear />
        <rule name="ACME challenge (SSL renewals)" stopProcessing="true">
          <match url="^\.well-known/acme-challenge/.*" />
          <action type="None" />
        </rule>
$httpRule        <rule name="369numis app" stopProcessing="true">
          <match url="(.*)" />
          <serverVariables><set name="HTTP_X_FORWARDED_PROTO" value="$proto" /></serverVariables>
          <action type="Rewrite" url="http://127.0.0.1:$Port{UNENCODED_URL}" appendQueryString="false" />
        </rule>
      </rules>
    </rewrite>
    <security>
      <requestFiltering allowDoubleEscaping="true"$noServer>
        <requestLimits maxAllowedContentLength="52428800" />
      </requestFiltering>
    </security>
    <httpProtocol>
      <customHeaders>
        <remove name="X-Powered-By" />
      </customHeaders>
    </httpProtocol>
    <httpErrors existingResponse="PassThrough" />
    <urlCompression doStaticCompression="false" doDynamicCompression="false" />
  </system.webServer>
</configuration>
"@
  Write-Utf8 (Join-Path $IisDir 'web.config') $xml
}

function Has-Cert($h) { [bool](Get-WebBinding -Protocol https -ErrorAction SilentlyContinue | Where-Object { $_.bindingInformation -like "*:443:$h" }) }
$hasCert = Has-Cert $Domain
Write-WebConfig $hasCert

if (-not (Test-Path "IIS:\AppPools\$SiteName")) { New-WebAppPool -Name $SiteName | Out-Null }
Set-ItemProperty "IIS:\AppPools\$SiteName" -Name managedRuntimeVersion -Value ''
# keep the site warm: IIS normally stops an idle site after 20 minutes, and the first visitor after that waits for it to start
try {
  Set-ItemProperty "IIS:\AppPools\$SiteName" -Name startMode -Value 'AlwaysRunning'
  Set-ItemProperty "IIS:\AppPools\$SiteName" -Name processModel.idleTimeout -Value ([TimeSpan]::Zero)
  Set-ItemProperty "IIS:\AppPools\$SiteName" -Name recycling.periodicRestart.time -Value ([TimeSpan]::Zero)
  Ok "IIS app pool kept running (no idle stop)"
} catch { Warn "Could not set the IIS app pool to always running: $($_.Exception.Message)" }
$site = Get-Website | Where-Object { $_.Name -eq $SiteName }
if (-not $site) {
  $site = Get-Website | Where-Object { $b = $_.bindings.Collection | ForEach-Object { $_.bindingInformation }; @($Domain) + $OldDomains | Where-Object { $b -like "*:$_" } } | Select-Object -First 1
  if ($site) { Warn "Using the existing IIS site '$($site.Name)'"; Set-ItemProperty "IIS:\Sites\$($site.Name)" -Name physicalPath -Value $IisDir; $SiteName = $site.Name }
  else { $site = New-Website -Name $SiteName -PhysicalPath $IisDir -HostHeader $Domain -Port 80 -ApplicationPool $SiteName; Ok "IIS site '$SiteName' created" }
} else { Set-ItemProperty "IIS:\Sites\$SiteName" -Name physicalPath -Value $IisDir; Ok "IIS site '$SiteName' updated" }
Set-ItemProperty "IIS:\Sites\$SiteName" -Name applicationPool -Value $SiteName
if (-not (Get-WebBinding -Name $SiteName -Protocol http -HostHeader $Domain -ErrorAction SilentlyContinue)) { New-WebBinding -Name $SiteName -Protocol http -Port 80 -HostHeader $Domain; Ok "IIS: added address $Domain" }
# the old address is not used any more: remove it from IIS (http and https) for good
foreach ($h in $OldDomains) {
  if (-not $h -or $h -eq $Domain) { continue }
  $old = @(Get-WebBinding -Name $SiteName -HostHeader $h -ErrorAction SilentlyContinue)
  foreach ($ob in $old) { Remove-WebBinding -Name $SiteName -BindingInformation $ob.bindingInformation -Protocol $ob.protocol -ErrorAction SilentlyContinue }
  if ($old.Count) {
    & netsh http delete sslcert hostnameport="${h}:443" 2>&1 | Out-Null
    Ok "IIS: old address $h removed"
  }
}
$Hosts = @($Domain)
Start-Website -Name $SiteName -ErrorAction SilentlyContinue
$SiteId = (Get-Website -Name $SiteName).id

# WebDAV, if installed, answers PUT / DELETE itself (edit / delete would fail). Turn it off for this site only.
# This is written to applicationHost.config: web.config may not change modules / handlers (locked by default -> error 500.19).
$appcmd = Join-Path $env:windir 'system32\inetsrv\appcmd.exe'
if ((Test-Path $appcmd) -and ((& $appcmd list config -section:system.webServer/globalModules 2>$null) -match 'WebDAVModule')) {
  & $appcmd set config "$SiteName" -section:system.webServer/modules "/-[name='WebDAVModule']" /commit:apphost 2>&1 | Out-Null
  & $appcmd set config "$SiteName" -section:system.webServer/handlers "/-[name='WebDAV']" /commit:apphost 2>&1 | Out-Null
  Ok 'WebDAV turned off for this site (edit / delete reach the app)'
}

foreach ($p in 80, 443) {
  if (-not (Get-NetFirewallRule -DisplayName "369numis $p" -ErrorAction SilentlyContinue) -and -not (Get-NetFirewallRule -DisplayName "Seetaram Hisab $p" -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName "369numis $p" -Direction Inbound -Protocol TCP -LocalPort $p -Action Allow | Out-Null
  }
}
try {
  $r = Invoke-WebRequest -Uri 'http://127.0.0.1/api/health' -Headers @{ Host = $Domain } -UseBasicParsing -TimeoutSec 10 -MaximumRedirection 0
  Ok "IIS forwards to the app (HTTP $($r.StatusCode))"
} catch {
  if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 301) { Ok 'IIS answers (redirects to HTTPS)' }
  else {
    Warn "IIS test request failed: $($_.Exception.Message)"
    Warn "Open http://localhost/api/health on this server in a browser (IIS shows the exact error there), and send a screenshot of it."
  }
}

# ------------------------------------------------------------------ 7. SSL with win-acme
Step 'SSL certificate (win-acme)'
if ($SkipSsl) { Warn 'Skipped (-SkipSsl)' }
else {
  # every address of the site (new domain + old ones) needs its own certificate binding
  $need = @($Hosts | Where-Object { $ForceSsl -or -not (Has-Cert $_) })
  foreach ($h in @($Hosts | Where-Object { $need -notcontains $_ })) { Ok "HTTPS is already set up for $h (win-acme renews it automatically)" }
  if ($need.Count) {
    $wacs = Get-ChildItem -Path $WacsDir -Filter 'wacs.exe' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $wacs) {
      Warn "wacs.exe not found in $WacsDir. Unzip win-acme there (or pass -WacsDir) and run install-server.bat again."
    } else {
      if (-not $AdminMail) { $AdminMail = (Read-Host '    Email for SSL expiry notices').Trim() }
      foreach ($h in $need) {
        Write-Host "    Getting a certificate for $h ..."
        $wargs = @('--source', 'iis', '--siteid', "$SiteId", '--host', $h, '--installation', 'iis', '--installationsiteid', "$SiteId", '--store', 'certificatestore', '--accepttos', '--closeonfinish')
        if ($AdminMail) { $wargs += @('--emailaddress', $AdminMail) }
        Push-Location $wacs.DirectoryName
        & $wacs.FullName @wargs
        Pop-Location
        if (Has-Cert $h) { Ok "Certificate installed for $h" } else { Warn "No HTTPS for $h yet. Check that $h points to this server (DNS A record) and port 80 is open, then run again." }
      }
    }
  }
  $hasCert = Has-Cert $Domain
}
if ($hasCert) { Write-WebConfig $true; Ok 'HTTP now redirects to HTTPS' }

# ------------------------------------------------------------------ done
Step 'Done'
$url = if ($hasCert) { "https://$Domain" } else { "http://$Domain" }
Write-Host ''
Write-Host "  Open $url" -ForegroundColor Green
Write-Host '  The first person to register becomes the admin (Admin menu: logo, name, theme, email).'
Write-Host "  Logs      : $log"
Write-Host "  Settings  : $ConfigFile"
Write-Host "  Backups   : $Data\backups (made every night)"
Write-Host '  To update : get the new files, then run install-server.bat again.'
# TLS 1.0 / 1.1 still on in Windows: point to the one-time hardening script (it changes Windows, so it is not run here)
try {
  $t10 = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols\TLS 1.0\Server' -ErrorAction Stop
  $tlsOld = $t10.Enabled -ne 0
} catch { $tlsOld = $true }
if ($tlsOld) { Write-Host '  HTTPS     : old TLS 1.0 / 1.1 are still allowed. Run harden-tls.bat once (then restart) for SSL Labs grade A.' -ForegroundColor Yellow }
Write-Host ''
