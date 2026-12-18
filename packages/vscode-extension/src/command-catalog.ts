/**
 * Metadata for a searchable VS Code command displayed in the side panel dropdown.
 */
export interface CommandSuggestion {
  id: string;
  title?: string;
  source?: string;
}

const DEFAULT_SUGGESTION_LIMIT = 30;
const AI_CHAT_HINT_REGEX = /(chat|antigravity|copilot|cursor|snippet|selection)/i;

/**
 * Merges command metadata extracted from installed extension manifests with
 * the live list of command IDs returned by `vscode.commands.getCommands(true)`.
 *
 * @param registeredIds - Live non-internal command IDs from VS Code.
 * @param contributed - Commands contributed in extension `package.json` files.
 * @returns Deduplicated catalog sorted with titled commands first.
 * @example
 * buildCommandCatalog(["antigravity.insertSnippet"], [
 *   { id: "antigravity.insertSnippet", title: "Antigravity: Add Selection to Chat", source: "Google Antigravity" }
 * ]);
 */
export function buildCommandCatalog(
  registeredIds: readonly string[],
  contributed: readonly CommandSuggestion[],
): CommandSuggestion[] {
  const byId = new Map<string, CommandSuggestion>();

  for (const item of contributed) {
    const id = item.id.trim();
    if (id.length === 0) {
      continue;
    }
    byId.set(id, {
      id,
      title: item.title?.trim() || undefined,
      source: item.source?.trim() || undefined,
    });
  }

  for (const rawId of registeredIds) {
    const id = rawId.trim();
    if (id.length === 0 || byId.has(id)) {
      continue;
    }
    byId.set(id, { id });
  }

  return Array.from(byId.values());
}

/**
 * Computes a relevance score for a command against tokenized search terms.
 * Returns 0 when any token does not match the command's title, ID, or source.
 *
 * @param item - Candidate command entry.
 * @param tokens - Lowercased whitespace-separated query tokens.
 * @param fullQuery - Lowercased full query string.
 * @returns Positive score for matches, or 0 for non-matches.
 */
function scoreCommand(
  item: CommandSuggestion,
  tokens: readonly string[],
  fullQuery: string,
): number {
  const lowerId = item.id.toLowerCase();
  const lowerTitle = (item.title ?? "").toLowerCase();
  const lowerSource = (item.source ?? "").toLowerCase();
  const haystack = `${lowerTitle} ${lowerId} ${lowerSource}`;

  for (const token of tokens) {
    if (!haystack.includes(token)) {
      return 0;
    }
  }

  let score = 10;
  if (lowerId === fullQuery || lowerTitle === fullQuery) {
    score += 100;
  } else if (lowerId.startsWith(fullQuery) || lowerTitle.startsWith(fullQuery)) {
    score += 60;
  } else if (lowerTitle.includes(fullQuery)) {
    score += 40;
  } else if (lowerId.includes(fullQuery)) {
    score += 30;
  }

  // Prefer commands with human-readable titles (like Keyboard Shortcuts view).
  if (item.title) {
    score += 15;
  }
  if (AI_CHAT_HINT_REGEX.test(haystack)) {
    score += 5;
  }

  return score;
}

/**
 * Searches the command catalog using case-insensitive multi-word matching
 * across title, command ID, and extension source name.
 *
 * @param catalog - Full command catalog from `buildCommandCatalog`.
 * @param query - User search text (e.g. `"add selection"` or `"antigravity.insertSnippet"`).
 * @param limit - Maximum number of suggestions to return (default 30).
 * @returns Ranked list of matching CommandSuggestion entries.
 * @example
 * searchCommandCatalog(catalog, "add selection");
 */
export function searchCommandCatalog(
  catalog: readonly CommandSuggestion[],
  query: string,
  limit = DEFAULT_SUGGESTION_LIMIT,
): CommandSuggestion[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length === 0) {
    // When empty, surface AI/chat/selection commands first so the dropdown is immediately useful.
    const prioritized = [...catalog].sort((a, b) => {
      const aHint = AI_CHAT_HINT_REGEX.test(`${a.title ?? ""} ${a.id}`) ? 1 : 0;
      const bHint = AI_CHAT_HINT_REGEX.test(`${b.title ?? ""} ${b.id}`) ? 1 : 0;
      if (aHint !== bHint) {
        return bHint - aHint;
      }
      const aTitled = a.title ? 1 : 0;
      const bTitled = b.title ? 1 : 0;
      if (aTitled !== bTitled) {
        return bTitled - aTitled;
      }
      return a.id.localeCompare(b.id);
    });
    return prioritized.slice(0, limit);
  }

  const tokens = normalizedQuery.split(/\s+/).filter((token) => token.length > 0);
  const scored: Array<{ item: CommandSuggestion; score: number }> = [];

  for (const item of catalog) {
    const score = scoreCommand(item, tokens, normalizedQuery);
    if (score > 0) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) {
      return b.score - a.score;
    }
    return a.item.id.localeCompare(b.item.id);
  });

  return scored.slice(0, limit).map((entry) => entry.item);
}
