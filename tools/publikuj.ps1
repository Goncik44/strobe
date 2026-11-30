# Jednorazowo: logowanie do GitHuba, publiczne repo, klucz podpisu APK i start budowania.
# Uruchom sam: powershell -ExecutionPolicy Bypass -File tools\publikuj.ps1
Set-Location (Split-Path $PSScriptRoot)
$gh = 'C:\Program Files\GitHub CLI\gh.exe'
function Test-Ok($co) { if ($LASTEXITCODE -ne 0) { Write-Host "STOP: nie udalo sie: $co" -ForegroundColor Red; exit 1 } }

& $gh auth status
if ($LASTEXITCODE -ne 0) { & $gh auth login -h github.com -p https -w -s workflow; Test-Ok 'logowanie' }
& $gh auth setup-git; Test-Ok 'konfiguracja gita'
$konto = & $gh api user --jq .login; Test-Ok 'odczyt konta'
if ($konto -ne 'Goncik44') { Write-Host "STOP: zalogowane konto to $konto, a mialo byc Goncik44." -ForegroundColor Red; exit 1 }

git remote get-url origin | Out-Null
if ($LASTEXITCODE -ne 0) { & $gh repo create strobe --public --source . --remote origin; Test-Ok 'tworzenie repo' }
git push -u origin HEAD; Test-Ok 'wysylanie kodu'

# Klucz podpisu APK: powstaje raz, kopia zostaje u Ciebie. Bez niego nie zaktualizujesz aplikacji na telefonie.
$dir = Join-Path $HOME 'strobe-klucz'
$store = Join-Path $dir 'strobe.keystore'
$passFile = Join-Path $dir 'haslo.txt'
if (-not (Test-Path $store)) {
  New-Item -ItemType Directory -Force $dir | Out-Null
  $keytool = (Get-ChildItem 'C:\Program Files\Microsoft\jdk-*\bin\keytool.exe' | Select-Object -First 1).FullName
  if (-not $keytool) { $keytool = 'keytool' }
  $bytes = New-Object byte[] 24
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $pass = [Convert]::ToBase64String($bytes) -replace '[+/=]', 'x'
  & $keytool -genkeypair -keystore $store -alias strobe -keyalg RSA -keysize 2048 -validity 10000 -storepass $pass -keypass $pass -dname 'CN=STROBE'
  Test-Ok 'tworzenie klucza'
  Set-Content -Path $passFile -Value $pass -Encoding ascii
}
$pass = (Get-Content $passFile -Raw).Trim()
& $gh secret set KEYSTORE_B64 --body ([Convert]::ToBase64String([IO.File]::ReadAllBytes($store))); Test-Ok 'zapis klucza'
& $gh secret set KEYSTORE_PASSWORD --body $pass; Test-Ok 'zapis hasla'

& $gh workflow run release.yml; Test-Ok 'start budowania'
Write-Host "`nGotowe. Budowanie trwa kilka minut: https://github.com/$konto/strobe/actions" -ForegroundColor Green
Write-Host "Zachowaj folder $dir (klucz do aktualizacji APK) i nikomu go nie wysylaj."
