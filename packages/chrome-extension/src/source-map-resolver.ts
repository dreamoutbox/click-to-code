import type { SourceLocation } from "@click-to-code/protocol";

interface RawSourceMapV3 {
  version: number;
  sources?: string[];
  mappings: string;
}

interface DecodedSegment {
  generatedColumn: number;
  sourceIndex: number;
  originalLine: number;
  originalColumn: number;
}

const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_LOOKUP = new Int8Array(128).fill(-1);
for (let i = 0; i < BASE64_CHARS.length; i += 1) {
  BASE64_LOOKUP[BASE64_CHARS.charCodeAt(i)] = i;
}

const INLINE_SOURCEMAP_REGEX =
  /\/\/[#@]\s*sourceMappingURL=data:application\/json(?:;[^,\s]+)*;base64,([A-Za-z0-9+/=]+)/;

/**
 * Decodes a single Base64 VLQ segment into signed delta integers.
 *
 * @param segment - VLQ-encoded substring from a Source Map v3 `mappings` line.
 * @returns Array of decoded signed integer deltas.
 */
function decodeVlqSegment(segment: string): number[] {
  const values: number[] = [];
  let index = 0;

  while (index < segment.length) {
    let result = 0;
    let shift = 0;
    let continuation = true;

    while (continuation && index < segment.length) {
      const code = segment.charCodeAt(index);
      index += 1;
      const digit = code < 128 ? BASE64_LOOKUP[code] : -1;
      if (digit < 0) {
        return values;
      }
      continuation = (digit & 32) !== 0;
      result += (digit & 31) << shift;
      shift += 5;
    }

    const isNegative = (result & 1) === 1;
    const magnitude = result >> 1;
    values.push(isNegative ? -magnitude : magnitude);
  }

  return values;
}

/**
 * Maps a 1-based generated (compiled JS) line and column back to the original
 * 1-based source line and column using a Source Map v3 object.
 *
 * @param map - Parsed Source Map v3 JSON object.
 * @param generatedLine - 1-based line number in the compiled JS file.
 * @param generatedColumn - 1-based column number in the compiled JS file.
 * @returns Mapped 1-based `{ line, column }` (and optional `source`), or null if unmapped.
 * @example
 * mapGeneratedPosition(rawMap, 23, 15); // { line: 7, column: 5 }
 */
export function mapGeneratedPosition(
  map: RawSourceMapV3,
  generatedLine: number,
  generatedColumn: number,
): { line: number; column: number; source?: string } | null {
  if (typeof map.mappings !== "string" || generatedLine < 1) {
    return null;
  }

  const lines = map.mappings.split(";");
  const targetLineIdx = generatedLine - 1;
  if (targetLineIdx >= lines.length) {
    return null;
  }

  let sourceIndex = 0;
  let originalLine = 0;
  let originalColumn = 0;

  for (let lineIdx = 0; lineIdx <= targetLineIdx; lineIdx += 1) {
    const rawLine = lines[lineIdx];
    let generatedCol = 0;
    const lineSegments: DecodedSegment[] = [];

    if (rawLine.length > 0) {
      for (const rawSeg of rawLine.split(",")) {
        if (rawSeg.length === 0) {
          continue;
        }
        const fields = decodeVlqSegment(rawSeg);
        if (fields.length === 0) {
          continue;
        }
        generatedCol += fields[0];
        if (fields.length >= 4) {
          sourceIndex += fields[1];
          originalLine += fields[2];
          originalColumn += fields[3];
          if (lineIdx === targetLineIdx) {
            lineSegments.push({
              generatedColumn: generatedCol,
              sourceIndex,
              originalLine,
              originalColumn,
            });
          }
        }
      }
    }

    if (lineIdx === targetLineIdx) {
      if (lineSegments.length === 0) {
        return null;
      }
      const targetColZero = Math.max(0, generatedColumn - 1);
      // Pick the last segment whose generatedColumn <= targetColZero, or the first segment on the line.
      let best = lineSegments[0];
      for (const seg of lineSegments) {
        if (seg.generatedColumn <= targetColZero) {
          best = seg;
        } else {
          break;
        }
      }
      return {
        line: best.originalLine + 1,
        column: best.originalColumn + 1,
        source: map.sources?.[best.sourceIndex],
      };
    }
  }

  return null;
}

/**
 * Extracts and parses an inline base64 Source Map v3 comment from compiled JS source.
 *
 * @param jsSource - Compiled JavaScript text served by Vite or another dev server.
 * @returns Parsed RawSourceMapV3 object, or null when no inline source map exists.
 */
export function extractInlineSourceMap(jsSource: string): RawSourceMapV3 | null {
  const match = INLINE_SOURCEMAP_REGEX.exec(jsSource);
  if (!match) {
    return null;
  }
  try {
    const decoded = atob(match[1]);
    const parsed = JSON.parse(decoded) as RawSourceMapV3;
    if (parsed && typeof parsed.mappings === "string") {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

const sourceMapCache = new Map<string, RawSourceMapV3 | null>();
const inflightFetches = new Map<string, Promise<RawSourceMapV3 | null>>();

/**
 * Fetches and caches the inline source map for a compiled dev script URL.
 *
 * @param scriptUrl - Full script URL from a browser Error stack frame.
 * @returns Promise resolving to the parsed source map, or null if unavailable.
 */
export function loadSourceMapForUrl(scriptUrl: string): Promise<RawSourceMapV3 | null> {
  if (sourceMapCache.has(scriptUrl)) {
    return Promise.resolve(sourceMapCache.get(scriptUrl) ?? null);
  }
  const existing = inflightFetches.get(scriptUrl);
  if (existing) {
    return existing;
  }

  const request = fetch(scriptUrl)
    .then((response) => (response.ok ? response.text() : null))
    .then((text) => {
      const map = text ? extractInlineSourceMap(text) : null;
      sourceMapCache.set(scriptUrl, map);
      inflightFetches.delete(scriptUrl);
      return map;
    })
    .catch(() => {
      sourceMapCache.set(scriptUrl, null);
      inflightFetches.delete(scriptUrl);
      return null;
    });

  inflightFetches.set(scriptUrl, request);
  return request;
}

/**
 * Synchronously maps a compiled location using an already-cached source map,
 * warming the cache in the background on a miss.
 *
 * @param location - Generated location from `_debugStack`.
 * @param scriptUrl - Compiled script URL from `_debugStack`.
 * @returns Mapped original SourceLocation if cached, otherwise the input location.
 */
export function mapLocationFromCache(
  location: SourceLocation,
  scriptUrl: string,
): SourceLocation {
  if (!sourceMapCache.has(scriptUrl)) {
    void loadSourceMapForUrl(scriptUrl);
    return location;
  }
  const map = sourceMapCache.get(scriptUrl);
  if (!map) {
    return location;
  }
  const mapped = mapGeneratedPosition(map, location.line, location.column ?? 1);
  if (!mapped) {
    return location;
  }
  return {
    file: location.file,
    line: mapped.line,
    column: mapped.column,
  };
}

/**
 * Asynchronously fetches (or reuses cached) inline source map for `scriptUrl`
 * and maps a compiled React 19 `_debugStack` location back to the original file line/col.
 *
 * @param location - Generated location from `_debugStack`.
 * @param scriptUrl - Compiled script URL from `_debugStack`.
 * @returns Promise resolving to the original SourceLocation.
 */
export async function mapLocationWithSourceMap(
  location: SourceLocation,
  scriptUrl: string,
): Promise<SourceLocation> {
  const map = await loadSourceMapForUrl(scriptUrl);
  if (!map) {
    return location;
  }
  const mapped = mapGeneratedPosition(map, location.line, location.column ?? 1);
  if (!mapped) {
    return location;
  }
  return {
    file: location.file,
    line: mapped.line,
    column: mapped.column,
  };
}
