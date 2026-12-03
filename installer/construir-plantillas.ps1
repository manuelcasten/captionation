# Regenera TODAS las plantillas .mogrt (subtitulos + animaciones). After Effects debe estar cerrado: se abre, exporta con su ventana activa y se cierra.
param([switch]$SoloAnim, [switch]$SoloSubs, [switch]$Faltan)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$tpl = Join-Path $root 'panel\templates'; $jsx = Join-Path $root 'panel\jsx'
Copy-Item (Join-Path $root 'after-effects\Crear plantilla Subtitulos Bold.jsx') (Join-Path $jsx 'plantilla_ae.jsx') -Force
if (Get-Process AfterFX -ErrorAction SilentlyContinue) { throw 'Cierra After Effects primero.' }
$ae = Get-Item 'C:\Program Files\Adobe\Adobe After Effects 2026\Support Files\AfterFX.exe'
$f = { param($p) $p -replace '\\', '/' }
$res = Join-Path $tpl 'sb_resultado.txt'; $fin = Join-Path $env:TEMP 'sb_anim_fin.txt'
Remove-Item $res, $fin -ErrorAction SilentlyContinue
$w = 'app.beginSuppressDialogs(); $.global.SB_SKIP = ' + $(if ($Faltan) { 'true' } else { 'false' }) + ';' + "`r`n" + '$.global.SB_OUTDIR = "' + (& $f $tpl) + '";' + "`r`n"
if (-not $SoloAnim) { $w += '$.global.SB_AUTO = true; $.global.SB_QUIT = false; $.evalFile(new File("' + (& $f (Join-Path $root 'after-effects\Crear plantilla Subtitulos Bold.jsx')) + '"));' + "`r`n" }
$w += '$.global.SB_AUTO = false; try { app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); } catch (e) {} app.newProject();' + "`r`n" +
 '$.global.SB_DIR = "' + (& $f $jsx) + '"; $.evalFile(new File($.global.SB_DIR + "/host.jsx")); $.evalFile(new File($.global.SB_DIR + "/host_ae.jsx"));' + "`r`n" +
 '$.evalFile(new File("' + (& $f (Join-Path $root 'after-effects\Crear plantillas animaciones.jsx')) + '"));' + "`r`n" +
 '$.global.SB_OUTDIR = "' + (& $f (Join-Path $tpl 'anim')) + '"; ' + $(if ($SoloSubs) { '' } else { 'try { pa_all(); } catch (e) { PA_LOG.push("ERR " + pa_err(e)); }' }) + "`r`n" +
 'var ff = new File("' + (& $f $fin) + '"); ff.encoding = "UTF-8"; ff.open("w"); ff.write(PA_LOG.join("\n")); ff.close(); app.endSuppressDialogs(false);'
$wr = Join-Path $env:TEMP 'sb_auto2.jsx'; [IO.File]::WriteAllText($wr, $w, [Text.Encoding]::ASCII)
Start-Process $ae.FullName | Out-Null
$lim = (Get-Date).AddMinutes(4)
do { Start-Sleep 3; $p = Get-Process AfterFX -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -match 'After Effects' } | Select-Object -First 1 } while (-not $p -and (Get-Date) -lt $lim)
if (-not $p) { throw 'After Effects no abrio.' }
Start-Sleep 8
$sh = New-Object -ComObject WScript.Shell
$null = $sh.AppActivate($p.Id)
& $ae.FullName -s ('$.evalFile(new File("' + (& $f $wr) + '"))')
$lim = (Get-Date).AddMinutes(30)
while (-not (Test-Path $fin) -and (Get-Date) -lt $lim) { $null = $sh.AppActivate($p.Id); Start-Sleep 3 }
if (Test-Path $res) { Get-Content $res; Remove-Item $res }
if (Test-Path $fin) { Get-Content $fin -Encoding UTF8 } else { Write-Host 'SIN TERMINAR' }
Get-Process AfterFX -ErrorAction SilentlyContinue | ForEach-Object { $null = $_.CloseMainWindow() }
Start-Sleep 6
Get-Process AfterFX -ErrorAction SilentlyContinue | Stop-Process -Force
Get-ChildItem $tpl -Recurse -Filter *.mogrt | Measure-Object Length -Sum | ForEach-Object { "{0} plantillas, {1:N1} MB" -f $_.Count, ($_.Sum / 1MB) }
