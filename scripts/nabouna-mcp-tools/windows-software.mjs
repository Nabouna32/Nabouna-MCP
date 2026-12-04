import * as z from "zod/v4";

const REGISTRY_INVENTORY_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$items = [System.Collections.Generic.List[object]]::new()
$locations = @(
  [pscustomobject]@{ Hive = [Microsoft.Win32.RegistryHive]::LocalMachine; View = [Microsoft.Win32.RegistryView]::Registry64; Scope = 'machine'; ViewName = '64-bit' },
  [pscustomobject]@{ Hive = [Microsoft.Win32.RegistryHive]::LocalMachine; View = [Microsoft.Win32.RegistryView]::Registry32; Scope = 'machine'; ViewName = '32-bit' },
  [pscustomobject]@{ Hive = [Microsoft.Win32.RegistryHive]::CurrentUser; View = [Microsoft.Win32.RegistryView]::Registry64; Scope = 'user'; ViewName = '64-bit' },
  [pscustomobject]@{ Hive = [Microsoft.Win32.RegistryHive]::CurrentUser; View = [Microsoft.Win32.RegistryView]::Registry32; Scope = 'user'; ViewName = '32-bit' }
)
foreach ($location in $locations) {
  $baseKey = [Microsoft.Win32.RegistryKey]::OpenBaseKey($location.Hive, $location.View)
  try {
    $uninstallKey = $baseKey.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\Uninstall')
    if ($null -eq $uninstallKey) { continue }
    try {
      foreach ($subKeyName in $uninstallKey.GetSubKeyNames()) {
        $entry = $uninstallKey.OpenSubKey($subKeyName)
        if ($null -eq $entry) { continue }
        try {
          $displayName = $entry.GetValue('DisplayName')
          if ([string]::IsNullOrWhiteSpace([string]$displayName)) { continue }
          $estimatedSize = $entry.GetValue('EstimatedSize')
          $estimatedSizeKb = $null
          if ($null -ne $estimatedSize) {
            $parsedSize = 0.0
            if ([double]::TryParse([string]$estimatedSize, [ref]$parsedSize)) { $estimatedSizeKb = $parsedSize }
          }
          $items.Add([pscustomobject]@{
            registryId = $subKeyName
            name = [string]$displayName
            version = [string]$entry.GetValue('DisplayVersion')
            publisher = [string]$entry.GetValue('Publisher')
            installDate = [string]$entry.GetValue('InstallDate')
            estimatedSizeKb = $estimatedSizeKb
            scope = $location.Scope
            registryView = $location.ViewName
          })
        } finally {
          $entry.Dispose()
        }
      }
    } finally {
      $uninstallKey.Dispose()
    }
  } finally {
    $baseKey.Dispose()
  }
}
ConvertTo-Json -InputObject @($items.ToArray()) -Depth 4 -Compress
`;

const WINGET_RESOLVE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$command = Get-Command -Name 'winget.exe' -CommandType Application -ErrorAction SilentlyContinue
if ($null -eq $command) {
  [pscustomobject]@{ available = $false; path = $null; version = $null } | ConvertTo-Json -Compress
  exit 0
}
$versionOutput = & $command.Source --version
if ($LASTEXITCODE -ne 0) { throw "winget --version a échoué avec le code $LASTEXITCODE." }
[pscustomobject]@{ available = $true; path = $command.Source; version = ($versionOutput -join "`n").Trim() } | ConvertTo-Json -Compress
`;

function parseJsonOutput(result, label) {
  if (result.exitCode !== 0) {
    const details = [result.stderr, result.stdout].filter(Boolean).join("\n");
    throw new Error(`${label} a échoué (code ${result.exitCode}) : ${details}`);
  }
  try {
    return JSON.parse(result.stdout.trim());
  } catch (error) {
    throw new Error(`${label} n'a pas retourné un JSON valide : ${error.message}`);
  }
}

async function resolveWinget(runExecutable) {
  const result = await runExecutable("pwsh.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", WINGET_RESOLVE_SCRIPT]);
  const status = parseJsonOutput(result, "Détection de Windows Package Manager");
  if (status.available !== true || typeof status.path !== "string" || status.path.length === 0) {
    throw new Error("Windows Package Manager (winget) n'est pas disponible pour ce compte Windows.");
  }
  return status;
}

function normalizeInventory(entries) {
  const unique = new Map();
  for (const entry of entries) {
    const key = [entry.scope, entry.name, entry.version, entry.publisher].map((value) => String(value ?? "").trim().toLocaleLowerCase()).join("|");
    const current = unique.get(key);
    if (current === undefined) {
      unique.set(key, {
        name: entry.name,
        version: entry.version || null,
        publisher: entry.publisher || null,
        installDate: entry.installDate || null,
        estimatedSizeMB: Number.isFinite(entry.estimatedSizeKb) ? Math.round((entry.estimatedSizeKb / 1024) * 100) / 100 : null,
        scope: entry.scope,
        registryViews: [entry.registryView],
        registryIds: [entry.registryId],
        source: "windows-uninstall-registry",
      });
      continue;
    }
    if (!current.registryViews.includes(entry.registryView)) current.registryViews.push(entry.registryView);
    if (!current.registryIds.includes(entry.registryId)) current.registryIds.push(entry.registryId);
    if (current.installDate === null && entry.installDate) current.installDate = entry.installDate;
    if (current.estimatedSizeMB === null && Number.isFinite(entry.estimatedSizeKb)) {
      current.estimatedSizeMB = Math.round((entry.estimatedSizeKb / 1024) * 100) / 100;
    }
  }
  return [...unique.values()].sort((left, right) => left.name.localeCompare(right.name, "fr", { sensitivity: "base" }));
}

export async function registerTools(server, context) {
  const { runExecutable, structuredTextResult } = context;

  server.registerTool("windows_list_installed_software", {
    description: "Inventorie les logiciels déclarés dans les clés de désinstallation Windows 64 bits, 32 bits et utilisateur courant. Retourne les sources registre et les champs disponibles, sans chaînes de désinstallation ni chemins personnels.",
    inputSchema: z.object({}),
  }, async () => {
    const result = await runExecutable("pwsh.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", REGISTRY_INVENTORY_SCRIPT]);
    const entries = parseJsonOutput(result, "Inventaire du registre Windows");
    if (!Array.isArray(entries)) throw new Error("L'inventaire du registre Windows n'a pas retourné une liste.");
    const software = normalizeInventory(entries);
    return structuredTextResult({
      source: "Windows Uninstall registry",
      registryViews: ["HKLM 64-bit", "HKLM 32-bit", "HKCU 64-bit", "HKCU 32-bit"],
      count: software.length,
      software,
      limitations: ["Les applications portables et les logiciels sans entrée de désinstallation peuvent être absents.", "La taille est indicative et n'est disponible que si le programme l'a déclarée."],
    });
  });

  server.registerTool("windows_package_manager_status", {
    description: "Vérifie si Windows Package Manager (winget) est accessible pour le compte Windows courant et retourne son chemin et sa version.",
    inputSchema: z.object({}),
  }, async () => {
    const result = await runExecutable("pwsh.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", WINGET_RESOLVE_SCRIPT]);
    return structuredTextResult(parseJsonOutput(result, "Détection de Windows Package Manager"));
  });

  server.registerTool("windows_list_winget_packages", {
    description: "Liste les paquets reconnus par Windows Package Manager sur cette machine. La sortie brute est conservée pour éviter de perdre les colonnes ou états propres à la version de winget.",
    inputSchema: z.object({
      source: z.string().min(1).optional(),
    }),
  }, async ({ source }) => {
    const winget = await resolveWinget(runExecutable);
    const args = ["list", "--accept-source-agreements", "--disable-interactivity"];
    if (source !== undefined) args.push("--source", source);
    const result = await runExecutable(winget.path, args);
    return structuredTextResult({
      packageManager: "winget",
      version: winget.version,
      source: source ?? null,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
    });
  });

  server.registerTool("windows_search_software", {
    description: "Recherche des paquets dans les sources Windows Package Manager sans installer ni modifier le système.",
    inputSchema: z.object({
      query: z.string().min(1),
      source: z.string().min(1).default("winget"),
      exact: z.boolean().default(false),
      count: z.number().int().positive().optional(),
    }),
  }, async ({ query, source, exact, count }) => {
    const winget = await resolveWinget(runExecutable);
    const args = ["search", "--query", query, "--source", source, "--accept-source-agreements", "--disable-interactivity"];
    if (exact) args.push("--exact");
    if (count !== undefined) args.push("--count", String(count));
    const result = await runExecutable(winget.path, args);
    return structuredTextResult({
      packageManager: "winget",
      version: winget.version,
      query,
      source,
      exact,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
    });
  });

  server.registerTool("windows_show_software", {
    description: "Affiche les métadonnées d'un paquet winget identifié exactement, sans installer ni modifier le système.",
    inputSchema: z.object({
      id: z.string().min(1),
      source: z.string().min(1).default("winget"),
      version: z.string().min(1).optional(),
    }),
  }, async ({ id, source, version }) => {
    const winget = await resolveWinget(runExecutable);
    const args = ["show", "--id", id, "--exact", "--source", source, "--accept-source-agreements", "--disable-interactivity"];
    if (version !== undefined) args.push("--version", version);
    const result = await runExecutable(winget.path, args);
    return structuredTextResult({
      packageManager: "winget",
      version: winget.version,
      id,
      source,
      requestedVersion: version ?? null,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
    });
  });
}
