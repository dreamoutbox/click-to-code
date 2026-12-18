import { isAbsolute, relative } from "node:path";
import type { CommentEntry, SaveCommentsMessage, SourceLocation } from "@click-to-code/protocol";
import { findElementInRoots } from "./element-source-finder.js";
import type { ResolvedProjectRoot } from "./project-root.js";
import { routeRevealRequest } from "./root-router.js";
import { RouteOutcome } from "./route-outcome.js";

/**
 * Formats a resolved file path as workspace-relative POSIX path when inside
 * `workspaceBase`, or keeps the path as-is otherwise.
 *
 * @param targetPath - Resolved absolute path or fallback path.
 * @param workspaceBase - Primary workspace directory, if any.
 * @returns Readable path string for AI prompts.
 */
function toDisplayFilePath(targetPath: string, workspaceBase: string | undefined): string {
  if (!workspaceBase || !isAbsolute(targetPath)) {
    return targetPath.replace(/\\/g, "/");
  }
  const rel = relative(workspaceBase, targetPath);
  if (rel.length > 0 && !rel.startsWith("..") && !isAbsolute(rel)) {
    return rel.replace(/\\/g, "/");
  }
  return targetPath.replace(/\\/g, "/");
}

function formatLineSuffix(location: SourceLocation): string {
  return location.endLine !== undefined && location.endLine > location.line
    ? `L${location.line}-L${location.endLine}`
    : `L${location.line}`;
}

/**
 * Formats a single SourceLocation with line or line-range suffix (`:L7-L20`).
 *
 * @param location - SourceLocation attached to a comment.
 * @param origin - Browser page origin for multi-root routing.
 * @param roots - Enabled resolved project roots.
 * @param workspaceBase - Primary workspace folder for relative path display.
 * @returns Formatted location string such as `examples/react-vite/src/CounterCard.tsx:L7-L20`.
 */
function formatCommentLocation(
  location: SourceLocation,
  origin: string | undefined,
  roots: readonly ResolvedProjectRoot[],
  workspaceBase: string | undefined,
): string {
  const routed = routeRevealRequest(location.file, origin, roots);
  const rawPath =
    routed.outcome === RouteOutcome.Resolved ? routed.filePath : location.file;
  const displayPath = toDisplayFilePath(rawPath, workspaceBase);
  return `${displayPath}:${formatLineSuffix(location)}`;
}

/**
 * Resolves fallback DOM element fingerprints on a comment (used for vanilla HTML
 * and zero-plugin apps) into deduplicated `path:Lstart-Lend` references.
 *
 * @param entry - Comment entry carrying optional `elements`.
 * @param origin - Browser page origin for root selection.
 * @param roots - Enabled resolved project roots.
 * @param workspaceBase - Primary open workspace folder path.
 * @returns Array of formatted `path:Lstart-Lend` strings.
 */
function resolveElementFallbackRefs(
  entry: CommentEntry,
  origin: string | undefined,
  roots: readonly ResolvedProjectRoot[],
  workspaceBase: string | undefined,
): string[] {
  if (!entry.elements || entry.elements.length === 0) {
    return [];
  }

  const matched: SourceLocation[] = [];
  const seen = new Set<string>();

  for (const fingerprint of entry.elements) {
    const found = findElementInRoots(fingerprint, origin, roots);
    if (!found.ok) {
      continue;
    }
    const displayPath = toDisplayFilePath(found.filePath, workspaceBase);
    const loc: SourceLocation = {
      file: displayPath,
      line: found.location.line,
      endLine: found.location.endLine,
    };
    const key = `${loc.file}:${loc.line}-${loc.endLine ?? loc.line}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    matched.push(loc);
  }

  // Drop child ranges strictly enclosed by an already-matched parent element in the same file.
  const pruned = matched.filter((candidate, index) => {
    const candidateEnd = candidate.endLine ?? candidate.line;
    for (let i = 0; i < matched.length; i += 1) {
      if (i === index) {
        continue;
      }
      const other = matched[i];
      const otherEnd = other.endLine ?? other.line;
      if (other.file === candidate.file && other.line <= candidate.line && otherEnd >= candidateEnd) {
        return false;
      }
    }
    return true;
  });

  return pruned.map((loc) => `${loc.file}:${formatLineSuffix(loc)}`);
}

/**
 * Formats a batch of saved browser comments into a structured plain-text /
 * markdown summary suitable for the VS Code comments text box and AI chat.
 * Falls back to DOM-fingerprint search when no explicit source locations exist.
 *
 * @param message - Validated SaveCommentsMessage from Chrome.
 * @param roots - Enabled resolved project roots.
 * @param workspaceBase - Primary open workspace folder path.
 * @returns Formatted multi-comment string.
 * @example
 * formatSavedComments(msg, roots, "/repo");
 */
export function formatSavedComments(
  message: SaveCommentsMessage,
  roots: readonly ResolvedProjectRoot[],
  workspaceBase?: string,
): string {
  const blocks = message.comments.map((entry, index) => {
    const num = index + 1;
    const refs =
      entry.locations.length > 0
        ? entry.locations.map((loc) =>
            formatCommentLocation(loc, message.origin, roots, workspaceBase),
          )
        : resolveElementFallbackRefs(entry, message.origin, roots, workspaceBase);

    const header =
      refs.length > 0
        ? `[${num}] ${refs.join(", ")}`
        : `[${num}] ${message.pageUrl ?? message.origin ?? "Page note"}`;
    return `${header}\n${entry.text}`;
  });

  return blocks.join("\n\n");
}
