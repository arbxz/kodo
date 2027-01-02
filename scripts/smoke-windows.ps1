# Installs the built Windows installer and checks the app works the way a
# person would use it: it opens, its core answers, the MCP server starts, and
# closing the window stops the core. Run by .github/workflows/release.yml.
# Meant for a throwaway machine: it installs and removes Kodo.
$ErrorActionPreference = "Stop"
$env:KODO_DATA_DIR = Join-Path ([IO.Path]::GetTempPath()) "kodo-smoke"
New-Item -ItemType Directory -Force $env:KODO_DATA_DIR, smoke | Out-Null

$setup = @(Get-ChildItem apps/desktop/src-tauri/target/release/bundle/nsis/*-setup.exe)
if ($setup.Count -ne 1) { throw "expected one installer, found $($setup.Count)" }
$install = Start-Process $setup[0].FullName -ArgumentList "/S" -Wait -PassThru
if ($install.ExitCode) { throw "the installer exited with $($install.ExitCode)" }
$dir = Join-Path $env:LOCALAPPDATA "Kodo"
$exe = Join-Path $dir "kodo-desktop.exe"
if (-not (Test-Path $exe)) { throw "not installed at $exe" }
Write-Host "installed in $dir"

$app = Start-Process $exe -PassThru
$core = $null; $port = $null
foreach ($i in 1..60) {
  Start-Sleep 1
  if ($app.HasExited) { throw "the app stopped with $($app.ExitCode)" }
  $core = Get-CimInstance Win32_Process -Filter "ParentProcessId=$($app.Id) AND Name='node.exe'" | Select-Object -First 1
  if (-not $core) { continue }
  $port = Get-NetTCPConnection -State Listen -OwningProcess $core.ProcessId -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty LocalPort
  if ($port) { break }
}
# Taken before anything can fail, so a broken start is visible too.
Start-Sleep 5
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$shot = New-Object Drawing.Bitmap $area.Width, $area.Height
[Drawing.Graphics]::FromImage($shot).CopyFromScreen($area.Location, [Drawing.Point]::Empty, $area.Size)
$shot.Save((Join-Path (Resolve-Path smoke) "kodo.png"))
Get-ChildItem $env:LOCALAPPDATA/com.arbxz.kodo -Recurse -Filter core.log -ErrorAction SilentlyContinue | Copy-Item -Destination smoke
if (-not $port) { throw "the core never listened" }
$page = Invoke-WebRequest "http://127.0.0.1:$port/" -UseBasicParsing
if ($page.StatusCode -ne 200 -or $page.Content -notmatch "<title>Kodo") { throw "the core did not serve the board" }
Write-Host "the board is served on port $port"

# The window itself shows the board: its web view keeps a connection open for live changes.
$view = $null
foreach ($i in 1..30) {
  $view = Get-NetTCPConnection -State Established -RemotePort $port -ErrorAction SilentlyContinue |
    Where-Object { (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).Name -eq "msedgewebview2" } | Select-Object -First 1
  if ($view) { break }
  Start-Sleep 1
}
if (-not $view) { throw "the window never connected to the board" }
Write-Host "the window is connected to the board"

# The command Kodo records for Claude must start and answer.
$mcp = Get-Content (Join-Path $env:KODO_DATA_DIR "mcp.json") -Raw | ConvertFrom-Json
$hello = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}'
$reply = $hello | & $mcp.command @($mcp.args) 2>$null | Select-Object -First 1
if ($reply -notmatch '"serverInfo"') { throw "the MCP server did not answer: $reply" }
Write-Host "the MCP server answers"

if (-not $app.CloseMainWindow()) { throw "the app has no window to close" }
if (-not $app.WaitForExit(15000)) { throw "the app did not close" }
Start-Sleep 1
if (Get-Process -Id $core.ProcessId -ErrorAction SilentlyContinue) { throw "the core outlived the app" }
Write-Host "closing the window stopped the core"

Start-Process (Join-Path $dir "uninstall.exe") -ArgumentList "/S" -Wait
foreach ($i in 1..20) { if (-not (Test-Path $exe)) { break }; Start-Sleep 1 }
if (Test-Path $exe) { throw "the uninstaller left the app behind" }
Write-Host "uninstalled"
