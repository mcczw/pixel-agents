/**
 * Which of this window's terminals a hook ran in, for hooks-only agents
 * (Cursor CLI, Grok) the extension didn't launch: a terminal's shell is an
 * ancestor of the CLI, and so of the hook process, which reports its own
 * ancestry (shared/processAncestry.ts). VS Code hands out a terminal's shell
 * pid asynchronously, so the map is filled as terminals open and read
 * synchronously when a hook arrives.
 */

import * as vscode from 'vscode';

import type { HookProcessInfo } from '../../core/src/provider.js';

/** The terminal of the first ancestor that is a terminal's shell. */
export function terminalOfAncestors<T>(
  ancestorPids: readonly number[],
  byPid: ReadonlyMap<number, T>,
): T | undefined {
  for (const pid of ancestorPids) {
    const terminal = byPid.get(pid);
    if (terminal !== undefined) return terminal;
  }
  return undefined;
}

export class TerminalProcesses implements vscode.Disposable {
  private readonly byPid = new Map<number, vscode.Terminal>();
  private readonly listeners: vscode.Disposable[];

  constructor() {
    for (const terminal of vscode.window.terminals) this.track(terminal);
    this.listeners = [
      vscode.window.onDidOpenTerminal((terminal) => this.track(terminal)),
      vscode.window.onDidCloseTerminal((terminal) => this.untrack(terminal)),
    ];
  }

  terminalFor(process: HookProcessInfo | undefined): vscode.Terminal | undefined {
    if (!process) return undefined;
    const terminal = terminalOfAncestors(process.ancestorPids, this.byPid);
    return terminal && terminal.exitStatus === undefined ? terminal : undefined;
  }

  dispose(): void {
    for (const listener of this.listeners) listener.dispose();
    this.byPid.clear();
  }

  private track(terminal: vscode.Terminal): void {
    Promise.resolve(terminal.processId).then(
      (pid) => {
        if (pid && terminal.exitStatus === undefined) this.byPid.set(pid, terminal);
      },
      () => {},
    );
  }

  private untrack(terminal: vscode.Terminal): void {
    for (const [pid, t] of this.byPid) {
      if (t === terminal) this.byPid.delete(pid);
    }
  }
}
