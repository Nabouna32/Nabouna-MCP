import { McpServer } from "@modelcontextprotocol/server";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { finished } from "node:stream/promises";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { getProcessStoreDirectory, persistProcessSession, removePersistedProcessSession, restoreProcessSessions } from "./nabouna-mcp-internal/process-store.mjs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod/v4";
import { registerTools as registerToolManagerTools } from "./nabouna-mcp-tools/tool-manager.mjs";
import { registerTools as registerWorkspaceTools } from "./nabouna-mcp-tools/workspaces.mjs";

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const INITIAL_WORKSPACE_ROOT = await realpath(path.resolve(SCRIPT_DIRECTORY, ".."));
let WORKSPACE_ROOT = INITIAL_WORKSPACE_ROOT;
const SERVER_VERSION = "0.16.0";
const registeredToolNames = new Set();

const EXCLUDED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  ".next",
  ".vercel",
  ".wrangler",
  "coverage",
  "playwright-report",
  "test-results",
]);

const PROCESS_LOG_DIRECTORY = getProcessStoreDirectory();
const NPM_CLI_PATH = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
const processSessions = new Map();

function persistProcessSessionState(session) {
  const operation = session.persistence.then(() =>
    persistProcessSession(PROCESS_LOG_DIRECTORY, session),
  );
  session.persistence = operation;
  return operation;
}

function processSessionSnapshot(session) {
  return {
    id: session.id,
    executable: session.executable,
    arguments: session.arguments ?? [],
    workingDirectory: session.cwd === session.workspaceRoot ? "." : path.relative(session.workspaceRoot, session.cwd),
    pid: session.pid,
    logAvailable: true,
    state: session.state,
    running: session.state === "starting" || session.state === "running",
    exitCode: session.exitCode,
    signal: session.signal,
    error: session.error,
    startedAt: session.startedAt,
    spawnedAt: session.spawnedAt,
    finishedAt: session.finishedAt,
  };
}

function isProcessActive(session) {
  return session.state === "starting" || session.state === "running";
}

function isProcessComplete(session) {
  return session.state === "succeeded" || session.state === "failed" || session.state === "cancelled" || session.state === "interrupted";
}

function releaseProcessStopRequest(session) {
  session.stopRequested = false;
  if (session.state === "starting" && session.spawnedAt !== null) session.state = "running";
}
await mkdir(PROCESS_LOG_DIRECTORY, { recursive: true });
for (const session of await restoreProcessSessions(PROCESS_LOG_DIRECTORY)) {
  processSessions.set(session.id, session);
}

function isInsideWorkspace(candidate) {
  const relative = path.relative(WORKSPACE_ROOT, candidate);

  return relative === "" ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative));
}

function isSensitivePath(relativePath) {
  const segments = relativePath.split(/[\\/]/);
  const lastSegment = segments.at(-1);
  const filename = lastSegment === undefined ? "" : lastSegment.toLowerCase();

  if (segments.some((segment) => EXCLUDED_DIRECTORIES.has(segment.toLowerCase()))) {
    return true;
  }

  if (segments.some((segment) => /^\.env(?:\.|$)/i.test(segment))) {
    return true;
  }

  if (
    filename === ".npmrc" ||
    filename === ".git-credentials" ||
    filename === "id_rsa" ||
    filename === "id_ed25519" ||
    /^credentials(?:\.|$)/i.test(filename) ||
    /^secrets(?:\.|$)/i.test(filename) ||
    /\.(?:pem|key|p12|pfx)$/i.test(filename)
  ) {
    return true;
  }

  return false;
}

function resolveWorkspacePath(relativePath) {
  if (
    typeof relativePath !== "string" ||
    relativePath.length === 0 ||
    relativePath.includes("\0") ||
    relativePath.includes(":") ||
    path.isAbsolute(relativePath) ||
    /^[a-zA-Z]:/.test(relativePath)
  ) {
    throw new Error("Chemin relatif au workspace actif invalide.");
  }

  const segments = relativePath.split(/[\\/]/);

  if (segments.some((segment) => segment === "..")) {
    throw new Error("Les chemins contenant '..' sont interdits.");
  }

  const candidate = path.resolve(WORKSPACE_ROOT, relativePath);

  if (!isInsideWorkspace(candidate)) {
    throw new Error("Le chemin sort du workspace actif.");
  }

  if (isSensitivePath(path.relative(WORKSPACE_ROOT, candidate))) {
    throw new Error("Ce chemin est protégé et ne peut pas être consulté.");
  }

  return candidate;
}

async function resolveExistingPath(relativePath) {
  const candidate = resolveWorkspacePath(relativePath);
  const canonicalPath = await realpath(candidate);

  if (!isInsideWorkspace(canonicalPath)) {
    throw new Error("Le chemin réel sort du workspace actif.");
  }

  if (isSensitivePath(path.relative(WORKSPACE_ROOT, canonicalPath))) {
    throw new Error("La cible réelle est protégée.");
  }

  return canonicalPath;
}

function textResult(value) {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  };
}

function structuredTextResult(value) {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
    structuredContent: value,
  };
}

async function runExecutable(executable, args, { timeoutMs = 0, cwd = WORKSPACE_ROOT, env = process.env, shell = false } = {}) {
  return await new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd,
      env,
      shell,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    let timedOut = false;
    let settled = false;
    let timeout;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      resolve({
        ...result,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        timedOut,
      });
    };

    child.stdout.on("data", (chunk) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk) => stderrChunks.push(chunk));

    if (timeoutMs > 0) {
      timeout = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, timeoutMs);
    }

    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      reject(error);
    });

    child.once("close", (code, signal) => {
      finish({ exitCode: code, signal });
    });
  });
}

const server = new McpServer({
  name: "Nabouna-MCP",
  version: SERVER_VERSION,
});

const registerTool = server.registerTool.bind(server);
server.registerTool = (name, config, handler) => {
  registeredToolNames.add(name);
  return registerTool(name, config, async (args, extra) => {
  const startedAt = Date.now();
  process.stderr.write("MCP START tool=" + name + "\n");
  try {
    const result = await handler(args, extra);
    process.stderr.write("MCP DONE tool=" + name + " duration=" + (Date.now() - startedAt) + "ms\n");
    return result;
  } catch (error) {
    process.stderr.write("MCP ERROR tool=" + name + " duration=" + (Date.now() - startedAt) + "ms\n");
    throw error;
  }
  });
};

server.registerTool(
  "server_info",
  {
    description: "Informations sur le serveur MCP local et le workspace actif.",
    inputSchema: z.object({}),
  },
  async () => structuredTextResult({
    name: "Nabouna-MCP",
    version: SERVER_VERSION,
    workspace: WORKSPACE_ROOT,
    capabilities: [...registeredToolNames].sort(),
    access: "full-local-command-execution",
  }),
);

server.registerTool(
  "list_files",
  {
    description: "Liste récursivement les fichiers du workspace actif, sans parcourir les dossiers protégés.",
    inputSchema: z.object({
      path: z.string().default("."),
      maxDepth: z.number().int().min(0).default(Number.MAX_SAFE_INTEGER),
    }),
  },
  async ({ path: relativePath, maxDepth }) => {
    const directory = await resolveExistingPath(relativePath);
    const directoryInfo = await stat(directory);

    if (!directoryInfo.isDirectory()) {
      throw new Error("Le chemin demandé n'est pas un dossier.");
    }

    const files = [];
    async function walk(currentDirectory, depth) {

      const entries = await readdir(currentDirectory, { withFileTypes: true });

      for (const entry of entries) {
        const absolutePath = path.join(currentDirectory, entry.name);
        const relative = path.relative(WORKSPACE_ROOT, absolutePath);

        if (isSensitivePath(relative) || entry.isSymbolicLink()) {
          continue;
        }

        if (entry.isDirectory()) {
          if (depth < maxDepth) {
            await walk(absolutePath, depth + 1);
          }
          continue;
        }

        if (entry.isFile()) {
          files.push(relative.replaceAll(path.sep, "/"));
        }
      }
    }

    await walk(directory, 0);

    return textResult({
      directory: path.relative(WORKSPACE_ROOT, directory) || ".",
      count: files.length,
      files,
    });
  },
);

server.registerTool(
  "read_file",
  {
    description: "Lit un fichier texte non sensible du workspace actif.",
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    outputSchema: z.object({
      path: z.string(),
      size: z.number(),
      content: z.string(),
    }),
  },
  async ({ path: relativePath }) => {
    const filePath = await resolveExistingPath(relativePath);
    const info = await stat(filePath);

    if (!info.isFile()) {
      throw new Error("Le chemin demandé n'est pas un fichier.");
    }

    const content = await readFile(filePath, "utf8");

    if (content.includes("\0")) {
      throw new Error("Le fichier semble être binaire.");
    }

    return structuredTextResult({
      path: path.relative(WORKSPACE_ROOT, filePath).replaceAll(path.sep, "/"),
      size: info.size,
      content,
    });
  },
);

server.registerTool(
  "write_file",
  {
    description: "Crée ou modifie un fichier texte non sensible dans le workspace actif.",
    inputSchema: z.object({
      path: z.string().min(1),
      content: z.string(),
    }),
    outputSchema: z.object({
      path: z.string(),
      size: z.number(),
      created: z.boolean(),
    }),
  },
  async ({ path: relativePath, content }) => {
    const filePath = resolveWorkspacePath(relativePath);
    const relative = path.relative(WORKSPACE_ROOT, filePath);
    const segments = relative.split(path.sep);
    let current = WORKSPACE_ROOT;

    for (const segment of segments.slice(0, -1)) {
      current = path.join(current, segment);
      const info = await lstat(current);

      if (info.isSymbolicLink() || !info.isDirectory()) {
        throw new Error("Le dossier parent est invalide ou symbolique.");
      }
    }

    let created = false;

    try {
      const existing = await lstat(filePath);

      if (existing.isSymbolicLink() || !existing.isFile()) {
        throw new Error("La cible doit être un fichier ordinaire, sans lien symbolique.");
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      created = true;
    }

    await writeFile(filePath, content, {
      encoding: "utf8",
      flag: "w",
    });

    const info = await stat(filePath);

    return structuredTextResult({
      path: relative.replaceAll(path.sep, "/"),
      size: info.size,
      created,
    });
  },
);
server.registerTool(
  "delete_file",
  {
    description: "Supprime un fichier ordinaire non sensible du workspace actif.",
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    outputSchema: z.object({
      path: z.string(),
      size: z.number(),
      deleted: z.boolean(),
    }),
  },
  async ({ path: relativePath }) => {
    const filePath = resolveWorkspacePath(relativePath);
    const relative = path.relative(WORKSPACE_ROOT, filePath);
    const segments = relative.split(path.sep);
    let current = WORKSPACE_ROOT;

    for (const segment of segments.slice(0, -1)) {
      current = path.join(current, segment);
      const parentInfo = await lstat(current);

      if (parentInfo.isSymbolicLink() || !parentInfo.isDirectory()) {
        throw new Error("Le dossier parent est invalide ou symbolique.");
      }
    }

    const info = await lstat(filePath);

    if (info.isSymbolicLink() || !info.isFile()) {
      throw new Error("La cible doit être un fichier ordinaire, sans lien symbolique.");
    }

    await unlink(filePath);

    return structuredTextResult({
      path: relative.replaceAll(path.sep, "/"),
      size: info.size,
      deleted: true,
    });
  },
);

server.registerTool(
  "delete_path",
  {
    description: "Supprime un fichier ou un dossier ordinaire du workspace actif, avec son contenu.",
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    outputSchema: z.object({
      path: z.string(),
      type: z.enum(["file", "directory"]),
      deleted: z.boolean(),
    }),
  },
  async ({ path: relativePath }) => {
    const targetPath = resolveWorkspacePath(relativePath);
    const relative = path.relative(WORKSPACE_ROOT, targetPath);

    if (relative === "") {
      throw new Error("La racine du workspace actif ne peut pas être supprimée.");
    }

    async function validateTree(candidate) {
      const info = await lstat(candidate);

      if (info.isSymbolicLink()) {
        throw new Error("La suppression d'un arbre contenant un lien symbolique est interdite.");
      }

      if (info.isDirectory()) {
        const entries = await readdir(candidate, { withFileTypes: true });

        for (const entry of entries) {
          const childPath = path.join(candidate, entry.name);
          const childRelative = path.relative(WORKSPACE_ROOT, childPath);

          if (isSensitivePath(childRelative)) {
            throw new Error("Le dossier contient un chemin protégé ; aucune suppression effectuée.");
          }

          await validateTree(childPath);
        }

        return "directory";
      }

      if (info.isFile()) return "file";

      throw new Error("Type de fichier non pris en charge ; aucune suppression effectuée.");
    }

    const type = await validateTree(targetPath);

    await rm(targetPath, {
      recursive: true,
      force: false,
      maxRetries: 0,
    });

    return structuredTextResult({
      path: relative.replaceAll(path.sep, "/"),
      type,
      deleted: true,
    });
  },
);

server.registerTool(
  "move_path",
  {
    description: "Déplace ou renomme un fichier ou un dossier dans le workspace actif.",
    inputSchema: z.object({
      source: z.string().min(1),
      destination: z.string().min(1),
    }),
    outputSchema: z.object({
      source: z.string(),
      destination: z.string(),
      type: z.enum(["file", "directory"]),
      moved: z.boolean(),
    }),
  },
  async ({ source: sourceRelative, destination: destinationRelative }) => {
    const sourcePath = resolveWorkspacePath(sourceRelative);
    const destinationPath = resolveWorkspacePath(destinationRelative);
    const sourceName = path.relative(WORKSPACE_ROOT, sourcePath);
    const destinationName = path.relative(WORKSPACE_ROOT, destinationPath);

    if (sourceName === "" || destinationName === "") {
      throw new Error("La racine du workspace actif ne peut pas être déplacée ni remplacée.");
    }

    async function validateParents(candidate) {
      const segments = path.relative(WORKSPACE_ROOT, path.dirname(candidate)).split(path.sep);
      let current = WORKSPACE_ROOT;

      for (const segment of segments) {
        if (!segment || segment === ".") continue;
        current = path.join(current, segment);
        const info = await lstat(current);

        if (info.isSymbolicLink() || !info.isDirectory()) {
          throw new Error("Un dossier parent est invalide ou symbolique.");
        }
      }
    }

    await validateParents(sourcePath);
    await validateParents(destinationPath);

    async function validateTree(candidate) {
      const relative = path.relative(WORKSPACE_ROOT, candidate);

      if (isSensitivePath(relative)) {
        throw new Error("L'arbre contient un chemin protégé.");
      }

      const info = await lstat(candidate);

      if (info.isSymbolicLink()) {
        throw new Error("Les arbres contenant des liens symboliques ne peuvent pas être déplacés.");
      }

      if (info.isDirectory()) {
        const entries = await readdir(candidate, { withFileTypes: true });

        for (const entry of entries) {
          await validateTree(path.join(candidate, entry.name));
        }

        return "directory";
      }

      if (info.isFile()) return "file";

      throw new Error("Type de fichier non pris en charge.");
    }

    const type = await validateTree(sourcePath);
    const destinationParent = path.dirname(destinationPath);
    const destinationBase = path.basename(destinationPath);
    const destinationEntries = await readdir(destinationParent);
    const destinationExists = destinationEntries.some((entry) =>
      process.platform === "win32"
        ? entry.toLowerCase() === destinationBase.toLowerCase()
        : entry === destinationBase
    );

    if (destinationExists) {
      throw new Error("La destination existe déjà ; aucun remplacement automatique.");
    }

    const relativeSourceToDestination = path.relative(sourcePath, destinationPath);

    if (type === "directory" &&
      relativeSourceToDestination !== "" &&
      !relativeSourceToDestination.startsWith(`..${path.sep}`) &&
      relativeSourceToDestination !== ".." &&
      !path.isAbsolute(relativeSourceToDestination)) {
      throw new Error("Un dossier ne peut pas être déplacé à l'intérieur de lui-même.");
    }

    await rename(sourcePath, destinationPath);

    return structuredTextResult({
      source: sourceName.replaceAll(path.sep, "/"),
      destination: destinationName.replaceAll(path.sep, "/"),
      type,
      moved: true,
    });
  },
);

server.registerTool(
  "create_directory",
  {
    description: "Crée un dossier et ses parents manquants dans le workspace actif.",
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    outputSchema: z.object({
      path: z.string(),
      created: z.boolean(),
    }),
  },
  async ({ path: relativePath }) => {
    const targetPath = resolveWorkspacePath(relativePath);
    const relative = path.relative(WORKSPACE_ROOT, targetPath);

    if (relative === "") {
      throw new Error("La racine du workspace actif existe déjà.");
    }

    let current = WORKSPACE_ROOT;
    let created = false;

    for (const segment of relative.split(path.sep)) {
      current = path.join(current, segment);

      try {
        const info = await lstat(current);

        if (info.isSymbolicLink() || !info.isDirectory()) {
          throw new Error("Un élément du chemin existe mais n'est pas un dossier ordinaire.");
        }
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        await mkdir(current);
        created = true;
      }
    }

    return structuredTextResult({
      path: relative.replaceAll(path.sep, "/"),
      created,
    });
  },
);

server.registerTool(
  "run_powershell",
  {
    description: "Exécute librement une commande PowerShell 7 sur cette machine depuis le dossier de travail sélectionné dans le workspace actif. Aucun délai ni plafond de sortie par défaut. Les commandes peuvent accéder à l'ensemble de la machine.",
    inputSchema: z.object({
      command: z.string().min(1),
      workingDirectory: z.string().default("."),
      timeoutMs: z.number().int().positive().optional(),
    }),
  },
  async ({ command, workingDirectory, timeoutMs }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    const directoryInfo = await stat(cwd);
    if (!directoryInfo.isDirectory()) throw new Error("Le répertoire de travail doit être un dossier.");
    const args = ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command];
    const options = { cwd, ...(timeoutMs === undefined ? {} : { timeoutMs }) };
    const result = await runExecutable("pwsh.exe", args, options);
    return structuredTextResult(result);
  },
);

server.registerTool(
  "git_status",
  {
    description: "Affiche l'état Git complet du workspace actif.",
    inputSchema: z.object({}),
  },
  async () => structuredTextResult(await runExecutable(
    "git.exe",
    ["status", "--short", "--branch", "--untracked-files=all"],
  )),
);

server.registerTool(
  "git_diff",
  {
    description: "Affiche les différences Git, indexées ou non, sans limite locale de sortie.",
    inputSchema: z.object({
      staged: z.boolean().default(false),
      path: z.string().optional(),
    }),
  },
  async ({ staged, path: relativePath }) => {
    const args = ["diff", "--no-ext-diff", "--no-textconv", "--no-color"];
    if (staged) args.push("--cached");
    args.push("--");
    if (relativePath !== undefined) {
      const targetPath = resolveWorkspacePath(relativePath);
      args.push(path.relative(WORKSPACE_ROOT, targetPath) || ".");
    }
    return structuredTextResult(await runExecutable("git.exe", args));
  },
);

server.registerTool(
  "git_log",
  {
    description: "Consulte l'historique Git avec les options natives de Git.",
    inputSchema: z.object({
      arguments: z.array(z.string()).default(["-20", "--oneline", "--decorate"]),
    }),
  },
  async ({ arguments: gitArguments }) => structuredTextResult(await runExecutable(
    "git.exe",
    ["log", ...gitArguments],
  )),
);

server.registerTool(
  "git_branch",
  {
    description: "Liste les branches Git locales et distantes.",
    inputSchema: z.object({}),
  },
  async () => structuredTextResult(await runExecutable(
    "git.exe",
    ["branch", "--all", "--verbose", "--no-abbrev"],
  )),
);

server.registerTool(
  "git_remote",
  {
    description: "Affiche les dépôts distants Git configurés.",
    inputSchema: z.object({}),
  },
  async () => structuredTextResult(await runExecutable(
    "git.exe",
    ["remote", "--verbose"],
  )),
);

server.registerTool(
  "git_show",
  {
    description: "Affiche un commit, un objet ou un contenu Git via git show.",
    inputSchema: z.object({
      reference: z.string().min(1),
      path: z.string().optional(),
    }),
  },
  async ({ reference, path: relativePath }) => {
    const args = ["show", "--no-ext-diff", "--no-color", reference];
    if (relativePath !== undefined) {
      const targetPath = resolveWorkspacePath(relativePath);
      args.push("--", path.relative(WORKSPACE_ROOT, targetPath) || ".");
    }
    return structuredTextResult(await runExecutable("git.exe", args));
  },
);

server.registerTool(
  "run_command",
  {
    description: "Exécute un programme local avec ses arguments, sans shell intermédiaire ni limite de durée ou de sortie par défaut.",
    inputSchema: z.object({
      executable: z.string().min(1),
      arguments: z.array(z.string()).default([]),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
      timeoutMs: z.number().int().positive().optional(),
    }),
  },
  async ({ executable, arguments: commandArguments, workingDirectory, environment, timeoutMs }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    const info = await stat(cwd);
    if (!info.isDirectory()) throw new Error("Le répertoire de travail doit être un dossier.");
    return structuredTextResult(await runExecutable(executable, commandArguments, {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    }));
  },
);

server.registerTool(
  "git_command",
  {
    description: "Exécute toute commande Git dans le workspace actif. Couvre branches, tags, refs, commits, stash, rebase, cherry-pick, push, pull, fetch et opérations avancées.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
    }),
  },
  async ({ arguments: gitArguments, workingDirectory }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    return structuredTextResult(await runExecutable("git.exe", gitArguments, { cwd }));
  },
);

server.registerTool(
  "github_command",
  {
    description: "Exécute GitHub CLI authentifié via gh.exe résolu dans PATH. Donne accès aux PR, issues, branches distantes, releases, Actions, secrets/variables autorisés, paramètres du dépôt et à l'API via gh api, selon les permissions du compte.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
    }),
  },
  async ({ arguments: ghArguments, workingDirectory }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    return structuredTextResult(await runExecutable("gh.exe", ghArguments, { cwd }));
  },
);

server.registerTool(
  "start_process",
  {
    description: "Démarre un processus local persistant avec un identifiant, un état suivi et des journaux stdout/stderr consultables séparément.",
    inputSchema: z.object({
      executable: z.string().min(1),
      arguments: z.array(z.string()).default([]),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ executable, arguments: commandArguments, workingDirectory, environment }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    const info = await stat(cwd);
    if (!info.isDirectory()) throw new Error("Le répertoire de travail doit être un dossier.");
    const id = randomUUID();
    const logPath = path.join(PROCESS_LOG_DIRECTORY, `${id}.log`);
    const stdoutLogPath = path.join(PROCESS_LOG_DIRECTORY, `${id}.stdout.log`);
    const stderrLogPath = path.join(PROCESS_LOG_DIRECTORY, `${id}.stderr.log`);
    await Promise.all([writeFile(logPath, ""), writeFile(stdoutLogPath, ""), writeFile(stderrLogPath, "")]);
    let resolveCompletion;
    const completion = new Promise((resolve) => {
      resolveCompletion = resolve;
    });
    const session = {
      id,
      executable,
      arguments: commandArguments,
      cwd,
      workspaceRoot: WORKSPACE_ROOT,
      pid: null,
      child: null,
      logPath,
      stdoutLogPath,
      stderrLogPath,
      completion,
      persistence: Promise.resolve(),
      startedAt: new Date().toISOString(),
      spawnedAt: null,
      finishedAt: null,
      state: "starting",
      exitCode: null,
      signal: null,
      error: null,
      stopRequested: false,
      stopConfirmed: false,
    };
    processSessions.set(id, session);
    try {
      await persistProcessSessionState(session);
    } catch (error) {
      processSessions.delete(id);
      throw error;
    }

    let child;
    try {
      child = spawn(executable, commandArguments, {
        cwd,
        env: environment === undefined ? process.env : { ...process.env, ...environment },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      session.error = error.message;
      session.finishedAt = new Date().toISOString();
      session.state = "failed";
      await persistProcessSessionState(session);
      resolveCompletion(processSessionSnapshot(session));
      return structuredTextResult(processSessionSnapshot(session));
    }
    session.child = child;
    session.pid = child.pid;
    const logStream = createWriteStream(logPath, { flags: "a" });
    const stdoutLogStream = createWriteStream(stdoutLogPath, { flags: "a" });
    const stderrLogStream = createWriteStream(stderrLogPath, { flags: "a" });
    child.stdout.pipe(stdoutLogStream);
    child.stdout.pipe(logStream, { end: false });
    child.stderr.pipe(stderrLogStream);
    child.stderr.pipe(logStream, { end: false });

    for (const stream of [logStream, stdoutLogStream, stderrLogStream]) {
      stream.on("error", (error) => {
        session.error = error.message;
      });
    }
    child.once("spawn", () => {
      session.spawnedAt = new Date().toISOString();
      if (!session.stopRequested) session.state = "running";
      void persistProcessSessionState(session).catch((error) => {
        session.error = error.message;
      });
    });
    child.once("error", (error) => {
      session.error = error.message;
      void persistProcessSessionState(session).catch((persistError) => {
        session.error = `${session.error}; ${persistError.message}`;
      });
    });
    child.once("close", (code, signal) => {
      session.exitCode = code;
      session.signal = signal;
      session.finishedAt = new Date().toISOString();
      session.state = "finalizing";
      void persistProcessSessionState(session).catch((error) => {
        session.error = error.message;
      });
      logStream.end();
      void Promise.allSettled([finished(logStream), finished(stdoutLogStream), finished(stderrLogStream)]).then(async (results) => {
        const failedStream = results.find((result) => result.status === "rejected");
        if (failedStream !== undefined) {
          session.error = failedStream.reason instanceof Error ? failedStream.reason.message : String(failedStream.reason);
        }
        if (session.stopConfirmed) session.state = "cancelled";
        else if (session.error !== null || signal !== null || code !== 0) session.state = "failed";
        else session.state = "succeeded";
        try {
          await persistProcessSessionState(session);
        } catch (error) {
          session.error = error.message;
          session.state = "failed";
        }
        resolveCompletion(processSessionSnapshot(session));
      });
    });
    return structuredTextResult(processSessionSnapshot(session));
  },
);

server.registerTool(
  "list_processes",
  {
    description: "Liste les processus démarrés par le MCP avec leur état, leur PID et leurs horodatages.",
    inputSchema: z.object({}),
  },
  async () => structuredTextResult([...processSessions.values()].map(processSessionSnapshot)),
);

server.registerTool(
  "read_process_output",
  {
    description: "Lit les journaux complets d'un processus : sortie combinée et flux stdout/stderr séparés. Peut vider les trois journaux après lecture.",
    inputSchema: z.object({
      id: z.string().uuid(),
      clear: z.boolean().default(false),
    }),
  },
  async ({ id, clear }) => {
    const session = processSessions.get(id);
    if (!session) throw new Error("Session de processus inconnue.");
    if (session.state === "finalizing") await session.completion;
    const [output, stdout, stderr] = await Promise.all([
      readFile(session.logPath, "utf8"),
      readFile(session.stdoutLogPath, "utf8"),
      readFile(session.stderrLogPath, "utf8"),
    ]);
    if (clear) {
      await Promise.all([
        writeFile(session.logPath, ""),
        writeFile(session.stdoutLogPath, ""),
        writeFile(session.stderrLogPath, ""),
      ]);
    }
    return structuredTextResult({ ...processSessionSnapshot(session), output, stdout, stderr, cleared: clear });
  },
);

server.registerTool(
  "wait_process",
  {
    description: "Attend la fin d'un processus et retourne son état final. Sans timeoutMs, le serveur attend sans limite ; le client MCP peut imposer son propre délai. Avec timeoutMs, retourne l'état courant si ce délai expire.",
    inputSchema: z.object({
      id: z.string().uuid(),
      timeoutMs: z.number().int().positive().optional(),
    }),
  },
  async ({ id, timeoutMs }) => {
    const session = processSessions.get(id);
    if (!session) throw new Error("Session de processus inconnue.");
    if (isProcessComplete(session)) return structuredTextResult(processSessionSnapshot(session));
    if (timeoutMs === undefined) return structuredTextResult(await session.completion);
    let timeout;
    const result = await Promise.race([
      session.completion,
      new Promise((resolve) => {
        timeout = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    if (timeout !== undefined) clearTimeout(timeout);
    if (result === null) return structuredTextResult({ ...processSessionSnapshot(session), timedOut: true });
    return structuredTextResult(result);
  },
);

server.registerTool(
  "stop_process",
  {
    description: "Arrête un processus MCP et son arbre de processus, puis attend la confirmation de son état final.",
    inputSchema: z.object({
      id: z.string().uuid(),
    }),
  },
  async ({ id }) => {
    const session = processSessions.get(id);
    if (!session) throw new Error("Session de processus inconnue.");
    if (session.state === "finalizing") {
      const finalState = await session.completion;
      if (session.stopConfirmed && finalState.state !== "cancelled") session.state = "cancelled";
      await persistProcessSessionState(session);
      const currentState = processSessionSnapshot(session);
      return structuredTextResult({ ...currentState, stopped: session.stopConfirmed && currentState.state === "cancelled" });
    }
    if (!isProcessActive(session)) return structuredTextResult({ ...processSessionSnapshot(session), stopped: false });
    session.stopRequested = true;
    if (process.platform === "win32" && session.pid !== null) {
      const result = await runExecutable("taskkill.exe", ["/PID", String(session.pid), "/T", "/F"]);
      if (result.exitCode !== 0) {
        releaseProcessStopRequest(session);
        await persistProcessSessionState(session);
        if (session.state === "finalizing" || isProcessComplete(session)) {
          const finalState = await session.completion;
          return structuredTextResult({ ...finalState, stopped: false });
        }
        if (result.stderr.length > 0) throw new Error(result.stderr);
        if (result.stdout.length > 0) throw new Error(result.stdout);
        throw new Error("Échec de l'arrêt de l'arbre de processus.");
      }
      session.stopConfirmed = true;
    } else {
      const killed = session.child.kill("SIGTERM");
      if (!killed && isProcessActive(session)) {
        releaseProcessStopRequest(session);
        throw new Error("Le processus n'a pas accepté la demande d'arrêt.");
      }
      session.stopConfirmed = killed;
    }
    const finalState = await session.completion;
    if (session.stopConfirmed && finalState.state !== "cancelled") session.state = "cancelled";
    await persistProcessSessionState(session);
    const currentState = processSessionSnapshot(session);
    return structuredTextResult({ ...currentState, stopped: session.stopConfirmed && currentState.state === "cancelled" });
  },
);

server.registerTool(
  "forget_process",
  {
    description: "Supprime une session de processus terminée et ses journaux temporaires.",
    inputSchema: z.object({
      id: z.string().uuid(),
    }),
  },
  async ({ id }) => {
    const session = processSessions.get(id);
    if (!session) throw new Error("Session de processus inconnue.");
    if (isProcessActive(session)) throw new Error("Le processus tourne encore ; arrête-le avant de supprimer sa session.");
    if (session.state === "finalizing") await session.completion;
    await Promise.all([
      rm(session.logPath, { force: true }),
      rm(session.stdoutLogPath, { force: true }),
      rm(session.stderrLogPath, { force: true }),
    ]);
    await removePersistedProcessSession(PROCESS_LOG_DIRECTORY, id);
    processSessions.delete(id);
    return structuredTextResult({ id, forgotten: true });
  },
);
server.registerTool(
  "npm_command",
  {
    description: "Exécute npm dans le workspace actif : scripts, dépendances, audit, mises à jour et commandes npm avancées.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ arguments: npmArguments, workingDirectory, environment }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    return structuredTextResult(await runExecutable(process.execPath, [NPM_CLI_PATH, ...npmArguments], {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
    }));
  },
);

server.registerTool(
  "wrangler_command",
  {
    description: "Exécute la version locale épinglée de Wrangler du workspace actif pour le développement et les diagnostics Cloudflare.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ arguments: wranglerArguments, workingDirectory, environment }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    const cliPath = path.join(WORKSPACE_ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
    return structuredTextResult(await runExecutable(process.execPath, [cliPath, ...wranglerArguments], {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
    }));
  },
);

server.registerTool(
  "deno_command",
  {
    description: "Exécute deno.exe résolu dans PATH pour vérifier, formater et tester les Edge Functions et scripts Deno du projet.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ arguments: denoArguments, workingDirectory, environment }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    return structuredTextResult(await runExecutable("deno.exe", denoArguments, {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
    }));
  },
);


server.registerTool(
  "supabase_command",
  {
    description: "Exécute la version exacte du Supabase CLI épinglée dans package.json pour les migrations, types, fonctions Edge, diagnostics et opérations distantes autorisées.",
    inputSchema: z.object({
      arguments: z.array(z.string()).min(1),
      workingDirectory: z.string().default("."),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ arguments: supabaseArguments, workingDirectory, environment }) => {
    const cwd = await resolveExistingPath(workingDirectory);
    const cliPath = path.join(WORKSPACE_ROOT, "node_modules", "supabase", "dist", "supabase.js");
    return structuredTextResult(await runExecutable(process.execPath, [cliPath, ...supabaseArguments], {
      cwd,
      env: environment === undefined ? process.env : { ...process.env, ...environment },
    }));
  },
);

server.registerTool(
  "playwright_run",
  {
    description: "Exécute le Playwright installé dans le workspace actif, avec les arguments et variables d'environnement fournis.",
    inputSchema: z.object({
      arguments: z.array(z.string()).default(["--version"]),
      environment: z.record(z.string(), z.string()).optional(),
    }),
  },
  async ({ arguments: playwrightArguments, environment }) => {
    const cliPath = path.join(WORKSPACE_ROOT, "node_modules", "@playwright", "test", "cli.js");
    return structuredTextResult(await runExecutable(process.execPath, [cliPath, ...playwrightArguments], {
      env: environment === undefined ? process.env : { ...process.env, ...environment },
    }));
  },
);

server.registerTool(
  "read_image",
  {
    description: "Retourne une capture ou image produite par les outils du projet sous forme d'image affichable dans ChatGPT.",
    inputSchema: z.object({
      path: z.string().min(1),
    }),
  },
  async ({ path: relativePath }) => {
    const targetPath = path.resolve(WORKSPACE_ROOT, relativePath);
    if (!isInsideWorkspace(targetPath)) throw new Error("L'image doit se trouver dans le workspace actif.");
    const relative = path.relative(WORKSPACE_ROOT, targetPath);
    const artifactDirectory = relative.split(path.sep)[0]?.toLowerCase();
    if (!["test-results", "playwright-report", "artifacts", "screenshots"].includes(artifactDirectory)) {
      throw new Error("Les images doivent provenir de test-results, playwright-report, artifacts ou screenshots.");
    }
    const targetInfo = await lstat(targetPath);
    if (targetInfo.isSymbolicLink() || !targetInfo.isFile()) throw new Error("La cible doit être un fichier image ordinaire, sans lien symbolique.");
    const canonicalPath = await realpath(targetPath);
    if (!isInsideWorkspace(canonicalPath)) throw new Error("Le chemin réel de l'image sort du workspace actif.");
    const extension = path.extname(canonicalPath).toLowerCase();
    const mimeType = ({ ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" })[extension];
    if (!mimeType) throw new Error("Format d'image non pris en charge.");
    const data = (await readFile(canonicalPath)).toString("base64");
    return { content: [{ type: "image", data, mimeType }] };
  },
);

server.registerTool(
  "search_files",
  {
    description: "Recherche un texte littéral dans les fichiers du workspace actif.",
    inputSchema: z.object({
      query: z.string().min(1),
      path: z.string().default("."),
    }),
  },
  async ({ query, path: relativePath }) => {
    const directory = await resolveExistingPath(relativePath);
    const directoryInfo = await stat(directory);

    if (!directoryInfo.isDirectory()) {
      throw new Error("Le chemin de recherche n'est pas un dossier.");
    }

    const matches = [];
    let scannedFiles = 0;
    const needle = query.toLocaleLowerCase();

    async function walk(currentDirectory) {
      const entries = await readdir(currentDirectory, { withFileTypes: true });

      for (const entry of entries) {
        const absolutePath = path.join(currentDirectory, entry.name);
        const relative = path.relative(WORKSPACE_ROOT, absolutePath);

        if (isSensitivePath(relative) || entry.isSymbolicLink()) {
          continue;
        }

        if (entry.isDirectory()) {
          await walk(absolutePath);
          continue;
        }

        if (!entry.isFile()) continue;

        scannedFiles += 1;

        const content = await readFile(absolutePath, "utf8");

        if (content.includes("\0")) continue;

        const lines = content.split(/\r?\n/);

        for (let index = 0; index < lines.length; index += 1) {
          if (lines[index].toLocaleLowerCase().includes(needle)) {
            matches.push({
              path: relative.replaceAll(path.sep, "/"),
              line: index + 1,
              text: lines[index],
            });
          }
        }
      }
    }

    await walk(directory);

    return textResult({
      query,
      scannedFiles,
      count: matches.length,
      matches,
    });
  },
);

await registerWorkspaceTools(server, {
  initialWorkspaceRoot: INITIAL_WORKSPACE_ROOT,
  getWorkspaceRoot: () => WORKSPACE_ROOT,
  setWorkspaceRoot: (workspaceRoot) => { WORKSPACE_ROOT = workspaceRoot; },
  structuredTextResult,
});

await registerToolManagerTools(server, {
  resolveWorkspacePath,
  resolveExistingPath,
  structuredTextResult,
  runExecutable,
  getWorkspaceRoot: () => WORKSPACE_ROOT,
  toolsDirectory: path.join(SCRIPT_DIRECTORY, "nabouna-mcp-tools"),
  reservedToolNames: [...registeredToolNames],
});

const transport = new StdioServerTransport();
await server.connect(transport);
