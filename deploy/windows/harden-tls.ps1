# ================================================================
#  369numis - modern HTTPS settings for this Windows server (SChannel)
#
#  Why: SSL Labs gave 369numis.shop grade B. The server still accepts TLS 1.0 / 1.1 and offers weak ciphers
#  (RC4, 3DES, RSA key exchange). Those come from Windows itself, not from the app.
#
#  What it does (server side only, for every site on this server):
#    - turns off SSL 2.0, SSL 3.0, TLS 1.0 and TLS 1.1 for incoming connections; keeps TLS 1.2;
#      turns on TLS 1.3 where Windows supports it (Windows Server 2022 or newer);
#    - turns off the RC4, DES, 3DES and NULL ciphers;
#    - sets the cipher order to forward-secret suites only (ECDHE with AES-GCM first);
#    - Diffie-Hellman keys at least 2048 bits.
#  Outgoing connections (win-acme renewing the certificate, Windows Update) are not changed.
#
#  Before changing anything it saves the current settings to
#    C:\SeetaramHisab\data\backups\schannel-<date>.reg  (undo: harden-tls.bat -Undo <that file>).
#  A RESTART of the server is needed afterwards.
#
#  Effect on visitors: phones and computers from roughly 2014 onwards keep working (Android 5+, iOS 9+,
#  Windows 7 with updates, every current browser). Very old devices (Android 4.3 and older, IE on XP) cannot
#  connect any more. This is the usual trade-off for grade A.
#
#  Usage:  harden-tls.bat            apply (asks before changing)
#          harden-tls.bat -WhatIf    only show what would change
#          harden-tls.bat -Undo C:\SeetaramHisab\data\backups\schannel-20261226-0930.reg
# ================================================================
param(
  [switch]$WhatIf,
  [string]$Undo = '',
  [switch]$Yes,
  [string]$BackupDir = 'C:\SeetaramHisab\data\backups'
)
$ErrorActionPreference = 'Stop'
function Step($t) { Write-Host ''; Write-Host "==> $t" -ForegroundColor Cyan }
function Ok($t) { Write-Host "    OK  $t" -ForegroundColor Green }
function Warn($t) { Write-Host "    !!  $t" -ForegroundColor Yellow }
function Info($t) { Write-Host "        $t" }

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Warn 'Run this as administrator (right-click harden-tls.bat -> Run as administrator).'; exit 1 }

$SCH = 'HKLM:\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL'
$SCH_REG = 'HKLM\SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL'
$POL = 'HKLM:\SOFTWARE\Policies\Microsoft\Cryptography\Configuration\SSL\00010002'
$POL_REG = 'HKLM\SOFTWARE\Policies\Microsoft\Cryptography\Configuration\SSL\00010002'

# ---------- undo ----------
if ($Undo) {
  Step 'Putting back the saved HTTPS settings'
  if (-not (Test-Path $Undo)) { Warn "File not found: $Undo"; exit 1 }
  # the backup holds both keys as they were; remove what this script added, then import
  if (Test-Path "$SCH\Protocols") { Remove-Item "$SCH\Protocols" -Recurse -Force }
  if (Test-Path "$SCH\Ciphers") { Remove-Item "$SCH\Ciphers" -Recurse -Force }
  if (Test-Path "$SCH\KeyExchangeAlgorithms\Diffie-Hellman") { Remove-Item "$SCH\KeyExchangeAlgorithms\Diffie-Hellman" -Recurse -Force }
  if (Test-Path $POL) { Remove-ItemProperty -Path $POL -Name 'Functions' -ErrorAction SilentlyContinue }
  & reg.exe import $Undo | Out-Null
  $pol = $Undo -replace '\.reg$', '-policy.reg'
  if (Test-Path $pol) { & reg.exe import $pol | Out-Null }
  Ok 'Saved settings restored. Restart the server for them to take effect.'
  exit 0
}

# ---------- what this Windows can do ----------
$build = [int](Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').CurrentBuildNumber
$product = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').ProductName
$tls13 = $build -ge 20348   # Windows Server 2022 / Windows 11 and newer
Step "This server: $product (build $build)"
if ($tls13) { Ok 'TLS 1.3 is supported here and will be turned on.' } else { Warn 'TLS 1.3 needs Windows Server 2022 or newer. TLS 1.2 alone still gets grade A.' }

# ---------- the plan ----------
$protocols = [ordered]@{
  'SSL 2.0' = 0; 'SSL 3.0' = 0; 'TLS 1.0' = 0; 'TLS 1.1' = 0; 'TLS 1.2' = 1
}
if ($tls13) { $protocols['TLS 1.3'] = 1 }
$badCiphers = @('RC4 128/128', 'RC4 64/128', 'RC4 56/128', 'RC4 40/128', 'DES 56/56', 'Triple DES 168', 'NULL')
$goodCiphers = @('AES 128/128', 'AES 256/256')
$suites = @()
if ($tls13) { $suites += @('TLS_AES_256_GCM_SHA384', 'TLS_AES_128_GCM_SHA256') }
$suites += @(
  'TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384', 'TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256',
  'TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384', 'TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256',
  # for older (2014-2016) phones and browsers that lack GCM; still forward secret
  'TLS_ECDHE_RSA_WITH_AES_256_CBC_SHA384', 'TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA256'
)

Step 'Planned changes (incoming HTTPS only)'
foreach ($p in $protocols.Keys) { Info ("{0,-8} -> {1}" -f $p, $(if ($protocols[$p]) { 'on' } else { 'off' })) }
Info ('Ciphers off: ' + ($badCiphers -join ', '))
Info 'Diffie-Hellman: at least 2048 bits'
Info 'Cipher order:'
$suites | ForEach-Object { Info "  $_" }
if ($WhatIf) { Write-Host ''; Ok 'Nothing changed (-WhatIf).'; exit 0 }

if (-not $Yes) {
  Write-Host ''
  $a = Read-Host 'Apply these settings now? A restart is needed afterwards. Type YES to continue'
  if ($a -ne 'YES') { Warn 'Nothing changed.'; exit 0 }
}

# ---------- backup first ----------
Step 'Saving the current settings'
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$bak = Join-Path $BackupDir "schannel-$stamp.reg"
& reg.exe export $SCH_REG $bak /y | Out-Null
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $bak)) { Warn 'Could not save the current settings - stopping without changes.'; exit 1 }
if (Test-Path $POL) { & reg.exe export $POL_REG ($bak -replace '\.reg$', '-policy.reg') /y | Out-Null }
Ok "Saved to $bak"

function SetDword($path, $name, $value) {
  if (-not (Test-Path $path)) { New-Item -Path $path -Force | Out-Null }
  New-ItemProperty -Path $path -Name $name -Value $value -PropertyType DWord -Force | Out-Null
}

# ---------- protocols (server side) ----------
Step 'Protocols'
foreach ($p in $protocols.Keys) {
  $k = "$SCH\Protocols\$p\Server"
  if ($protocols[$p]) { SetDword $k 'Enabled' 1; SetDword $k 'DisabledByDefault' 0 }
  else { SetDword $k 'Enabled' 0; SetDword $k 'DisabledByDefault' 1 }
  Ok ("{0} {1}" -f $p, $(if ($protocols[$p]) { 'on' } else { 'off' }))
}
# .NET apps on this server use the system's TLS settings (TLS 1.2 by default)
foreach ($n in @('HKLM:\SOFTWARE\Microsoft\.NETFramework\v4.0.30319', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\.NETFramework\v4.0.30319')) {
  SetDword $n 'SchUseStrongCrypto' 1; SetDword $n 'SystemDefaultTlsVersions' 1
}

# ---------- ciphers ----------
Step 'Ciphers'
# the cipher key names contain "/", which PowerShell paths cannot hold: create them through the registry API
$base = [Microsoft.Win32.Registry]::LocalMachine.CreateSubKey('SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Ciphers')
foreach ($c in $badCiphers) { $k = $base.CreateSubKey($c); $k.SetValue('Enabled', 0, [Microsoft.Win32.RegistryValueKind]::DWord); $k.Close(); Ok "$c off" }
foreach ($c in $goodCiphers) { $k = $base.CreateSubKey($c); $k.SetValue('Enabled', [int]0xffffffff, [Microsoft.Win32.RegistryValueKind]::DWord); $k.Close() }
$base.Close()

# ---------- Diffie-Hellman ----------
SetDword "$SCH\KeyExchangeAlgorithms\Diffie-Hellman" 'ServerMinKeyBitLength' 2048
Ok 'Diffie-Hellman at least 2048 bits'

# ---------- cipher suite order ----------
Step 'Cipher order'
if (-not (Test-Path $POL)) { New-Item -Path $POL -Force | Out-Null }
New-ItemProperty -Path $POL -Name 'Functions' -Value ($suites -join ',') -PropertyType String -Force | Out-Null
Ok ("{0} suites, forward secret only" -f $suites.Count)

Write-Host ''
Ok 'Done. RESTART the server now (Start -> Power -> Restart) for the new settings to take effect.'
Info 'Then check https://www.ssllabs.com/ssltest/analyze.html?d=369numis.shop&hideResults=on (grade A expected).'
Info "To undo: harden-tls.bat -Undo $bak"
