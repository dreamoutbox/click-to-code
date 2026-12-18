/**
 * Persisted settings for the Chrome extension stored in `chrome.storage.local`.
 */
export interface ChromeExtensionSettings {
  host: string;
  port: number;
  token: string;
  enabledHosts: string[];
}

export const DEFAULT_SETTINGS: ChromeExtensionSettings = {
  host: "127.0.0.1",
  port: 9123,
  token: "",
  enabledHosts: ["localhost", "127.0.0.1"],
};

/**
 * Builds the WebSocket endpoint URL from user settings, encoding the optional
 * shared token as a query parameter (browser WebSockets cannot send custom headers).
 *
 * @param settings - Current Chrome extension settings.
 * @returns WebSocket URL string such as `ws://127.0.0.1:9123` or `ws://192.168.1.5:9123?token=abc`.
 * @example
 * buildWebSocketUrl({ host: "127.0.0.1", port: 9123, token: "", enabledHosts: ["localhost"] });
 */
export function buildWebSocketUrl(settings: ChromeExtensionSettings): string {
  const rawHost = settings.host.trim() || DEFAULT_SETTINGS.host;
  const formattedHost =
    rawHost.includes(":") && !rawHost.startsWith("[") ? `[${rawHost}]` : rawHost;
  const port =
    Number.isInteger(settings.port) && settings.port >= 1 && settings.port <= 65535
      ? settings.port
      : DEFAULT_SETTINGS.port;

  const base = `ws://${formattedHost}:${port}`;
  const trimmedToken = settings.token.trim();
  if (trimmedToken.length === 0) {
    return base;
  }
  return `${base}?token=${encodeURIComponent(trimmedToken)}`;
}

/**
 * Checks whether a page hostname matches any configured enabled host entry.
 * Supports exact hostnames (e.g. `localhost`), wildcard `*`, and suffix wildcards (`*.local`).
 *
 * @param hostname - `window.location.hostname` of the active tab.
 * @param enabledHosts - Allowed host patterns from settings.
 * @returns True when the hostname is allowed.
 * @example
 * isHostAllowed("localhost", ["localhost", "127.0.0.1"]); // true
 */
export function isHostAllowed(hostname: string, enabledHosts: readonly string[]): boolean {
  const target = hostname.trim().toLowerCase();
  if (target.length === 0) {
    return false;
  }
  if (enabledHosts.length === 0) {
    return true;
  }

  for (const rawPattern of enabledHosts) {
    const pattern = rawPattern.trim().toLowerCase();
    if (pattern.length === 0) {
      continue;
    }
    if (pattern === "*" || pattern === target) {
      return true;
    }
    if (pattern.startsWith("*.")) {
      const suffix = pattern.slice(1);
      if (target.endsWith(suffix) && target.length > suffix.length) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Parses a comma- or newline-separated host list string into normalized entries.
 *
 * @param raw - User input string from the settings form.
 * @returns Deduplicated array of trimmed host patterns.
 */
export function parseEnabledHosts(raw: string): string[] {
  const entries = raw
    .split(/[\n,]/)
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);
  return Array.from(new Set(entries));
}
