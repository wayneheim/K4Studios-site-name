param([string]$Workspace = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$completionDirectory = Join-Path $Workspace 'tmp/image-migration'
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class K4CompletionAwake {
  [DllImport("kernel32.dll", SetLastError=true)]
  public static extern uint SetThreadExecutionState(uint flags);
}
'@
$completionAwake = [K4CompletionAwake]::SetThreadExecutionState([uint32]2147483649)
try {
  $completionWorker = Start-Process node -ArgumentList @('scripts/complete-named-image-batch.mjs') -WorkingDirectory $Workspace -WindowStyle Hidden -RedirectStandardOutput (Join-Path $completionDirectory 'completion.stdout.log') -RedirectStandardError (Join-Path $completionDirectory 'completion.stderr.log') -PassThru
  @{launcherPid=$PID;workerPid=$completionWorker.Id;startedAt=[DateTime]::UtcNow.ToString('o');state='waiting';preventsSystemSleep=($completionAwake -ne 0)} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $completionDirectory 'completion-run.json') -Encoding utf8
  $completionWorker.WaitForExit()
  @{launcherPid=$PID;workerPid=$completionWorker.Id;completedAt=[DateTime]::UtcNow.ToString('o');state='finished';exitCode=$completionWorker.ExitCode;productionChanged=$false} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $completionDirectory 'completion-run.json') -Encoding utf8
} finally {
  [void][K4CompletionAwake]::SetThreadExecutionState([uint32]2147483648)
}
