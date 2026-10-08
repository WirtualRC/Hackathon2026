# Renders every slide of the deck to PNG through PowerPoint (COM) for visual review.
# Usage (from presentation/): npm run render  ->  .render/slide-01.png ...
param(
  # Windows PowerShell reads this file as ANSI, so the Cyrillic deck name is found, not spelled.
  [string]$Deck = (Get-ChildItem (Join-Path $PSScriptRoot '..') -Filter '*.pptx' | Select-Object -First 1).FullName,
  [string]$Out = (Join-Path $PSScriptRoot '..\.render'),
  [int]$Width = 1920
)
$Deck = (Resolve-Path $Deck).Path
New-Item -ItemType Directory -Force $Out | Out-Null
$Out = (Resolve-Path $Out).Path
Get-ChildItem $Out -Filter 'slide-*.png' | Remove-Item -Force

# COM attaches to an already running PowerPoint: only quit it if we started it ourselves,
# otherwise the user's open presentations would be closed too.
$wasRunning = [bool](Get-Process POWERPNT -ErrorAction SilentlyContinue)
$app = New-Object -ComObject PowerPoint.Application
try {
  # ReadOnly, Untitled, WithWindow = false
  $pres = $app.Presentations.Open($Deck, $true, $false, $false)
  $height = [int]($Width * $pres.PageSetup.SlideHeight / $pres.PageSetup.SlideWidth)
  foreach ($slide in $pres.Slides) {
    $file = Join-Path $Out ('slide-{0:D2}.png' -f $slide.SlideIndex)
    $slide.Export($file, 'PNG', $Width, $height)
    Write-Output $file
  }
  $pres.Close()
} finally {
  if (-not $wasRunning) { $app.Quit() }
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null
}
