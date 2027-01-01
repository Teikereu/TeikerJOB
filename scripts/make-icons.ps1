# Draws the "Сменка" logo (vector-style, supersampled) and exports PWA + Android icons.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\make-icons.ps1
Add-Type -AssemblyName System.Drawing

function New-RoundedPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
    $p = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $d = $r * 2
    $p.AddArc($x, $y, $d, $d, 180, 90)
    $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}

function New-LogoBitmap([int]$S, [string]$mask = 'rounded', [double]$contentScale = 1.0) {
    $big = $S * 4
    $k = $big / 1024.0

    $bmp = [System.Drawing.Bitmap]::new($big, $big, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    # --- background gradient ---
    $bgRect = [System.Drawing.RectangleF]::new(0, 0, $big, $big)
    $bgBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new($bgRect, [System.Drawing.Color]::FromArgb(255, 38, 28, 92), [System.Drawing.Color]::FromArgb(255, 8, 6, 20), 135.0)

    $clip = $null
    if ($mask -eq 'rounded') {
        $r = 232 * $k
        $clip = New-RoundedPath 0 0 $big $big $r
    } elseif ($mask -eq 'circle') {
        $clip = [System.Drawing.Drawing2D.GraphicsPath]::new()
        $clip.AddEllipse(0, 0, $big - 1, $big - 1)
    }
    if ($null -ne $clip) { $g.SetClip($clip) }
    $g.FillRectangle($bgBrush, $bgRect)

    # warm glow behind the dial
    $glowPath = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $gx = 512 * $k; $gy = 500 * $k; $gr = 470 * $k
    $glowPath.AddEllipse($gx - $gr, $gy - $gr, $gr * 2, $gr * 2)
    $pgb = [System.Drawing.Drawing2D.PathGradientBrush]::new($glowPath)
    $pgb.CenterPoint = [System.Drawing.PointF]::new($gx, $gy)
    $pgb.CenterColor = [System.Drawing.Color]::FromArgb(135, 139, 92, 246)
    $pgb.SurroundColors = [System.Drawing.Color[]]@([System.Drawing.Color]::FromArgb(0, 139, 92, 246))
    $g.FillPath($pgb, $glowPath)

    # --- content scaled around the centre ---
    $g.TranslateTransform([single]($big / 2.0), [single]($big / 2.0))
    $g.ScaleTransform([single]$contentScale, [single]$contentScale)
    $g.TranslateTransform([single](-$big / 2.0), [single](-$big / 2.0))

    # dial tick marks (12 ticks)
    $tickPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(50, 255, 255, 255), [single](9 * $k))
    $tickPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $tickPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    for ($i = 0; $i -lt 12; $i++) {
        $ang = $i * 30.0 * [Math]::PI / 180.0
        $x1 = 512 + [Math]::Cos($ang) * 392
        $y1 = 512 + [Math]::Sin($ang) * 392
        $x2 = 512 + [Math]::Cos($ang) * 434
        $y2 = 512 + [Math]::Sin($ang) * 434
        $g.DrawLine($tickPen, [single]($x1 * $k), [single]($y1 * $k), [single]($x2 * $k), [single]($y2 * $k))
    }

    # main "C" ring (open on the right, like a shift dial)
    $ringRect = [System.Drawing.RectangleF]::new([single]((512 - 250) * $k), [single]((512 - 250) * $k), [single](500 * $k), [single](500 * $k))
    $ringBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new($ringRect, [System.Drawing.Color]::FromArgb(255, 226, 208, 255), [System.Drawing.Color]::FromArgb(255, 124, 58, 237), 45.0)
    $ringPen = [System.Drawing.Pen]::new($ringBrush, [single](78 * $k))
    $ringPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $ringPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $g.DrawArc($ringPen, $ringRect, 34.0, 292.0)

    # check mark (white, round caps)
    $pts = [System.Drawing.PointF[]]@(
        [System.Drawing.PointF]::new([single](388 * $k), [single](520 * $k)),
        [System.Drawing.PointF]::new([single](476 * $k), [single](608 * $k)),
        [System.Drawing.PointF]::new([single](650 * $k), [single](416 * $k))
    )
    $shadowPts = [System.Drawing.PointF[]]@(
        [System.Drawing.PointF]::new([single](388 * $k), [single]((520 + 10) * $k)),
        [System.Drawing.PointF]::new([single](476 * $k), [single]((608 + 10) * $k)),
        [System.Drawing.PointF]::new([single](650 * $k), [single]((416 + 10) * $k))
    )
    $shadowPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(70, 0, 0, 0), [single](68 * $k))
    $shadowPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $shadowPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $shadowPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $g.DrawLines($shadowPen, $shadowPts)

    $checkPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255, 255, 255, 255), [single](64 * $k))
    $checkPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $checkPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $checkPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
    $g.DrawLines($checkPen, $pts)

    # --- inner highlight stroke ---
    $g.ResetTransform()
    $g.ResetClip()
    if ($mask -eq 'rounded' -or $mask -eq 'circle') {
        $inset = 3 * $k
        $strokePen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(28, 255, 255, 255), [single](6 * $k))
        if ($mask -eq 'rounded') {
            $sp = New-RoundedPath $inset $inset ($big - 2 * $inset) ($big - 2 * $inset) ((232 * $k) - $inset)
            $g.DrawPath($strokePen, $sp)
        } else {
            $g.DrawEllipse($strokePen, [single]$inset, [single]$inset, [single]($big - 2 * $inset), [single]($big - 2 * $inset))
        }
    }

    # --- downscale ---
    $out = [System.Drawing.Bitmap]::new($S, $S, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g2 = [System.Drawing.Graphics]::FromImage($out)
    $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g2.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g2.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $dstRect = [System.Drawing.Rectangle]::new(0, 0, $S, $S)
    $srcRect = [System.Drawing.Rectangle]::new(0, 0, $big, $big)
    $g2.DrawImage($bmp, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
    $g2.Dispose(); $g.Dispose(); $bmp.Dispose()
    return $out
}

function Save-Logo([int]$S, [string]$path, [string]$mask = 'rounded', [double]$contentScale = 1.0) {
    $img = New-LogoBitmap $S $mask $contentScale
    $img.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $img.Dispose()
}

$root = Split-Path -Parent $PSScriptRoot

# --- PWA icons ---
$iconsDir = Join-Path $root "www\icons"
New-Item -ItemType Directory -Force -Path $iconsDir | Out-Null
Save-Logo 192 (Join-Path $iconsDir "icon-192.png") "rounded" 1.0
Save-Logo 512 (Join-Path $iconsDir "icon-512.png") "rounded" 1.0
Save-Logo 512 (Join-Path $iconsDir "icon-maskable-512.png") "none" 0.86
Save-Logo 1024 (Join-Path $iconsDir "logo-1024.png") "rounded" 1.0
Write-Output "PWA icons done"

# --- Android mipmaps ---
$res = Join-Path $root "android\app\src\main\res"
if (Test-Path $res) {
    $legacy = @{ "mipmap-mdpi" = 48; "mipmap-hdpi" = 72; "mipmap-xhdpi" = 96; "mipmap-xxhdpi" = 144; "mipmap-xxxhdpi" = 192 }
    foreach ($k in $legacy.Keys) {
        $dir = Join-Path $res $k
        if (-not (Test-Path $dir)) { continue }
        Save-Logo $legacy[$k] (Join-Path $dir "ic_launcher.png") "rounded" 1.0
        Save-Logo $legacy[$k] (Join-Path $dir "ic_launcher_round.png") "circle" 1.0
    }
    $fg = @{ "mipmap-mdpi" = 108; "mipmap-hdpi" = 162; "mipmap-xhdpi" = 216; "mipmap-xxhdpi" = 324; "mipmap-xxxhdpi" = 432 }
    foreach ($k in $fg.Keys) {
        $dir = Join-Path $res $k
        if (-not (Test-Path $dir)) { continue }
        Save-Logo $fg[$k] (Join-Path $dir "ic_launcher_foreground.png") "none" 0.74
    }
    $bgXml = @"
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#120E33</color>
</resources>
"@
    Set-Content -Path (Join-Path $res "values\ic_launcher_background.xml") -Value $bgXml -Encoding UTF8
    Write-Output "Android mipmaps done"
}
