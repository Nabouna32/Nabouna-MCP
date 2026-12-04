function ConvertFrom-NabounaLogLine {
    param(
        [Parameter(Mandatory)]
        [string]$Line
    )

    $event = $null
    try {
        $event = ConvertFrom-Json -InputObject $Line -ErrorAction Stop
    }
    catch {
        $event = $null
    }

    $time = Get-Date -Format "HH:mm:ss"
    $level = "INFO"
    $component = "TUNNEL"
    $message = $Line
    $toolName = ""
    $contextText = ""

    if ($null -ne $event) {
        foreach ($field in @("timestamp", "time", "ts")) {
            $property = $event.PSObject.Properties[$field]
            if ($null -ne $property -and $property.Value) {
                try {
                    $time = ([DateTimeOffset]::Parse([string]$property.Value)).ToLocalTime().ToString("HH:mm:ss")
                }
                catch {
                    # Une date invalide ne doit pas masquer l'événement.
                }
                break
            }
        }

        if ($event.level) { $level = ([string]$event.level).ToUpperInvariant() }
        if ($event.component) { $component = [string]$event.component }
        elseif ($event.logger) { $component = [string]$event.logger }

        if ($event.msg) { $message = [string]$event.msg }
        elseif ($event.message) { $message = [string]$event.message }
        elseif ($event.event) { $message = [string]$event.event }
        elseif ($event.callee) { $message = "Appel MCP" }
        else { $message = "Événement du tunnel" }

        $message = $message -replace '^\[?\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\]?\s*', ''
        $message = $message -replace '^\[?\d{2}:\d{2}:\d{2}(?:\.\d+)?\]?\s*', ''

        if ($message -match '^MCP (START|DONE|ERROR) tool=([A-Za-z0-9_.-]+)(?: duration=(\d+)ms)?$') {
            $component = "MCP"
            $phase = $Matches[1]
            if ($phase -eq "ERROR") { $level = "ERROR" }
            $toolName = $Matches[2]
            $message = switch ($phase) {
                "START" { "Début" }
                "DONE" { "Terminé" }
                "ERROR" { "Échec" }
            }
        }

        if ($event.operation) { $toolName = [string]$event.operation }

        $context = [ordered]@{}
        foreach ($field in @("tunnel_id", "client_instance_id", "request_id", "channel", "method", "status")) {
            $property = $event.PSObject.Properties[$field]
            if ($null -ne $property -and $property.Value) {
                $context[$field] = $property.Value
            }
        }
        if ($event.duration) {
            $duration = [string]$event.duration
            if ($component -eq "MCP" -and $toolName) {
                $context["durée"] = if ($duration -match 'ms$') { $duration } else { "$duration ms" }
            }
            else {
                $context["duration"] = $duration
            }
        }
        if ($context.Count -gt 0) {
            $contextText = (($context.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join "  ")
        }
    }
    else {
        if ($Line -match '\b(ERROR|FATAL)\b') { $level = "ERROR" }
        elseif ($Line -match '\b(WARN|WARNING)\b') { $level = "WARN" }
        elseif ($Line -match '\b(DEBUG|TRACE)\b') { $level = "DEBUG" }

        $message = $Line -replace '^\[?\d{2}:\d{2}:\d{2}(?:\.\d+)?\]?\s*', ''
        if ($message -match '^MCP (START|DONE|ERROR) tool=([A-Za-z0-9_.-]+)(?: duration=(\d+)ms)?$') {
            $component = "MCP"
            $phase = $Matches[1]
            if ($phase -eq "ERROR") { $level = "ERROR" }
            $toolName = $Matches[2]
            $message = switch ($phase) {
                "START" { "Début" }
                "DONE" { "Terminé" }
                "ERROR" { "Échec" }
            }
            if ($Matches[3]) { $contextText = "durée=$($Matches[3]) ms" }
        }
    }

    $message = $message -replace '(?i)((?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*)["'']?[^\s,"'']+', '$1[masqué]'
    if ($level -in @("ERROR", "FATAL")) { $component = "ERREUR" }

    [pscustomobject]@{
        Time = $time
        Level = $level
        Component = $component
        Message = $message
        ToolName = $toolName
        Context = $contextText
    }
}

function Write-NabounaLogLine {
    param(
        [Parameter(Mandatory)]
        [string]$Line
    )

    $entry = ConvertFrom-NabounaLogLine -Line $Line
    $levelColor = switch ($entry.Level) {
        { $_ -in @("ERROR", "FATAL") } { "Red"; break }
        { $_ -in @("WARN", "WARNING") } { "Yellow"; break }
        { $_ -in @("DEBUG", "TRACE") } { "DarkGray"; break }
        default { "Green" }
    }

    Write-Host $entry.Time -ForegroundColor Cyan -NoNewline
    Write-Host "  " -NoNewline
    Write-Host ($entry.Level.PadRight(5)) -ForegroundColor $levelColor -NoNewline
    Write-Host "  " -NoNewline
    if ($entry.Component) {
        Write-Host "[$($entry.Component)]" -ForegroundColor Magenta -NoNewline
        Write-Host " " -NoNewline
    }
    Write-Host $entry.Message -ForegroundColor Gray -NoNewline
    if ($entry.ToolName) {
        Write-Host "  " -NoNewline
        Write-Host $entry.ToolName -ForegroundColor Yellow -NoNewline
    }
    if ($entry.Context) {
        Write-Host "  $($entry.Context)" -ForegroundColor DarkGray -NoNewline
    }
    Write-Host ""
}

Export-ModuleMember -Function ConvertFrom-NabounaLogLine, Write-NabounaLogLine
