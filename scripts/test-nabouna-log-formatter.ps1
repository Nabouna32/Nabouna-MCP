$ErrorActionPreference = "Stop"
Import-Module (Join-Path $PSScriptRoot "nabouna-log-formatter.psm1") -Force

function Assert-Equal {
    param([string]$Name, $Actual, $Expected)
    if ($Actual -ne $Expected) {
        throw "$Name : attendu '$Expected', reçu '$Actual'."
    }
}

$mcp = ConvertFrom-NabounaLogLine -Line '{"timestamp":"2026-12-04T22:37:45.000+01:00","level":"INFO","component":"MCP","message":"Debut","operation":"run_powershell","duration":517}'
Assert-Equal "Composant MCP" $mcp.Component "MCP"
Assert-Equal "Niveau MCP" $mcp.Level "INFO"
Assert-Equal "Message MCP" $mcp.Message "Debut"
Assert-Equal "Nom de l'outil" $mcp.ToolName "run_powershell"
Assert-Equal "Durée MCP" $mcp.Context "durée=517 ms"

$dispatcher = ConvertFrom-NabounaLogLine -Line '{"timestamp":"2026-12-04T22:37:44.000+01:00","level":"INFO","component":"dispatcher","message":"dispatcher acknowledged notification with control plane","tunnel_id":"tunnel-test","client_instance_id":"client-test","request_id":"request-test","channel":"main"}'
Assert-Equal "Composant dispatcher" $dispatcher.Component "dispatcher"
if ($dispatcher.Context -notmatch "tunnel_id=tunnel-test") { throw "Le tunnel_id est absent du contexte." }
if ($dispatcher.Context -notmatch "client_instance_id=client-test") { throw "Le client_instance_id est absent du contexte." }
if ($dispatcher.Context -notmatch "request_id=request-test") { throw "Le request_id est absent du contexte." }

$errorEntry = ConvertFrom-NabounaLogLine -Line '{"level":"ERROR","component":"TUNNEL","message":"Échec de connexion"}'
Assert-Equal "Composant erreur" $errorEntry.Component "ERREUR"
Assert-Equal "Niveau erreur" $errorEntry.Level "ERROR"

$plain = ConvertFrom-NabounaLogLine -Line "WARN connexion lente"
Assert-Equal "Journal non JSON" $plain.Level "WARN"

Write-Output "OK format terminal : événements MCP, contexte dispatcher, erreurs et lignes non JSON"
