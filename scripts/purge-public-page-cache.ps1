<#
.SYNOPSIS
Purges an explicit list of K4 public page URLs using a dedicated Cloudflare token.
.DESCRIPTION
Import a token from an ignored local file once. The saved token is protected by
Windows DPAPI for the current Windows user; the plaintext import is removed.
Later runs need only -UrlListFile. No environment or Wrangler login is changed.
After the purge, re-fetches public URLs backed by build files and the published homepage's compiled stylesheets.
.EXAMPLE
npm run purge:pages -- -UrlListFile docs/gallery-landing-header-purge-urls-2026-12-10.txt -ImportTokenFile tmp/cloudflare-purge-token.txt
.EXAMPLE
npm run purge:pages -- -UrlListFile tmp/changed-public-pages.txt
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$UrlListFile,
    [string]$ImportTokenFile,
    [string]$ReportFile = '.netlify/public-page-cache-purge.json',
    [string]$PublishDirectory = 'dist',
    [switch]$ValidateOnly
)

$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$credentialFile = Join-Path $projectRoot '.netlify/cloudflare-cache-purge-token.dpapi'
$zoneId = 'bb6ab9b09eedd5be046ef4940b4ffe20'
function Get-ProjectPath([string]$relativePath) {
    $resolved = [IO.Path]::GetFullPath((Join-Path $projectRoot $relativePath))
    if (-not $resolved.StartsWith($projectRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'The input and report files must stay inside this checkout.'
    }
    return $resolved
}

$listPath = Get-ProjectPath $UrlListFile
$reportPath = Get-ProjectPath $ReportFile
$publishPath = Get-ProjectPath $PublishDirectory
$urls = @(Get-Content -LiteralPath $listPath | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -Unique)
if ($urls.Count -eq 0) { throw 'The URL list is empty.' }
foreach ($value in $urls) {
    $pageUri = $null
    if (-not [Uri]::TryCreate($value, [UriKind]::Absolute, [ref]$pageUri) -or
        $pageUri.Scheme -ne 'https' -or $pageUri.Host -ne 'www.k4studios.com' -or
        $pageUri.Port -ne 443 -or $pageUri.UserInfo -or $pageUri.Fragment -or
        $pageUri.AbsolutePath -match '^/(\.netlify|api|admin|img|__k4)(/|$)') {
        throw 'Only explicit HTTPS public page URLs on www.k4studios.com are allowed.'
    }
    if ($pageUri.Query) {
        if ($pageUri.AbsolutePath -notmatch '^/(Galleries|Other)/[a-z0-9/-]+/all/?$') {
            throw 'Query purges are limited to gallery /all theme entry pages.'
        }
        $queryKeys = @{}
        foreach ($part in $pageUri.Query.TrimStart('?').Split('&')) {
            $pair = $part.Split([char[]]@('='), 2, [StringSplitOptions]::None)
            if ($pair.Count -ne 2) { throw 'Invalid public theme query.' }
            $queryKey = [Uri]::UnescapeDataString($pair[0])
            $queryValue = [Uri]::UnescapeDataString($pair[1])
            if ($queryKeys.ContainsKey($queryKey) -or
                -not (($queryKey -ceq 'theme' -and $queryValue -cmatch '^[a-z0-9-]{1,100}$') -or
                      ($queryKey -ceq 'view' -and $queryValue -ceq 'grid'))) {
                throw 'Only a theme slug and view=grid are allowed in public page purge queries.'
            }
            $queryKeys[$queryKey] = $true
        }
    }
}
if ($ValidateOnly) { Write-Output "Validated $($urls.Count) public page URLs; no credential read or purge performed."; return }

. (Join-Path $PSScriptRoot 'warm-purged-pages.ps1')
$report = [ordered]@{
    startedAt = [DateTime]::UtcNow.ToString('o')
    status = 'running'
    requestedUrls = $urls.Count
    urls = $urls
    batches = @()
    warm = @()
    credentialStorage = 'Windows DPAPI, current user; Git-ignored .netlify directory'
    plaintextImportRemoved = $false
    cachePolicyChanges = 0
    newFunctions = 0
    newSchedules = 0
}
$importPath = $null
$urlsPurged = 0
try {
    if ($ImportTokenFile) {
        $importPath = Get-ProjectPath $ImportTokenFile
        $cachePurgeToken = [IO.File]::ReadAllText($importPath).Trim().Trim([char]0xFEFF)
        if ($cachePurgeToken -notmatch '^[A-Za-z0-9_.-]{20,256}$') {
            throw 'The import must contain only the Cloudflare token.'
        }
        $secureToken = ConvertTo-SecureString -String $cachePurgeToken -AsPlainText -Force
        $cachePurgeToken = $null
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($credentialFile)) | Out-Null
        $secureToken | ConvertFrom-SecureString | Set-Content -LiteralPath $credentialFile -Encoding ASCII
        # Verify that this Windows user can read the protected copy before removal.
        $secureToken = ConvertTo-SecureString -String ([IO.File]::ReadAllText($credentialFile).Trim())
        Remove-Item -LiteralPath $importPath
        $report.plaintextImportRemoved = $true
    } else {
        if (-not (Test-Path -LiteralPath $credentialFile)) {
            throw 'Import a dedicated Cloudflare cache-purge token before the first run.'
        }
        $secureToken = ConvertTo-SecureString -String ([IO.File]::ReadAllText($credentialFile).Trim())
    }
    $cachePurgeToken = [Net.NetworkCredential]::new('', $secureToken).Password
    $headers = @{ Authorization = 'Bearer ' + $cachePurgeToken }
    for ($offset = 0; $offset -lt $urls.Count; $offset += 30) {
        $last = [Math]::Min($offset + 29, $urls.Count - 1)
        $batch = @($urls[$offset..$last])
        $body = @{ files = $batch } | ConvertTo-Json -Compress
        try {
            $result = Invoke-RestMethod -Uri "https://api.cloudflare.com/client/v4/zones/$zoneId/purge_cache" -Method Post -Headers $headers -ContentType 'application/json' -Body $body -TimeoutSec 30
        } catch {
            # Never echo request headers, credential contents, or raw HTTP errors.
            $httpStatus = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 'unavailable' }
            throw "Cloudflare cache purge failed (HTTP $httpStatus)."
        }
        if ($result.success -ne $true) { throw 'Cloudflare did not confirm the URL purge.' }
        $urlsPurged += $batch.Count
        $report.batches += [ordered]@{ urls = $batch.Count; success = $true; completedAt = [DateTime]::UtcNow.ToString('o') }
    }
    $report.status = 'passed'
} catch {
    $report.status = 'failed'
    throw
} finally {
    $cachePurgeToken = $null
    $headers = $null
    if ($secureToken) { $secureToken.Dispose() }
    if ($urlsPurged -gt 0) {
        try {
            $report.warm = @(Invoke-PublicCacheWarm @($urls[0..($urlsPurged - 1)]) $publishPath)
        } catch {
            $report.warmError = 'The page warmer could not complete. The confirmed purge results above still apply.'
        }
        $warmIssues = @($report.warm | Where-Object { $_.status -ne 'fetched' }).Count
        if ($report.warmError -or $warmIssues -gt 0) {
            Write-Warning "Post-purge warming was incomplete. See $ReportFile for per-URL results."
        }
    }
    $report.completedAt = [DateTime]::UtcNow.ToString('o')
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($reportPath)) | Out-Null
    $report | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $reportPath -Encoding UTF8
}
[ordered]@{
    status = $report.status
    urlsPurged = $urlsPurged
    batches = $report.batches.Count
    urlsFetched = @($report.warm | Where-Object { $_.status -eq 'fetched' -and $_.url -cin $urls }).Count
    stylesheetsFetched = @($report.warm | Where-Object { $_.status -eq 'fetched' -and $_.url -cmatch '^https://www\.k4studios\.com/_astro/.+\.css$' }).Count
    plaintextImportRemoved = $report.plaintextImportRemoved
    report = $ReportFile
} | ConvertTo-Json -Compress
