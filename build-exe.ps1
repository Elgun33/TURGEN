# TÜRGEN — Windows exe ve kurulum dosyası oluşturma betiği
# Kullanım: build-exe.bat dosyasına çift tıklayın (veya PowerShell'de .\build-exe.ps1)
# İlk çalıştırmada eksik araçları (Node.js, Rust, C++ derleme araçları) winget ile kurar.

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# Windows'ta yol 260 karakteri aşınca Rust bağlayıcısı (LNK1104) dosyaları açamaz; proje kısa bir yolda olmalı.
if ($PSScriptRoot.Length -gt 60) {
  Write-Host "Proje klasörünün yolu çok uzun ($($PSScriptRoot.Length) karakter):" -ForegroundColor Yellow
  Write-Host "  $PSScriptRoot"
  Write-Host 'TURGEN klasörünü kısa bir yere taşıyın (ör. C:\TURGEN) ve build-exe.bat''ı oradan çalıştırın.' -ForegroundColor Yellow
  exit 1
}

function Baslik($m) { Write-Host "`n=== $m ===" -ForegroundColor Cyan }
function Var($cmd) { return [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }

$kuruldu = $false

Baslik 'Gerekli araçlar denetleniyor'
if (-not (Var 'winget')) {
  Write-Host 'winget bulunamadı. Microsoft Store''dan "Uygulama Yükleyicisi"ni (App Installer) kurun ya da araçları KURULUM.md''deki bağlantılardan elle kurun.' -ForegroundColor Yellow
}

if (-not (Var 'node')) {
  Write-Host 'Node.js kuruluyor…'
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  $kuruldu = $true
} else { Write-Host ("Node.js: " + (node -v)) }

if (-not (Var 'cargo')) {
  Write-Host 'Rust kuruluyor…'
  winget install --id Rustlang.Rustup -e --accept-source-agreements --accept-package-agreements
  $kuruldu = $true
} else { Write-Host ("Rust: " + (cargo --version)) }

$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$msvc = $null
if (Test-Path $vswhere) {
  $msvc = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
}
if (-not $msvc) {
  Write-Host 'Microsoft C++ derleme araçları kuruluyor (birkaç dakika sürebilir)…'
  winget install --id Microsoft.VisualStudio.2022.BuildTools -e --accept-source-agreements --accept-package-agreements `
    --override '--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended'
  $kuruldu = $true
} else { Write-Host "C++ derleme araçları: $msvc" }

if ($kuruldu) {
  Write-Host "`nEksik araçlar kuruldu. Bu pencereyi kapatıp build-exe.bat'ı yeniden çalıştırın." -ForegroundColor Green
  Write-Host 'Gerekirse bilgisayarı yeniden başlatın.'
  exit 0
}

if (Var 'rustup') { rustup default stable-msvc | Out-Null }

Baslik 'Paketler indiriliyor (npm install)'
npm install
if ($LASTEXITCODE -ne 0) { throw 'npm install başarısız oldu.' }

Baslik 'Testler çalıştırılıyor'
npm test
if ($LASTEXITCODE -ne 0) { throw 'Testler geçmedi; exe oluşturulmadı.' }

Baslik 'Exe oluşturuluyor (ilk seferde 5-10 dakika sürebilir)'
npx tauri build
if ($LASTEXITCODE -ne 0) { throw 'Exe oluşturulamadı.' }

$exe = Join-Path $PSScriptRoot 'src-tauri\target\release\turgen.exe'
$kurulum = Get-ChildItem (Join-Path $PSScriptRoot 'src-tauri\target\release\bundle\nsis') -Filter '*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1

Baslik 'Hazır'
Write-Host "Doğrudan çalışan program : $exe" -ForegroundColor Green
if ($kurulum) { Write-Host "Öğrencilere dağıtılacak kurulum dosyası: $($kurulum.FullName)" -ForegroundColor Green }
Start-Process explorer.exe (Split-Path $exe)
