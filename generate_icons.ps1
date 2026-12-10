Add-Type -AssemblyName System.Drawing
$sizes = @(16, 32, 48, 128)
$destDir = Join-Path $PSScriptRoot "icons"

foreach ($s in $sizes) {
    $bmp = New-Object System.Drawing.Bitmap($s, $s)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 99, 102, 241))
    $g.FillEllipse($bgBrush, 1, 1, ($s - 2), ($s - 2))

    $cx = [float]($s / 2.0)
    $cy = [float]($s / 2.0)
    $r = [float]($s * 0.32)

    $pCenter = New-Object System.Drawing.PointF($cx, $cy)
    $p0 = New-Object System.Drawing.PointF($cx, [float]($cy - $r))
    $p1 = New-Object System.Drawing.PointF([float]($cx + $r * 0.866), [float]($cy - $r * 0.5))
    $p2 = New-Object System.Drawing.PointF([float]($cx + $r * 0.866), [float]($cy + $r * 0.5))
    $p3 = New-Object System.Drawing.PointF($cx, [float]($cy + $r))
    $p4 = New-Object System.Drawing.PointF([float]($cx - $r * 0.866), [float]($cy + $r * 0.5))
    $p5 = New-Object System.Drawing.PointF([float]($cx - $r * 0.866), [float]($cy - $r * 0.5))

    $topBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(240, 255, 255, 255))
    $topPoly = [System.Drawing.PointF[]]@($pCenter, $p5, $p0, $p1)
    $g.FillPolygon($topBrush, $topPoly)

    $rightBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(190, 255, 255, 255))
    $rightPoly = [System.Drawing.PointF[]]@($pCenter, $p1, $p2, $p3)
    $g.FillPolygon($rightBrush, $rightPoly)

    $leftBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(150, 255, 255, 255))
    $leftPoly = [System.Drawing.PointF[]]@($pCenter, $p3, $p4, $p5)
    $g.FillPolygon($leftBrush, $leftPoly)

    $strokeW = [Math]::Max(1.0, [float]($s * 0.04))
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(180, 79, 70, 229), [float]$strokeW)
    $g.DrawLine($pen, $pCenter, $p0)
    $g.DrawLine($pen, $pCenter, $p2)
    $g.DrawLine($pen, $pCenter, $p4)

    $outPath = Join-Path $destDir ("icon" + $s + ".png")
    $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose()
    $bmp.Dispose()
    Write-Host "Generated $outPath"
}
