/**
 * Show a chat of this editor window by its id, where the editor is Cursor. Cursor has no
 * public way, so this uses its own `composer.*` commands, and only when both are there and
 * the first knows the id: what the second does with an unknown one is not documented. The
 * id goes alone, since further arguments could change the chat's mode or its input.
 */

const FIND_CHAT = 'composer.getComposerHandleById';
const SHOW_CHAT = 'composer.openComposer';

/** The part of `vscode.commands` this needs. */
export interface EditorCommands {
  getCommands(filterInternal?: boolean): Thenable<string[]>;
  executeCommand<T>(command: string, ...args: unknown[]): Thenable<T>;
}

export async function showEditorChat(
  commands: EditorCommands,
  sessionId: string,
): Promise<boolean> {
  try {
    const known = new Set(await commands.getCommands(false));
    if (!known.has(FIND_CHAT) || !known.has(SHOW_CHAT)) return false;
    if (!(await commands.executeCommand<unknown>(FIND_CHAT, sessionId))) return false;
    await commands.executeCommand(SHOW_CHAT, sessionId);
    return true;
  } catch (err) {
    console.warn('[Pixel Agents] Could not show a chat of this window:', err);
    return false;
  }
}
