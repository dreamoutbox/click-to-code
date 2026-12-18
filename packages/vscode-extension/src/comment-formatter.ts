import { isAbsolute, relative } from "node:path";
import type { SaveCommentsMessage, SourceLocation } from "@click-to-code/protocol";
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
  const lineRange =
    location.endLine !== undefined && location.endLine > location.line
      ? `L${location.line}-L${location.endLine}`
      : `L${location.line}`;
  return `${displayPath}:${lineRange}`;
}

/**
 * Formats a batch of saved browser comments into a structured plain-text /
 * markdown summary suitable for the VS Code comments text box and AI chat.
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
    const refs = entry.locations.map((loc) =>
      formatCommentLocation(loc, message.origin, roots, workspaceBase),
    );
    const header =
      refs.length > 0
        ? `[${num}] ${refs.join(", ")}`
        : `[${num}] ${message.pageUrl ?? message.origin ?? "Page note"}`;
    return `${header}\n${entry.text}`;
  });

  return blocks.join("\n\n");
}
