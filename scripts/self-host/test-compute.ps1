# Run from the repository root with the existing local CPU image. Never pull images.
param([Parameter(Mandatory=$true)][string]$Media)
$saved=@{}
$variables=@('FRONTBASE_MODEL_MEDIA','FRONTAGENT_GPU_IMAGE','FRONTAGENT_GPU_LAYERS','FRONTAGENT_DRIVER_REQUIREMENT','FRONTAGENT_DEVICE_ID','FRONTAGENT_PROFILE')
foreach($key in $variables){$saved[$key]=[Environment]::GetEnvironmentVariable($key)}
try {
$ErrorActionPreference='Stop'
$env:FRONTBASE_MODEL_MEDIA=(Resolve-Path $media).Path
$env:FRONTAGENT_GPU_IMAGE='local/frontagent@sha256:'+('0'*64)
$env:FRONTAGENT_GPU_LAYERS='12'
$env:FRONTAGENT_DRIVER_REQUIREMENT='cuda>=12.0'
$env:FRONTAGENT_DEVICE_ID='0'
$stack=(docker compose -f docker-compose.yml -f docker-compose.offline.yml -f docker-compose.gpu.yml config --format json | ConvertFrom-Json).services.frontagent
if($LASTEXITCODE -or $stack.build -or $stack.pull_policy -ne 'never' -or $stack.environment.FRONTAGENT_GPU_REQUIRED -ne '1' -or $stack.deploy.resources.reservations.devices[0].device_ids[0] -ne '0'){ throw 'GPU overlay failure' }
"GPU override validated"
foreach($id in @('nano','mini','vision','qwen')){
    $env:FRONTAGENT_PROFILE=$id
    $check=(docker compose -f docker-compose.yml config --format json | ConvertFrom-Json).services
    if($LASTEXITCODE -or $check.frontagent.environment.FRONTAGENT_PROFILE -ne $id -or $check.frontbase.environment.FRONTAGENT_PROFILE -ne $id -or $check.frontagent.environment.FRONTAGENT_GPU_REQUIRED){throw 'profile mismatch'}
    "$id matched"
}
$script=(Resolve-Path scripts/self-host/start-frontagent.sh).Path
foreach($p in @(@('nano','1','Selected profile has no projector'),@('vision','1','Missing or corrupt offline media'),@('bogus','0','Unsupported FRONTAGENT_PROFILE'),@('mini','0','CUDA unavailable'))){
    $g=if($p[0] -eq 'mini'){'1'}else{'0'}
    $r=docker run --rm --pull=never --network=none --read-only --cap-drop=ALL --memory=100m --mount "type=bind,src=$script,dst=/start.sh,readonly" -e FRONTAGENT_OFFLINE=1 -e "FRONTAGENT_PROFILE=$($p[0])" -e "FRONTAGENT_VISION=$($p[1])" -e "FRONTAGENT_GPU_REQUIRED=$g" -e FRONTAGENT_GPU_LAYERS=12 --entrypoint /bin/sh frontbase-frontagent:local /start.sh 2>&1
    if(!$LASTEXITCODE -or ("$r" -notlike "*$($p[2])*")){throw "Invalid refusal $r"}
    "$($p[0]) refused correctly"
}
} finally {
    foreach($key in $variables){[Environment]::SetEnvironmentVariable($key,$saved[$key])}
}
