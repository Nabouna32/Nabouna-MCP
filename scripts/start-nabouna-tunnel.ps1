param(
    [string]$TunnelClientPath = "$env:USERPROFILE\Downloads\tunnel-client-v0.0.22-windows-amd64\tunnel-client.exe",
    [string]$Profile = "nabouna-mcp",
    [string]$ProfileDirectory = (Join-Path $env:APPDATA "tunnel-client")
)

$ErrorActionPreference = "Stop"
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$node = Get-Command node.exe -ErrorAction Stop
if (-not (Test-Path -LiteralPath $TunnelClientPath -PathType Leaf)) {
    throw "Executable tunnel-client introuvable : $TunnelClientPath"
}
if (-not (Test-Path -LiteralPath $ProfileDirectory -PathType Container)) {
    throw "Dossier de profils tunnel-client introuvable : $ProfileDirectory"
}

$profilePath = Join-Path $ProfileDirectory "$Profile.yaml"
if (-not (Test-Path -LiteralPath $profilePath -PathType Leaf)) {
    throw "Profil tunnel introuvable : $profilePath"
}

$denoLinkDirectory = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links"
if (Test-Path -LiteralPath (Join-Path $denoLinkDirectory "deno.exe") -PathType Leaf) {
    $env:PATH = "$denoLinkDirectory;$env:PATH"
}

$env:TUNNEL_CLIENT_PROFILE_DIR = $ProfileDirectory
$tunnelArguments = @("run", "--profile", $Profile, "--profile-dir", $ProfileDirectory, "--log.format", "json")
$env:NABOUNA_MCP_TUNNEL_ARGUMENTS = ConvertTo-Json -InputObject $tunnelArguments -Compress
$env:NABOUNA_MCP_TUNNEL_CLIENT = $TunnelClientPath
$env:NABOUNA_MCP_PROFILE = $Profile
$supervisor = Join-Path $PSScriptRoot "supervisor.mjs"

$secureKey = $null
$keyPointer = [IntPtr]::Zero
$temporaryKey = [string]::IsNullOrWhiteSpace($env:CONTROL_PLANE_API_KEY)
try {
    if ($temporaryKey) {
        $secureKey = Read-Host "Clé d'authentification du tunnel" -AsSecureString
        if ($secureKey.Length -eq 0) {
            throw "La clé d'authentification du tunnel est vide."
        }
        $keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
        $env:CONTROL_PLANE_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
    }

    & $node.Source $supervisor $Profile
    $exitCode = $LASTEXITCODE
}
finally {
    if ($temporaryKey) {
        Remove-Item Env:CONTROL_PLANE_API_KEY -ErrorAction SilentlyContinue
    }
    if ($keyPointer -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer)
    }
    if ($null -ne $secureKey) {
        $secureKey.Dispose()
    }
}

exit $exitCode
