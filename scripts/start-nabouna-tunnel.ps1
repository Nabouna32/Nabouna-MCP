param(
    [string]$TunnelClientPath = "$env:USERPROFILE\Downloads\tunnel-client-v0.0.22-windows-amd64\tunnel-client.exe",
    [string]$Profile = "nabouna-mcp"
)

$ErrorActionPreference = "Stop"
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$node = Get-Command node.exe -ErrorAction Stop
if (-not (Test-Path -LiteralPath $TunnelClientPath -PathType Leaf)) {
    throw "Executable tunnel-client introuvable : $TunnelClientPath"
}

$denoLinkDirectory = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links"
if (Test-Path -LiteralPath (Join-Path $denoLinkDirectory "deno.exe") -PathType Leaf) {
    $env:PATH = "$denoLinkDirectory;$env:PATH"
}

$env:NABOUNA_MCP_TUNNEL_CLIENT = $TunnelClientPath
$env:NABOUNA_MCP_PROFILE = $Profile
$supervisor = Join-Path $PSScriptRoot "supervisor.mjs"
& $node.Source $supervisor $Profile
exit $LASTEXITCODE