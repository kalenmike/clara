# Clara installer for Windows.
#
#   irm __CLARA_REGISTRY_URL__/install.ps1 | iex
#
# Reads the signed installer projection from core/install.json, verifies it when
# an Ed25519-capable openssl is available, checks the archive checksum, and
# installs the `clara` command.

param(
  [switch]$Desktop,
  [switch]$NoDesktop
)

$ErrorActionPreference = 'Stop'

$BaseUrl = if ($env:CLARA_REGISTRY_URL) { $env:CLARA_REGISTRY_URL } else { '__CLARA_REGISTRY_URL__' }
$BaseUrl = $BaseUrl.TrimEnd('/')
$PublicKey = '__CLARA_RELEASE_PUBLIC_KEY__'
$BinDir = if ($env:CLARA_BIN_DIR) { $env:CLARA_BIN_DIR } else { Join-Path $env:LOCALAPPDATA 'Clara\bin' }
$DataDir = if ($env:CLARA_DATA_DIR) { $env:CLARA_DATA_DIR } else { Join-Path $env:LOCALAPPDATA 'Clara\data' }
$ConfigDir = if ($env:CLARA_CONFIG_DIR) {
  $env:CLARA_CONFIG_DIR
} else {
  $configHome = if ($env:XDG_CONFIG_HOME) { $env:XDG_CONFIG_HOME } else { Join-Path $env:USERPROFILE '.config' }
  Join-Path $configHome 'clara'
}
$RequestedVersion = $env:CLARA_VERSION

$isArm = $env:PROCESSOR_ARCHITECTURE -eq 'ARM64'
$platform = if ($isArm) { 'win32-arm64' } else { 'win32-x64' }

$installDesktop = -not $NoDesktop
if ($Desktop) { $installDesktop = $true }
if ($env:CLARA_NO_DESKTOP -eq '1') { $installDesktop = $false }

$tmp = Join-Path $env:TEMP ("clara-install-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

function Assert-Signature([string]$projectionPath, [string]$signaturePath) {
  # The compiled key is base64; the template placeholder contains underscores.
  # Do not compare against the placeholder literal: rendering replaces it too.
  if (-not $PublicKey -or $PublicKey -match '_') {
    if ($env:CLARA_REQUIRE_SIGNATURE -eq '1') { throw 'This installer was not built with a release public key.' }
    Write-Warning 'This installer was not built with a release public key; verifying the checksum only.'
    return
  }
  $openssl = Get-Command openssl -ErrorAction SilentlyContinue
  if (-not $openssl) {
    if ($env:CLARA_REQUIRE_SIGNATURE -eq '1') { throw 'Clara needs an Ed25519-capable openssl to verify this release.' }
    Write-Warning 'No openssl found; verifying the archive checksum only.'
    return
  }
  $versionLine = (& $openssl.Source version 2>$null) -join ' '
  if ($versionLine -match 'LibreSSL') {
    Write-Warning 'LibreSSL cannot verify Ed25519 signatures; verifying the archive checksum only.'
    return
  }
  $pem = Join-Path $tmp 'public.pem'
  $pemBody = ($PublicKey.ToCharArray() | ForEach-Object { $_ }) -join ''
  $wrapped = [regex]::Replace($pemBody, '(.{64})', "`$1`n")
  "-----BEGIN PUBLIC KEY-----`n$wrapped`n-----END PUBLIC KEY-----" | Set-Content -NoNewline $pem
  $sig = Join-Path $tmp 'install.sig'
  [IO.File]::WriteAllBytes($sig, [Convert]::FromBase64String((Get-Content -Raw $signaturePath).Trim()))
  & $openssl.Source pkeyutl -verify -pubin -inkey $pem -rawin -in $projectionPath -sigfile $sig 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'The installer signature did not match.' }
  Write-Host 'Verified the installer signature.'
}

try {
  Write-Host "Clara installer for $platform"
  $projectionPath = Join-Path $tmp 'install.json'
  $signaturePath = Join-Path $tmp 'install.json.sig'
  Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/core/install.json" -OutFile $projectionPath
  Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/core/install.json.sig" -OutFile $signaturePath
  Assert-Signature $projectionPath $signaturePath

  $install = Get-Content -Raw $projectionPath | ConvertFrom-Json
  if (-not $install.version) { throw 'The installer projection has no version.' }
  if ($RequestedVersion -and $RequestedVersion -ne $install.version) {
    throw "The official registry only publishes Clara $($install.version), not $RequestedVersion."
  }
  $artifact = $install.artifacts.$platform
  if (-not $artifact) { throw "The installer has no build for $platform." }

  Write-Host "Downloading Clara $($install.version)"
  $archive = Join-Path $tmp 'clara.zip'
  Invoke-WebRequest -UseBasicParsing -Uri $artifact.url -OutFile $archive

  $actual = (Get-FileHash -Algorithm SHA256 -Path $archive).Hash.ToLowerInvariant()
  if ($actual -ne $artifact.sha256.ToLowerInvariant()) {
    throw 'The download checksum did not match.'
  }

  $unpack = Join-Path $tmp 'unpack'
  New-Item -ItemType Directory -Force -Path $unpack | Out-Null
  Expand-Archive -LiteralPath $archive -DestinationPath $unpack -Force
  $binary = Join-Path $unpack 'clara.exe'
  $versionLine = (& $binary --version) -join ' '
  if ($LASTEXITCODE -ne 0) { throw 'The downloaded Clara binary could not run on this machine.' }
  $version = ($versionLine -split '\s+')[0]
  if (-not $version) { $version = $install.version }
  if ($RequestedVersion -and $RequestedVersion -ne $version) {
    throw "The release contains Clara $version, not $RequestedVersion."
  }

  $root = Join-Path $DataDir "versions\$version"
  New-Item -ItemType Directory -Force -Path $root | Out-Null
  Copy-Item -Force -Path $binary -Destination (Join-Path $root 'clara.exe')

  New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
  $target = Join-Path $BinDir 'clara.exe'
  Copy-Item -Force -Path (Join-Path $root 'clara.exe') -Destination $target

  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if ($userPath -notlike "*$BinDir*") {
    [Environment]::SetEnvironmentVariable('Path', "$userPath;$BinDir", 'User')
    Write-Host "Added $BinDir to your user PATH. Open a new terminal."
  }

  $infoPath = Join-Path $ConfigDir 'install.json'
  $previous = $null
  if (Test-Path -LiteralPath $infoPath) {
    try {
      $existing = Get-Content -Raw -LiteralPath $infoPath | ConvertFrom-Json
      $existingVersion = [string]$existing.version
      if (
        $existingVersion -and
        $existingVersion -ne $version -and
        (Test-Path -LiteralPath (Join-Path $DataDir "versions\$existingVersion\clara.exe"))
      ) {
        $previous = $existingVersion
      }
    } catch {
      $previous = $null
    }
  }
  $info = [ordered]@{
    schemaVersion = 1
    version = $version
    channel = 'stable'
    installedAt = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
    source = [string]$artifact.url
  }
  if ($previous) { $info.previous = $previous }
  New-Item -ItemType Directory -Force -Path $ConfigDir | Out-Null
  [IO.File]::WriteAllText(
    $infoPath,
    (($info | ConvertTo-Json) + "`n"),
    (New-Object System.Text.UTF8Encoding($false))
  )

  Write-Host "Installed Clara $version to $root"

  if ($installDesktop) {
    Write-Host 'Installing the Clara desktop app'
    & $target interfaces desktop install --optional
    if ($LASTEXITCODE -ne 0) {
      Write-Warning 'The desktop app was not installed. Run `clara interfaces desktop install` later.'
    }
  }

  Write-Host 'Run: clara setup'
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
