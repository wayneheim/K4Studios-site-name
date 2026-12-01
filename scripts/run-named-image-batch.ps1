param([string]$Workspace = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$batchDirectory = Join-Path $Workspace 'tmp/image-migration'
$batchStatusFile = Join-Path $batchDirectory 'overnight-run.json'
$batchLog = Join-Path $batchDirectory 'named-batch.stdout.log'
$batchErrorLog = Join-Path $batchDirectory 'named-batch.stderr.log'
$batchStarted = [DateTime]::UtcNow.ToString('o')
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class K4BatchAwake {
  [DllImport("kernel32.dll", SetLastError=true)]
  public static extern uint SetThreadExecutionState(uint flags);
}
'@
$batchAwake = [K4BatchAwake]::SetThreadExecutionState([uint32]2147483649)
try {
  $batchReadiness = Get-Content -LiteralPath (Join-Path $Workspace 'src/data/imageDeliveryReady.json') -Raw | ConvertFrom-Json
  if ($batchReadiness.enabled) { throw 'Production readiness must remain disabled during this staging batch.' }
  $batchWorker = Start-Process node -ArgumentList @('scripts/wild-west-image-batch.mjs','--named','--run','--concurrency','2') -WorkingDirectory $Workspace -WindowStyle Hidden -RedirectStandardOutput $batchLog -RedirectStandardError $batchErrorLog -PassThru
  do {
    $batchState = @{startedAt=$batchStarted;heartbeatAt=[DateTime]::UtcNow.ToString('o');launcherPid=$PID;workerPid=$batchWorker.Id;state='running';scope='named-collections-and-engrained';productionChanged=$false;cloudflareTransforms=0;preventsSystemSleep=($batchAwake -ne 0);log=$batchLog;errorLog=$batchErrorLog}
    $batchState | ConvertTo-Json | Set-Content -LiteralPath $batchStatusFile -Encoding utf8
    $batchExited = $batchWorker.WaitForExit(15000)
  } while (-not $batchExited)
  $batchState.state = if ($batchWorker.ExitCode -eq 0) {'finished'} else {'needs-review'}
  $batchState.exitCode = $batchWorker.ExitCode
  $batchState.completedAt = [DateTime]::UtcNow.ToString('o')
  $batchState | ConvertTo-Json | Set-Content -LiteralPath $batchStatusFile -Encoding utf8
} catch {
  @{startedAt=$batchStarted;completedAt=[DateTime]::UtcNow.ToString('o');state='needs-review';launcherPid=$PID;message=$_.Exception.Message;productionChanged=$false} | ConvertTo-Json | Set-Content -LiteralPath $batchStatusFile -Encoding utf8
  throw
} finally {
  [void][K4BatchAwake]::SetThreadExecutionState([uint32]2147483648)
}
