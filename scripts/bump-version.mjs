#!/usr/bin/env node
/**
 * Computes and applies a semver version bump across the root package.json,
 * all workspace package manifests under packages/, and the Chrome extension
 * manifest.json. Prints the resulting version to stdout.
 *
 * Usage:
 *   node scripts/bump-version.mjs <major|minor|patch> [--dry-run]
 *
 * Examples:
 *   node scripts/bump-version.mjs patch --dry-run
 *   node scripts/bump-version.mjs minor
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BumpKind = Object.freeze({
  Major: "major",
  Minor: "minor",
  Patch: "patch",
});

const VERSIONED_FILES = [
  "package.json",
  "packages/protocol/package.json",
  "packages/vite-plugin-source-attr/package.json",
  "packages/vscode-extension/package.json",
  "packages/chrome-extension/package.json",
  "packages/chrome-extension/public/manifest.json",
];

/**
 * Computes the next semantic version string for a given bump kind.
 *
 * @param {string} currentVersion - Current X.Y.Z version string.
 * @param {string} bumpKind - One of "major", "minor", or "patch".
 * @returns {string} Incremented X.Y.Z version string.
 * @example
 * computeNextVersion("0.1.0", "patch") // "0.1.1"
 */
function computeNextVersion(currentVersion, bumpKind) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(currentVersion);
  if (!match) {
    throw new Error(`Unsupported version format "${currentVersion}"; expected MAJOR.MINOR.PATCH`);
  }

  let major = Number.parseInt(match[1], 10);
  let minor = Number.parseInt(match[2], 10);
  let patch = Number.parseInt(match[3], 10);

  if (bumpKind === BumpKind.Major) {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (bumpKind === BumpKind.Minor) {
    minor += 1;
    patch = 0;
  } else if (bumpKind === BumpKind.Patch) {
    patch += 1;
  } else {
    throw new Error(`Invalid bump kind "${bumpKind}"; expected major, minor, or patch`);
  }

  return `${major}.${minor}.${patch}`;
}

/**
 * Reads JSON from disk, updates its top-level "version" field, and writes it back
 * with 2-space indentation and a trailing newline.
 *
 * @param {string} filePath - Absolute path to the JSON file.
 * @param {string} nextVersion - New semantic version string.
 */
function writeUpdatedVersion(filePath, nextVersion) {
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = JSON.parse(raw);
  parsed.version = nextVersion;
  fs.writeFileSync(filePath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--list-files")) {
    process.stdout.write(`${VERSIONED_FILES.join("\n")}\n`);
    return;
  }

  const bumpKind = args.find((arg) => !arg.startsWith("-"));
  const dryRun = args.includes("--dry-run");

  if (!bumpKind || !Object.values(BumpKind).includes(bumpKind)) {
    console.error("Usage: node scripts/bump-version.mjs <major|minor|patch> [--dry-run] | --list-files");
    process.exit(1);
  }

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(scriptDir, "..");
  const rootPackagePath = path.join(rootDir, "package.json");
  const rootPackage = JSON.parse(fs.readFileSync(rootPackagePath, "utf8"));
  const nextVersion = computeNextVersion(String(rootPackage.version ?? ""), bumpKind);

  if (!dryRun) {
    for (const relPath of VERSIONED_FILES) {
      writeUpdatedVersion(path.join(rootDir, relPath), nextVersion);
    }
  }

  process.stdout.write(`${nextVersion}\n`);
}

main();
