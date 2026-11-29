# Open browser downloads in the installed Microsoft Office applications.
# All modifications are made to temporary copies. Windows PowerShell 5+.
param(
  [Parameter(Mandatory=$true)][string]$Docx,
  [Parameter(Mandatory=$true)][string]$Xlsx,
  [Parameter(Mandatory=$true)][string]$Pptx,
  [string]$ReportPath
)
$ErrorActionPreference = 'Stop'
if (-not $ReportPath) {$ReportPath = Join-Path $PSScriptRoot 'reverse-office-desktop-report.json'}
$target = Join-Path ([IO.Path]::GetTempPath()) ('pdf-toolbox-office-' + [guid]::NewGuid().ToString())
$null = New-Item -ItemType Directory -Path $target -Force
$marker = 'Native edit 2026'
$cases = @()

foreach ($format in @('docx','xlsx','pptx')) {
  $inputPath = (Resolve-Path -LiteralPath (@{docx=$Docx; xlsx=$Xlsx; pptx=$Pptx}[$format])).Path
  $copy = Join-Path $target ("edited." + $format)
  Copy-Item -LiteralPath $inputPath -Destination $copy
  $item = [ordered]@{format=$format; inputSha256=(Get-FileHash -LiteralPath $inputPath).Hash.ToLower(); pass=$false}
  $office = $null
  $file = $null
  try {
    switch ($format) {
      'docx' {
        $office = New-Object -ComObject Word.Application
        $office.Visible = $false
        $office.DisplayAlerts = 0
        $file = $office.Documents.Open($copy, $false, $false, $false)
        $item.sections = $file.Sections.Count
        $item.paragraphs = $file.Paragraphs.Count
        $paragraph = $file.Paragraphs.Item(1).Range
        if ([string]::IsNullOrWhiteSpace($file.Content.Text)) {throw 'No editable Word text'}
        $paragraph.InsertBefore($marker + ' ')
        $file.Save()
        $file.Close(0)
        $file = $office.Documents.Open($copy, $false, $true, $false)
        $item.pass = $file.Content.Text.Contains($marker)
      }
      'xlsx' {
        $office = New-Object -ComObject Excel.Application
        $office.Visible = $false
        $office.DisplayAlerts = $false
        $file = $office.Workbooks.Open($copy, 0, $false)
        $item.worksheets = $file.Worksheets.Count
        $sheet = $file.Worksheets.Item(1)
        $cell = $sheet.UsedRange.Find('*')
        if ($null -eq $cell) {throw 'No editable Excel cells'}
        $row = $cell.Row; $column = $cell.Column
        $cell.Value2 = $marker
        $file.Save()
        $file.Close($false)
        $file = $office.Workbooks.Open($copy, 0, $true)
        $item.pass = ($file.Worksheets.Item(1).Cells.Item($row,$column).Text -eq $marker)
      }
      'pptx' {
        # PowerPoint may reuse an existing process. Only open a hidden test
        # presentation and close that presentation. Keep application settings.
        $office = New-Object -ComObject PowerPoint.Application
        $file = $office.Presentations.Open($copy, 0, 0, 0)
        $item.slides = $file.Slides.Count
        $slide = $file.Slides.Item(1)
        $index = 0
        for ($n=1; $n -le $slide.Shapes.Count; $n++) {
          $shape = $slide.Shapes.Item($n)
          if ($shape.HasTextFrame -and $shape.TextFrame.HasText) {$index=$n; break}
        }
        if (-not $index) {throw 'No editable PowerPoint text frame'}
        $item.shapeIndex = $index
        $slide.Export((Join-Path $target 'first-slide.png'), 'PNG', 1000)
        $shape.TextFrame.TextRange.Text = $marker
        $file.Save()
        $file.Close()
        $file = $office.Presentations.Open($copy, -1, 0, 0)
        $item.pass = ($file.Slides.Item(1).Shapes.Item($index).TextFrame.TextRange.Text -eq $marker)
      }
    }
    $item.version = $office.Version
    if (-not $item.pass) {throw 'Reopened document lost the edit'}
  } catch {
    $item.error = $_.Exception.Message
  } finally {
    if ($null -ne $file) {
      try {
        if ($format -eq 'pptx') {$file.Saved=-1; $file.Close()}
        elseif ($format -eq 'xlsx') {$file.Close($false)}
        else {$file.Close(0)}
      } catch {}
    }
    if ($null -ne $office -and $format -ne 'pptx') {$office.Quit()}
    if ($null -ne $office) {$null=[Runtime.InteropServices.Marshal]::ReleaseComObject($office)}
  }
  $cases += $item
}
$failures = @($cases | Where-Object { -not $_.pass })
$report = [ordered]@{suite='Microsoft Office desktop edit, save and reopen'; pass=($failures.Count -eq 0); cases=$cases}
$json = $report | ConvertTo-Json -Depth 5
$json
if ($failures.Count) {throw 'Microsoft Office validation failed'}
[IO.File]::WriteAllText($ReportPath, $json, (New-Object Text.UTF8Encoding($false)))
