import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MIN_PORT = 1;
const MAX_PORT = 65535;
const SCRIPT_PRIORITY = ["dev", "start", "serve", "preview"] as const;
const VITE_CONFIG_FILES = [
  "vite.config.ts",
  "vite.config.mts",
  "vite.config.js",
  "vite.config.mjs",
] as const;
const ENV_FILES = [".env.local", ".env.development", ".env"] as const;
const SERVER_FILES = ["server.mjs", "server.js"] as const;

const CLI_PORT_REGEX = /(?:--port|-p)(?:=|\s+)(\d{2,5})\b/;
const ENV_PORT_INLINE_REGEX = /\bPORT=(\d{2,5})\b/;
const CONFIG_PORT_REGEX = /\bport\s*:\s*(\d{2,5})\b/;
const ENV_FILE_PORT_REGEX = /^\s*PORT\s*=\s*(\d{2,5})\s*$/m;
const SERVER_FALLBACK_PORT_REGEX =
  /(?:\bPORT\b[^;\n]*(?:\?\?|\|\|)\s*(\d{2,5})\b|\.listen\(\s*(\d{2,5})\b)/;

/**
 * Validates and parses a numeric port string.
 *
 * @param raw - Captured digit string.
 * @returns Valid TCP port number, or null if out of range.
 */
function parseValidPort(raw: string | undefined): number | null {
  if (!raw) {
    return null;
  }
  const port = Number.parseInt(raw, 10);
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    return null;
  }
  return port;
}

/**
 * Extracts an explicit port number from a `package.json` script command
 * (e.g. `vite --port 3000`, `next dev -p 4000`, `PORT=3003 node server.mjs`).
 *
 * @param command - Script command string from `package.json`.
 * @returns Port number if explicitly present, otherwise null.
 * @example
 * extractPortFromScript("vite --port 3000"); // 3000
 */
export function extractPortFromScript(command: string): number | null {
  const cliMatch = CLI_PORT_REGEX.exec(command);
  if (cliMatch) {
    return parseValidPort(cliMatch[1]);
  }
  const envMatch = ENV_PORT_INLINE_REGEX.exec(command);
  if (envMatch) {
    return parseValidPort(envMatch[1]);
  }
  return null;
}

/**
 * Infers a framework's default dev server port from a script command when no
 * explicit port flag is set.
 *
 * @param command - Script command string.
 * @returns Default port number, or null if unrecognized.
 */
function inferDefaultFrameworkPort(command: string): number | null {
  if (/\bvite\b/.test(command)) {
    return 5173;
  }
  if (/\bnext\s+dev\b/.test(command) || /\bnuxt\s+dev\b/.test(command)) {
    return 3000;
  }
  if (/\bastro\s+dev\b/.test(command)) {
    return 4321;
  }
  if (/\bng\s+serve\b/.test(command)) {
    return 4200;
  }
  return null;
}

function readTextIfExists(filePath: string): string | null {
  if (!existsSync(filePath)) {
    return null;
  }
  try {
    return readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}

/**
 * Attempts to auto-detect a project directory's local dev server port by
 * inspecting `package.json` scripts, Vite config, `.env` files, and simple
 * static server scripts.
 *
 * @param projectDir - Absolute filesystem path to the project directory.
 * @returns Detected TCP port number, or null when none could be inferred.
 * @example
 * detectProjectPort("/repo/examples/react-vite"); // 3000
 */
export function detectProjectPort(projectDir: string): number | null {
  let fallbackFrameworkPort: number | null = null;

  const pkgText = readTextIfExists(join(projectDir, "package.json"));
  if (pkgText !== null) {
    try {
      const pkg = JSON.parse(pkgText) as { scripts?: Record<string, unknown> };
      const scripts = pkg.scripts ?? {};
      for (const scriptName of SCRIPT_PRIORITY) {
        const command = scripts[scriptName];
        if (typeof command !== "string") {
          continue;
        }
        const explicit = extractPortFromScript(command);
        if (explicit !== null) {
          return explicit;
        }
        if (fallbackFrameworkPort === null) {
          fallbackFrameworkPort = inferDefaultFrameworkPort(command);
        }
      }
    } catch {
      // Ignore malformed package.json and continue checking other files.
    }
  }

  for (const configFile of VITE_CONFIG_FILES) {
    const configText = readTextIfExists(join(projectDir, configFile));
    if (configText !== null) {
      const match = CONFIG_PORT_REGEX.exec(configText);
      const port = parseValidPort(match?.[1]);
      if (port !== null) {
        return port;
      }
    }
  }

  for (const envFile of ENV_FILES) {
    const envText = readTextIfExists(join(projectDir, envFile));
    if (envText !== null) {
      const match = ENV_FILE_PORT_REGEX.exec(envText);
      const port = parseValidPort(match?.[1]);
      if (port !== null) {
        return port;
      }
    }
  }

  for (const serverFile of SERVER_FILES) {
    const serverText = readTextIfExists(join(projectDir, serverFile));
    if (serverText !== null) {
      const match = SERVER_FALLBACK_PORT_REGEX.exec(serverText);
      const port = parseValidPort(match?.[1] ?? match?.[2]);
      if (port !== null) {
        return port;
      }
    }
  }

  return fallbackFrameworkPort;
}

/**
 * Returns an `originPattern` string (`localhost:<port>`) for a project
 * directory when a dev server port can be auto-detected.
 *
 * @param projectDir - Absolute filesystem path to the project directory.
 * @returns `localhost:<port>` string, or undefined if no port was detected.
 * @example
 * detectOriginPatternForDir("/repo/examples/react-vite"); // "localhost:3000"
 */
export function detectOriginPatternForDir(projectDir: string): string | undefined {
  const port = detectProjectPort(projectDir);
  return port !== null ? `localhost:${port}` : undefined;
}
