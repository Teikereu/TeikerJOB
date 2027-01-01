# Generates TeikerJOB app icons with System.Drawing
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$iconsDir = Join-Path $root "www\icons"
New-Item -ItemType Directory -Force -Path $iconsDir | Out-Null

function New-Icon([int]$size, [string]$path, [bool]$maskable = $false) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $rect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)

    # background gradient
    $c1 = [System.Drawing.Color]::FromArgb(255, 255, 176, 32)
    $c2 = [System.Drawing.Color]::FromArgb(255, 255, 122, 0)
    $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $c1, $c2, 45.0)
    $g.FillRectangle($brush, $rect)

    if (-not $maskable) {
        # rounded corners: dark corners outside radius
        $dark = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 14, 17, 22))
        $r = [int]($size * 0.22)
        $path2 = New-Object System.Drawing.Drawing2D.GraphicsPath
        $path2.AddArc(0, 0, $r * 2, $r * 2, 180, 90)
        $path2.AddArc($size - $r * 2 - 1, 0, $r * 2, $r * 2, 270, 90)
        $path2.AddArc($size - $r * 2 - 1, $size - $r * 2 - 1, $r * 2, $r * 2, 0, 90)
        $path2.AddArc(0, $size - $r * 2 - 1, $r * 2, $r * 2, 90, 90)
        $path2.CloseFigure()
        $region = New-Object System.Drawing.Region($path2)
        $g.SetClip($region, [System.Drawing.Drawing2D.CombineMode]::Exclude)
        $g.FillRectangle($dark, $rect)
        $g.ResetClip()
    }

    # subtle dark inner circle for contrast
    $pad = if ($maskable) { [int]($size * 0.20) } else { [int]($size * 0.14) }
    $innerSize = $size - 2 * $pad
    $inner = [System.Drawing.Rectangle]::new($pad, $pad, $innerSize, $innerSize)
    $darkBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(38, 20, 14, 0))
    $g.FillEllipse($darkBrush, $inner)

    # letter "T" + dot accent
    $fontSize = if ($maskable) { $size * 0.42 } else { $size * 0.50 }
    $font = New-Object System.Drawing.Font("Segoe UI", [single]$fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $textRect = New-Object System.Drawing.RectangleF(0, [single](-$size * 0.02), [single]$size, [single]$size)
    $ink = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 28, 19, 0))
    $g.DrawString("T", $font, $ink, $textRect, $sf)

    # small "job" dot (green check circle) at bottom-right of the letter
    $dotR = [int]($size * 0.085)
    $dotX = [int]($size * 0.68)
    $dotY = [int]($size * 0.64)
    $work = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 52, 211, 153))
    $g.FillEllipse($work, $dotX - $dotR, $dotY - $dotR, $dotR * 2, $dotR * 2)
    $ring = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 28, 19, 0), [single]([Math]::Max(1, $size * 0.012)))
    $g.DrawEllipse($ring, $dotX - $dotR, $dotY - $dotR, $dotR * 2, $dotR * 2)

    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}

New-Icon 192 (Join-Path $iconsDir "icon-192.png")
New-Icon 512 (Join-Path $iconsDir "icon-512.png")
New-Icon 512 (Join-Path $iconsDir "icon-maskable-512.png") $true

# Android mipmap icons (added later by cap add android)
$res = Join-Path $root "android\app\src\main\res"
if (Test-Path $res) {
    $map = @{ "mipmap-mdpi" = 48; "mipmap-hdpi" = 72; "mipmap-xhdpi" = 96; "mipmap-xxhdpi" = 144; "mipmap-xxxhdpi" = 192 }
    foreach ($k in $map.Keys) {
        $dir = Join-Path $res $k
        if (Test-Path $dir) {
            New-Icon $map[$k] (Join-Path $dir "ic_launcher.png")
            New-Icon $map[$k] (Join-Path $dir "ic_launcher_round.png")
            New-Icon $map[$k] (Join-Path $dir "ic_launcher_foreground.png")
        }
    }
    Write-Output "mipmap icons updated"
}
Write-Output "icons done"
