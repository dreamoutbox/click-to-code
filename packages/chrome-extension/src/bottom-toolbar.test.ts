import { describe, expect, it } from "vitest";
import { chooseToolbarDock, ToolbarDock } from "./bottom-toolbar.js";

describe("chooseToolbarDock", () => {
  it("defaults to bottom when no rect is blocking", () => {
    expect(chooseToolbarDock(null, 800)).toBe(ToolbarDock.Bottom);
    expect(chooseToolbarDock({ left: 20, top: 200, width: 320, height: 140 }, 800)).toBe(
      ToolbarDock.Bottom,
    );
  });

  it("moves to top when the comment box reaches the bottom toolbar zone", () => {
    expect(chooseToolbarDock({ left: 20, top: 620, width: 320, height: 140 }, 800)).toBe(
      ToolbarDock.Top,
    );
  });

  it("stays at bottom when the comment box is near the top edge", () => {
    expect(chooseToolbarDock({ left: 20, top: 16, width: 320, height: 140 }, 800)).toBe(
      ToolbarDock.Bottom,
    );
  });
});
