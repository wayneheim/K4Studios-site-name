$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
if ((Get-TimeZone).Id -ne 'Eastern Standard Time') { throw 'Approved schedule requires Eastern time.' }
$taskName = 'K4 Function Budget - bounded eight days'
$taskAction = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $PSScriptRoot 'run-function-budget-collection.ps1') + '"') -WorkingDirectory $taskRoot
$taskUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$signInTrigger = New-ScheduledTaskTrigger -AtLogOn -User $taskUser
$signInTrigger.StartBoundary = '2026-12-01T00:00:00'
$taskTriggers = @((New-ScheduledTaskTrigger -Daily -At ([datetime]'2026-12-01T11:15:00')), (New-ScheduledTaskTrigger -Daily -At ([datetime]'2026-12-01T23:15:00')), $signInTrigger)
foreach ($taskTrigger in $taskTriggers) { $taskTrigger.EndBoundary = '2026-12-09T00:00:00' }
$taskPrincipal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$taskSettings = New-ScheduledTaskSettingsSet -Hidden -StartWhenAvailable -WakeToRun -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $taskAction -Trigger $taskTriggers -Principal $taskPrincipal -Settings $taskSettings -Description 'Approved Dec 1-8 only: 11:15 AM/PM Eastern, missed-start/wake/sign-in catch-up. 2 scheduled local collections/day; zero scheduled Netlify or Cloudflare executions. Redacted counts only.' -Force | Out-Null
$registeredTask = Get-ScheduledTask -TaskName $taskName
$registeredTask | Select-Object TaskName,State,@{Name='Triggers';Expression={$_.Triggers | Select-Object StartBoundary,EndBoundary}},@{Name='LogonType';Expression={$_.Principal.LogonType}},@{Name='WakeToRun';Expression={$_.Settings.WakeToRun}},@{Name='StartWhenAvailable';Expression={$_.Settings.StartWhenAvailable}} | ConvertTo-Json -Depth 5
