# Cursor and Grok in the office

This fork shows Cursor and Grok agents in the same office as Claude Code. Each agent gets its own character, which animates with what the agent is doing and shows **Done** when its turn ends. It works for:

- **Cursor chats** in the Cursor app (labelled `Cursor`)
- **`cursor-agent`** in a terminal (labelled `Cursor CLI`)
- **`grok`** in a terminal (labelled `Grok`)
- **Claude Code**, exactly as before

You don't launch these agents from the office. Start them as you always do, and they appear on their own through report-only hooks.

## Install the fork into Cursor

1. Uninstall Pixel Agents from the Marketplace if you have it. Both copies use the same extension id, and the Marketplace copy would replace this one when it updates.
2. Install the `.vsix`. Either run **Extensions: Install from VSIX…** from the command palette, or run this in a terminal:

   ```bash
   cursor --install-extension pixel-agents-1.7.0.vsix
   ```

3. In the Extensions view, open Pixel Agents' gear menu and turn off **Auto Update**, so a Marketplace release doesn't replace the fork.
4. Open the **Pixel Agents** panel. The first-run Intro's choices step has one **Live updates** box per agent: Claude Code, Cursor and Grok. All three start ticked; untick the ones you don't use, then press Continue. One Intro answers all three. You can change any of them later under **Settings → Claude Code / Cursor / Grok → Instant Detection (Hooks)**.

The same build also runs as the standalone browser office (`node dist/cli.js`, or `npx pixel-agents` once published), with the same hooks.

## What gets installed

| Agent                           | File                                                                                                           | Events                                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Cursor (app and `cursor-agent`) | `~/.cursor/hooks.json`. Your own entries are kept, with a one-time backup in `hooks.json.pixel-agents.backup`. | `sessionStart`, `sessionEnd`, `postToolUse`, `postToolUseFailure`, `afterAgentThought`, `stop`           |
| Grok                            | `~/.grok/hooks/pixel-agents.json`, a file of its own. No file of yours is changed.                             | `SessionStart`, `SessionEnd`, `PostToolUse`, `PostToolUseFailure`, `Stop`, `StopFailure`, `Notification` |
| Claude Code                     | `~/.claude/settings.json`, as before                                                                           | unchanged                                                                                                |

Each hook runs a small Node script (`~/.pixel-agents/hooks/cursor-hook.js` or `grok-hook.js`) that posts the event to the Pixel Agents server on `127.0.0.1` and exits.

**None of these hooks can block, approve or deny anything.** Only events that report what already happened are installed. Cursor's `preToolUse`, `beforeShellExecution`, `beforeMCPExecution`, `beforeReadFile` and `beforeSubmitPrompt` are left out, and so are Grok's `PreToolUse` and `UserPromptSubmit`. The Cursor script always prints `{}`, and a timeout or crash changes nothing. Prompts, replies, file contents and tool output are stripped before anything is sent: only tool names, file paths and commands go to the local server.

## Grok: trust the folder once

In an interactive session, grok runs your own hooks only in a folder you trust. With the Pixel Agents hooks installed, grok asks about trust when you open a project. Answer yes, or do one of these once per project:

- run `/hooks-trust` inside grok, or
- start it with `grok --trust`.

Trust covers the whole repository, and grok also uses it for that project's MCP servers, rules and skills. Your home directory counts as trusted, and so does a headless run (`grok -p`). `grok inspect` lists the Pixel Agents hooks: until you trust the folder, each one says it waits for folder trust, and grok sessions there won't appear in the office.

## Cursor CLI: use `cursor-agent`

Installing grok re-points `~/.local/bin/agent` to Grok. With both installed, start the Cursor CLI as `cursor-agent`.

## One session, one character

Grok can also run hooks written for Claude Code (`~/.claude/settings.json`) and for Cursor (`~/.cursor/hooks.json`, only when `[features] cursor_hook_entries` is on, which grok 2.0.25 leaves off by default). So a single grok session could fire all three sets of hooks. Each copy stands down when it isn't the agent it was written for: the Claude and Cursor scripts do nothing when `GROK_HOOK_EVENT` is set, and the Claude script also stands down for Cursor's payloads. On top of that, the server gives each session to the first agent type that reports it. Turning `cursor_hook_entries` on later can't produce a second character.

## Which sessions show up where

An editor window shows a session if any of these is true:

- it runs in one of the window's folders, or in a git worktree of one of them (the worktree's agent carries the worktree mark);
- it runs in one of the window's terminals;
- **Settings → Watch All Sessions** is on. Then every session on the machine shows, grouped by its project folder.

Characters are grouped by project: the git checkout a session runs in, so a worktree's agent sits with its repo. The standalone office treats the folder it was started in, and its Directories, the same way.

## Click to focus

- **`cursor-agent` and `grok` in a terminal of this window:** clicking the character focuses that terminal. The hook script reports its own parent processes, and the extension matches one of them to the shell of one of its terminals. This works even though `cursor-agent` hides its working directory on Linux.
- **Cursor chats:** shown, but there's nothing to focus. Cursor doesn't expose its chat panels to extensions.
- **Agents in an outside terminal (iTerm, tmux and so on):** shown when their folder belongs to the window, without a terminal to focus.

Terminal matching uses `/proc` on Linux and `ps` on macOS. On Windows, agents still show up, but terminals aren't matched.

## Statuses

| Shown                              | Cursor                                                                                     | Grok                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Working on a tool                  | each tool call, reported when it finishes (Cursor has no non-blocking "tool started" hook) | each tool call, reported when it finishes        |
| Thinking                           | `afterAgentThought`                                                                        | —                                                |
| Done                               | `stop` (Cursor sends no "waiting for input" signal)                                        | `Stop`, `StopFailure`                            |
| Needs approval / Waiting for input | —                                                                                          | a `Notification` about an approval or a question |
| Leaves                             | `sessionEnd` (closing the chat or exiting the CLI)                                         | `SessionEnd`                                     |

## Removing it

Turn off each **Instant Detection (Hooks)** switch in Settings, then uninstall the extension. The switch for Cursor removes only Pixel Agents' entries from `~/.cursor/hooks.json`, and the switch for Grok deletes `~/.grok/hooks/pixel-agents.json`.
