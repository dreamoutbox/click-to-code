import * as vscode from "vscode";
import type { ServerSnapshot } from "./reveal-server.js";
import { ServerState } from "./server-state.js";

/**
 * Status bar indicator reflecting the Click to Code server state.
 */
export class ServerStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;

  constructor(restartCommandId: string) {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.item.command = restartCommandId;
    this.item.show();
  }

  /**
   * Updates the status bar label and tooltip from the latest server snapshot.
   *
   * @param snapshot - Latest server runtime snapshot.
   */
  public update(snapshot: ServerSnapshot): void {
    const endpoint = `${snapshot.host}:${snapshot.port}`;

    switch (snapshot.state) {
      case ServerState.Connected:
        this.item.text = `$(radio-tower) Click to Code (${snapshot.clientCount})`;
        this.item.tooltip = `Connected on ws://${endpoint}. Click to restart server.`;
        break;
      case ServerState.Listening:
        this.item.text = `$(plug) Click to Code`;
        this.item.tooltip = `Listening on ws://${endpoint}. Click to restart server.`;
        break;
      case ServerState.Error:
        this.item.text = `$(error) Click to Code`;
        this.item.tooltip = `Server error (${snapshot.errorMessage ?? "unknown"}). Click to restart.`;
        break;
      case ServerState.Stopped:
        this.item.text = `$(circle-slash) Click to Code`;
        this.item.tooltip = "Server stopped. Click to start.";
        break;
    }
  }

  public dispose(): void {
    this.item.dispose();
  }
}
