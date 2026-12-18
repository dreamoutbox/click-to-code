import { describe, expect, it } from "vitest";
import { buildCommandCatalog, searchCommandCatalog } from "./command-catalog.js";

describe("command-catalog", () => {
  const catalog = buildCommandCatalog(
    [
      "antigravity.insertSnippet",
      "editor.action.addSelectionToNextFindMatch",
      "workbench.action.files.save",
      "custom.dynamicCommand",
    ],
    [
      {
        id: "antigravity.insertSnippet",
        title: "Antigravity: Add Selection to Chat",
        source: "Google Antigravity",
      },
      {
        id: "editor.action.addSelectionToNextFindMatch",
        title: "Add Selection to Next Find Match",
        source: "System",
      },
      {
        id: "workbench.action.files.save",
        title: "File: Save",
        source: "System",
      },
    ],
  );

  it("merges contributed metadata with dynamically registered commands", () => {
    expect(catalog).toHaveLength(4);
    expect(catalog.find((c) => c.id === "custom.dynamicCommand")).toEqual({
      id: "custom.dynamicCommand",
    });
  });

  it("matches commands by human-readable title tokens like Keyboard Shortcuts", () => {
    const matches = searchCommandCatalog(catalog, "add selection");
    expect(matches.map((m) => m.id)).toContain("antigravity.insertSnippet");
    expect(matches.map((m) => m.id)).toContain("editor.action.addSelectionToNextFindMatch");
    expect(matches.map((m) => m.id)).not.toContain("workbench.action.files.save");
  });

  it("matches commands directly by command ID", () => {
    const matches = searchCommandCatalog(catalog, "antigravity.insertSnippet");
    expect(matches[0]?.id).toBe("antigravity.insertSnippet");
  });

  it("prioritizes chat and selection commands when query is empty", () => {
    const matches = searchCommandCatalog(catalog, "");
    expect(matches[0]?.id).toBe("antigravity.insertSnippet");
  });
});
