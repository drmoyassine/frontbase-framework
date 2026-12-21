$ErrorActionPreference='Stop'
$t=$PSScriptRoot
$env:CI='true'
$env:NO_COLOR='1'
$env:FORCE_COLOR='0'
function Invoke-Phase($id,$phase,[string[]]$argv){
 $timer=[Diagnostics.Stopwatch]::StartNew()
 $log=[IO.StreamWriter]::new("$t/$id-$phase.log",$false)
 $log.AutoFlush=$true
 try{& pnpm.cmd @argv 2>&1 | ForEach-Object {$log.WriteLine(('{0:F3} {1}' -f $timer.Elapsed.TotalSeconds,$_))}; $rc=$LASTEXITCODE}finally{$log.Dispose()}
 $elapsed=[math]::Round($timer.Elapsed.TotalSeconds,3)
 "$id,$phase,$elapsed,$rc" | Add-Content "$t/phases.csv"
 Write-Output "$id $phase $elapsed $rc"
 if($rc -and $phase -in @('install','build')){throw "$id $phase failed"}
}
'id,phase,seconds,exit'|Set-Content "$t/phases.csv"
foreach ($id in 'A','B'){
 $ref=if ($id -eq 'A'){'c3405c009f1eaa5d43bc9716f7a0b9fbcc030df9'}else{'17a000c882af68bfae2e1cec7bfea075605909c4'}
 git clone --quiet --local --no-checkout --no-tags . "$t/$id"
 if($LASTEXITCODE){throw 'clone failed'}
 Push-Location "$t/$id"
 try {
 git -c core.autocrlf=false switch --quiet --detach $ref
 if($LASTEXITCODE -or (git rev-parse HEAD) -ne $ref){throw 'revision mismatch'}
 git remote remove origin
 node -v;pnpm.cmd -v
 Invoke-Phase $id install @('install','--offline','--frozen-lockfile')
 Invoke-Phase $id build @('-r','build')
 Invoke-Phase $id check @('-r','check')
 Invoke-Phase $id quality @('quality:packages')
 git status --short|Set-Content "$t/$id-status.log"
 } finally {Pop-Location}
}
