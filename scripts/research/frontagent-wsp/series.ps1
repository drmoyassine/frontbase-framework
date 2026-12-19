param([string]$Bank='probe',[string]$Mode='controlled',[string]$Tags='stock,koar,early,late')
$ErrorActionPreference='Stop'
$env:CHROME_EXE='C:\Program Files\Google\Chrome\Application\chrome.exe'
foreach($tag in $Tags.Split(',')) {
 $file=if ($tag -eq 'stock'){"$PSScriptRoot/../frontagent-suite/models/lfm350.gguf"}else{"$PSScriptRoot/$tag.gguf"}
 $log="$PSScriptRoot/$tag-$Bank-$Mode.log"
 node "$PSScriptRoot/launch.mjs" $file $Bank $Mode | ForEach-Object { $_ | Out-File -FilePath $log -Encoding utf8 -Append }
 if ($LASTEXITCODE) { throw "Failure $tag" }
 Get-Content $log -Tail 2
}
