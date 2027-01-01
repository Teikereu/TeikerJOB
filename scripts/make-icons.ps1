# Generates TeikerJOB icons (PWA + Android mipmaps) from the source image.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\make-icons.ps1
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$srcPath = Join-Path $root "scripts\icon-source.jpg"
if (-not (Test-Path $srcPath)) { $srcPath = Join-Path (Split-Path -Parent $root) "teikerjob-icon-v2.jpg" }
$srcImg = [System.Drawing.Image]::FromFile($srcPath)

function New-IconPng([System.Drawing.Image]$source, [int]$size, [string]$path, [string]$mask = "rounded") {
    $bmp = [System.Drawing.Bitmap]::new($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    if ($mask -ne "none") {
        $r = if ($mask -eq "circle") { $size / 2.0 } else { $size * 0.22 }
        $clip = [System.Drawing.Drawing2D.GraphicsPath]::new()
        if ($mask -eq "circle") {
            $clip.AddEllipse(0, 0, $size - 1, $size - 1)
        } else {
            $d = [single]($r * 2)
            $clip.AddArc(0, 0, $d, $d, 180, 90)
            $clip.AddArc($size - $d - 1, 0, $d, $d, 270, 90)
            $clip.AddArc($size - $d - 1, $size - $d - 1, $d, $d, 0, 90)
            $clip.AddArc(0, $size - $d - 1, $d, $d, 90, 90)
            $clip.CloseFigure()
        }
        $g.SetClip($clip)
        $g.DrawImage($source, 0, 0, $size, $size)
        $g.ResetClip()
    } else {
        $g.DrawImage($source, 0, 0, $size, $size)
    }

    $g.Dispose()
    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}

# --- PWA icons ---
$iconsDir = Join-Path $root "www\icons"
New-Item -ItemType Directory -Force -Path $iconsDir | Out-Null
New-IconPng $srcImg 192 (Join-Path $iconsDir "icon-192.png") "rounded"
New-IconPng $srcImg 512 (Join-Path $iconsDir "icon-512.png") "rounded"
New-IconPng $srcImg 512 (Join-Path $iconsDir "icon-maskable-512.png") "none"
Write-Output "PWA icons done"

# --- Android mipmaps ---
$res = Join-Path $root "android\app\src\main\res"
if (Test-Path $res) {
    $legacy = @{ "mipmap-mdpi" = 48; "mipmap-hdpi" = 72; "mipmap-xhdpi" = 96; "mipmap-xxhdpi" = 144; "mipmap-xxxhdpi" = 192 }
    foreach ($k in $legacy.Keys) {
        $dir = Join-Path $res $k
        if (-not (Test-Path $dir)) { continue }
        New-IconPng $srcImg $legacy[$k] (Join-Path $dir "ic_launcher.png") "rounded"
        New-IconPng $srcImg $legacy[$k] (Join-Path $dir "ic_launcher_round.png") "circle"
    }
    # Adaptive foreground: 108dp canvas, full-bleed source (dark margins = safe zone)
    $fg = @{ "mipmap-mdpi" = 108; "mipmap-hdpi" = 162; "mipmap-xhdpi" = 216; "mipmap-xxhdpi" = 324; "mipmap-xxxhdpi" = 432 }
    foreach ($k in $fg.Keys) {
        $dir = Join-Path $res $k
        if (-not (Test-Path $dir)) { continue }
        New-IconPng $srcImg $fg[$k] (Join-Path $dir "ic_launcher_foreground.png") "none"
    }
    # Background layer colour matching the source image dark background
    $bgXml = @"
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#11151C</color>
</resources>
"@
    Set-Content -Path (Join-Path $res "values\ic_launcher_background.xml") -Value $bgXml -Encoding UTF8
    Write-Output "Android mipmaps done"
}
$srcImg.Dispose()
