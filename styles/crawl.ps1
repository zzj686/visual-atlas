# 抓 Atlas of Visual Effects 全量 504 条（本地化：元数据 + 幻灯片图）
# 用法：pwsh -File crawl.ps1
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$base = 'https://atlas.letz.ai'
$root = 'G:\ai视觉参考库\visual-atlas-sample\styles'
$raw  = Join-Path $root 'raw'
$fx   = Join-Path $root 'assets\fx'
New-Item -ItemType Directory -Force -Path $root, $raw, $fx | Out-Null

Write-Host "== 1/3 catalog =="
$all = New-Object System.Collections.ArrayList
for ($off = 0; $off -lt 600; $off += 100) {
  try {
    $u = "$base/api/public/atlas/catalog?limit=100&offset=$off"
    $j = (Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 40).Content | ConvertFrom-Json
    if (-not $j.effects -or $j.effects.Count -eq 0) { break }
    foreach ($e in $j.effects) { [void]$all.Add($e) }
    Write-Host ("  offset {0} -> +{1} (total {2}/{3})" -f $off, $j.effects.Count, $all.Count, $j.total)
    if ($all.Count -ge $j.total) { break }
  } catch {
    Write-Host "  catalog fail at $off : $($_.Exception.Message)"
    break
  }
}
$all | ConvertTo-Json -Depth 6 | Set-Content (Join-Path $root 'catalog.json') -Encoding utf8
Write-Host "  catalog entries: $($all.Count)"

Write-Host "== 2/3 effect resources =="
$slugs = $all | ForEach-Object { $_.slug }
$done = 0
$slugs | ForEach-Object -Parallel {
  $slug = $_
  $base = $using:base
  $raw = $using:raw
  $dest = Join-Path $raw "$slug.json"
  if (Test-Path $dest) { return }
  try {
    $c = (Invoke-WebRequest -Uri "$base/api/public/atlas/effects/$slug" -UseBasicParsing -TimeoutSec 40).Content
    [System.IO.File]::WriteAllText($dest, $c, [System.Text.Encoding]::UTF8)
  } catch {
    "FAIL resource $slug" | Add-Content (Join-Path $raw '_fail.txt')
  }
} -ThrottleLimit 8
$done = (Get-ChildItem $raw -Filter *.json).Count
Write-Host "  resources on disk: $done"

Write-Host "== 3/3 slide images =="
$imgs = @()
foreach ($e in $all) {
  $p = Join-Path $raw ("$($e.slug).json")
  if (Test-Path $p) {
    try {
      $j = Get-Content $p -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($j.effect.image) { $imgs += [pscustomobject]@{ slug = $e.slug; image = $j.effect.image } }
    } catch {}
  }
}
Write-Host "  images to fetch: $($imgs.Count)"
$imgs | ForEach-Object -Parallel {
  $it = $_
  $base = $using:base
  $fx = $using:fx
  $name = [System.IO.Path]::GetFileName($it.image)
  $dest = Join-Path $fx $name
  if (Test-Path $dest) { return }
  try {
    Invoke-WebRequest -Uri "$base$($it.image)" -OutFile $dest -TimeoutSec 60 -UseBasicParsing
  } catch {
    "FAIL image $($it.slug) $($it.image)" | Add-Content (Join-Path (Split-Path $fx) '_fail_img.txt')
  }
} -ThrottleLimit 8
$n = (Get-ChildItem $fx -Filter *.webp).Count
$sz = [math]::Round(((Get-ChildItem $fx -Filter *.webp | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host "  images on disk: $n ($sz MB)"
Write-Host "DONE"
