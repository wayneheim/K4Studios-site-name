param([switch]$Homepage)

function Get-HomepageStylesheetUrls([string]$Html) {
    foreach ($link in [regex]::Matches($Html, '(?i)<link\b[^>]*>')) {
        if ($link.Value -notmatch '(?i)\srel\s*=\s*(["''])stylesheet\1') { continue }
        if ($link.Value -match '(?i)\shref\s*=\s*(["''])(/_astro/[a-z0-9_.-]+\.css)\1') {
            'https://www.k4studios.com' + $Matches[2]
        }
    }
}

function Test-PublicWarmFile([string]$Url, [string]$PublishDirectory) {
    $uri = [Uri]$Url
    $pathname = [Uri]::UnescapeDataString($uri.AbsolutePath)
    # Live Expedition URLs can use the snapshot publisher even when the build has fallback HTML.
    if ($pathname -match '^/(?:\.netlify|api|admin|img|__k4[^/]*|internal|dl|track|_state|edge-event|Other/Expeditions)(?:/|$)' -or
        $pathname -match '[\\:*?"<>|\x00-\x1f]|(?:^|/)\.{1,2}(?:/|$)') {
        return $false
    }
    $path = Join-Path $PublishDirectory $pathname.Trim('/')
    if (Test-Path -LiteralPath (Join-Path $path 'index.html') -PathType Leaf) { return $true }
    if ($pathname.EndsWith('/')) { return $false }
    if ($pathname -match '\.(?:html|json|xml|txt)$' -or $pathname -match '^/_astro/[a-z0-9_.-]+\.css$') {
        return (Test-Path -LiteralPath $path -PathType Leaf)
    }
    return (Test-Path -LiteralPath ($path + '.html') -PathType Leaf)
}

function Invoke-PublicCacheWarm([string[]]$Urls, [string]$PublishDirectory) {
    Add-Type -AssemblyName System.Net.Http
    $handler = [Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $handler.UseCookies = $false
    $handler.AutomaticDecompression = [Net.DecompressionMethods]::GZip -bor [Net.DecompressionMethods]::Deflate
    $client = [Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(15)
    $queue = [Collections.Generic.List[string]]::new()
    $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
    foreach ($url in $Urls) {
        if ($seen.Add($url)) { $queue.Add($url) }
    }
    try {
        # Bound concurrent GETs and download the whole response so the CDN can store it.
        for ($offset = 0; $offset -lt $queue.Count; $offset = $last + 1) {
            $last = [Math]::Min($offset + 3, $queue.Count - 1)
            $pending = foreach ($url in $queue[$offset..$last]) {
                if (Test-PublicWarmFile $url $PublishDirectory) {
                    @{ url = $url; request = $client.GetAsync($url) }
                } else {
                    [ordered]@{ url = $url; status = 'skipped'; reason = 'No verified public build file or route uses the live Expedition publisher.' }
                }
            }
            foreach ($entry in $pending) {
                if (!$entry.request) { $entry; continue }
                $response = $null
                try {
                    $response = $entry.request.GetAwaiter().GetResult()
                    $code = [int]$response.StatusCode
                    $cache = if ($response.Headers.Contains('CF-Cache-Status')) { $response.Headers.GetValues('CF-Cache-Status') -join ', ' }
                    $ray = if ($response.Headers.Contains('CF-Ray')) { $response.Headers.GetValues('CF-Ray') -join ', ' }
                    $status = if ($code -ge 300 -and $code -lt 400) { 'redirect' }
                    elseif ($code -ne 200) { 'failed' }
                    elseif ($cache -in @('HIT', 'MISS', 'EXPIRED', 'REVALIDATED')) { 'fetched' }
                    else { 'unconfirmed' }
                    if ($code -eq 200 -and $entry.url -ceq 'https://www.k4studios.com/') {
                        $html = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
                        foreach ($stylesheet in (Get-HomepageStylesheetUrls $html)) {
                            if ($seen.Add($stylesheet)) { $queue.Add($stylesheet) }
                        }
                    }
                    [ordered]@{ url = $entry.url; status = $status; httpStatus = $code; cacheStatus = $cache; ray = $ray }
                } catch {
                    [ordered]@{ url = $entry.url; status = 'failed'; reason = 'Public GET failed or timed out.' }
                } finally {
                    if ($response) { $response.Dispose() }
                }
            }
        }
    } finally {
        $client.Dispose()
    }
}

if ($Homepage) {
    $results = @(Invoke-PublicCacheWarm @('https://www.k4studios.com/') (Join-Path $PSScriptRoot '../dist'))
    $results | ConvertTo-Json -Depth 3
    if ($results | Where-Object { $_.status -ne 'fetched' }) { Write-Warning 'Homepage cache warming was incomplete. See the per-URL results.' }
}
