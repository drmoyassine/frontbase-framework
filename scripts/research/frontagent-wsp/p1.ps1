$ErrorActionPreference='Stop'
$env:CHROME_EXE='C:\Program Files\Google\Chrome\Application\chrome.exe'
foreach($tag in 'stock','koar') {
 $file=if ($tag -eq 'stock'){"$PSScriptRoot/../frontagent-suite/models/lfm350.gguf"}else{"$PSScriptRoot/koar.gguf"}
 node "$PSScriptRoot/launch.mjs" $file validation > "$PSScriptRoot/$tag.log"
 if ($LASTEXITCODE) { throw "Failure $tag" }
 Get-Content "$PSScriptRoot/$tag.log" -Tail 2
}
