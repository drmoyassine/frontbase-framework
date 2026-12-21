$ErrorActionPreference='Stop'
$env:CHROME_EXE='C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:FB_CHECK_REPLIES='1'
$source=Join-Path $PSScriptRoot '../frontagent-suite/models'
$target=Join-Path $PSScriptRoot 'control-weights'
if (-not (Test-Path -LiteralPath $target)) {
    New-Item -ItemType Directory -Path $target | Out-Null
    foreach($artifact in 'mini.onnx','mini.tokenizer.json') {
        Copy-Item -LiteralPath (Join-Path $source $artifact) -Destination $target
    }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'balance.gguf') -Destination (Join-Path $target 'lfm350.gguf')
}
if((Get-FileHash -LiteralPath (Join-Path $target 'lfm350.gguf')).Hash -ne '554b41ed295a45c9c59132072bb38d07258ef6e8b12ac923afcc82b9deabb6ec'){ throw 'Wrong model' }
foreach($tag in 'stock','balance'){
    $location=if ($tag -eq 'stock'){$source}else{$target}
    $log=Join-Path $PSScriptRoot "$tag-catalog.log"
    node --expose-gc scripts/test-frontagent-profiles.mjs $location mini --catalog --system1 --discovery > $log
    if ($LASTEXITCODE) { throw "Incomplete fixture $tag" }
    node scripts/frontagent-reply-quality.mjs $log --extra > "$PSScriptRoot/$tag-quality.log"
    Write-Output "$tag quality exit code $LASTEXITCODE"
    Get-Content $log -Tail 1
}
