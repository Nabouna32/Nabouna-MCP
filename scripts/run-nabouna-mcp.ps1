$ErrorActionPreference = "Stop"
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$node = Get-Command node.exe -ErrorAction Stop
$env:NABOUNA_MCP_SUPERVISED = "1"
$server = Join-Path $PSScriptRoot "run-nabouna-mcp.mjs"
& $node.Source $server
exit $LASTEXITCODE