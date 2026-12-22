# Drives real PowerPoint and Excel for qa/office-live.spec.ts. One command per stdin line, one JSON-free reply line.
param([string]$dir)
$ErrorActionPreference='Stop'
if(Get-Process POWERPNT,EXCEL -EA SilentlyContinue){'ERR Office is already running';exit 1}
Add-Type -AssemblyName System.Windows.Forms
$pp=New-Object -ComObject PowerPoint.Application;$pp.Visible=-1;$xl=$null
function Pump($ms){for($i=0;$i -lt $ms;$i+=50){Start-Sleep -Milliseconds 50;[Windows.Forms.Application]::DoEvents()}}
try{
 $p=$pp.Presentations.Add(-1);$p.PageSetup.SlideWidth=960;$p.PageSetup.SlideHeight=540
 $c=$p.SlideMaster.Theme.ThemeColorScheme;$c.Colors(5).RGB=0x2F6BFF;$c.Colors(6).RGB=0x3FA34D;$p.SlideMaster.Background.Fill.ForeColor.RGB=0xF7F0E6
 $s=$p.Slides.Add(1,11);$s.Shapes.Item(1).TextFrame.TextRange.Text='Source theme slide'
 $a=$s.Shapes.AddShape(5,60,150,200,90);$a.TextFrame.TextRange.Text='Step A';$a.Fill.TwoColorGradient(1,1)
 $b=$s.Shapes.AddShape(4,420,260,180,120);$b.TextFrame.TextRange.Text='Gate';$b.Shadow.Visible=-1
 $k=$s.Shapes.AddConnector(2,0,0,10,10);$k.ConnectorFormat.BeginConnect($a,4);$k.ConnectorFormat.EndConnect($b,1);$k.Line.EndArrowheadStyle=2;$k.Line.Weight=3
 $g1=$s.Shapes.AddShape(1,700,150,100,60);$g2=$s.Shapes.AddShape(9,750,190,100,60);$g=$s.Shapes.Range(@($g1.Name,$g2.Name)).Group();$g.Rotation=12
 $t=$s.Shapes.AddTable(3,3,60,400,360,90);for($i=1;$i -le 3;$i++){for($j=1;$j -le 3;$j++){$t.Table.Cell($i,$j).Shape.TextFrame.TextRange.Text="T$i$j"}}
 $s2=$p.Slides.Add(2,12);$ch=$s2.Shapes.AddChart2(201,51,100,80,600,360);Pump 2500;try{$ch.Chart.ChartData.Workbook.Close()}catch{}
 $p.SaveAs("$dir\source.pptx");'READY'
 while($null -ne ($l=[Console]::In.ReadLine())){
  $x=$l.Split('|')
  try{switch($x[0]){
   'shapes'{$s.Shapes.Range(@($a.Name,$b.Name,$k.Name,$g.Name)).Copy();Pump 400;'OK'}
   'table'{$t.Copy();Pump 400;'OK'}
   'slides'{$p.Slides.Range(@(1,2)).Copy();Pump 600;'OK'}
   'range'{if(!$xl){$xl=New-Object -ComObject Excel.Application;$xl.DisplayAlerts=$false;$wb=$xl.Workbooks.Add();$ws=$wb.Worksheets.Item(1)}
     [void]$ws.Range('A1:C1').Merge();$ws.Range('A1').Value2='Yield';$ws.Range('A1').Interior.Color=0xFFCC99;$ws.Range('A1').Font.Bold=$true;for($i=2;$i -le 4;$i++){$ws.Range("A$i").Value2="L$i";$ws.Range("B$i").Value2=[double]($i/10);$ws.Range("C$i").Value2=[double]($i*10)};$ws.Range('B2:B4').NumberFormat='0.0%';[void]$ws.Range('A1:C4').Copy();Pump 600;'OK'}
   'xlchart'{$o=$ws.ChartObjects().Add(200,20,360,220);[void]$o.Chart.SetSourceData($ws.Range('A2:B4'));Pump 300;[void]$o.Copy();Pump 600;'OK'}
   'paste'{$q=$pp.Presentations.Add(-1);[void]$q.Slides.Add(1,12);$pp.ActiveWindow.View.GotoSlide(1);if($x[1] -eq 'slides'){[void]$q.Slides.Paste(2)}else{[void]$q.Slides.Item(1).Shapes.Paste()}
     $r=($q.Slides|%{$z=$_;"$($z.SlideIndex):"+(($z.Shapes|%{"$($_.Type)"}) -join ',')}) -join ' ';$q.SaveAs("$dir\$($x[2])");$q.Slides.Item($q.Slides.Count).Export("$dir\$($x[2]).png",'PNG',1280,720);$q.Close();"OK $r"}
   'open'{$q=$pp.Presentations.Open($x[1],-1,0,-1);$r=($q.Slides|%{$z=$_;"$($z.SlideIndex):"+(($z.Shapes|%{"$($_.Type)"+$(if($_.HasChart){'c'})}) -join ',')}) -join ' ';for($i=1;$i -le $q.Slides.Count;$i++){$q.Slides.Item($i).Export("$dir\$($x[2])-$i.png",'PNG',1280,720)};$q.Close();"OK $r"}
   'exit'{return}}}catch{"ERR $($_.Exception.Message -replace '\s+',' ')"}
 }
}catch{"ERR $($_.Exception.Message -replace '\s+',' ') $($_.InvocationInfo.ScriptLineNumber)"}finally{if($p){$p.Saved=-1};$pp.Quit();if($xl){if($wb){$wb.Close($false)};$xl.Quit();[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($xl)};[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($pp);[GC]::Collect();[GC]::WaitForPendingFinalizers()}
