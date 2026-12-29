# Cursor and Grok in the office

This fork shows Cursor and Grok agents in the same office as Claude Code. Each agent gets its own character, which animates with what the agent is doing and shows **Done** when its turn ends. It works for:

- **Agents Window chats** (Grok Build), labelled `Grok Build`
- **Cursor chats** in the Cursor app (labelled `Cursor`)
- **`cursor-agent`** in a terminal (labelled `Cursor CLI`)
- **`grok`** in a terminal (labelled `Grok`)
- **Claude Code**, exactly as before

Start these agents as you always do. Cursor and Grok CLI sessions appear through report-only hooks. Agents Window chats do not fire those hooks: their session folder is written under `~/.grok/agent-host-daemon/sessions/<id>/` (a non-empty WAL while the turn runs; `meta.json` and the JSONL under `projects/<project-key>/agent-transcripts/<id>/` when the turn ends), and the office reads those files while Cursor live updates are on. A 0-byte WAL from opening a chat is not a turn. The first provider that reports a session owns it, so a hook and a transcript never make two characters.

The office's **+** launches the tool the Intro recorded: Cursor when it is selected, otherwise Grok, otherwise Claude Code. An office whose Intro never asked keeps launching Claude Code. A Cursor launch opens the Directory in the Agents Window (`grok-build --glass`, or `cursor --glass`), or starts `cursor-agent` when those launchers are absent. A free PC still opens a terminal to start `cursor-agent` or `grok` in.

Installing the extension (**Pixel Agents (MCC)**, `mcc.pixel-agents`), picking your tools and turning on live updates in the Intro, launching, the Windows notes and rolling the hooks back are in the [README's Getting started in Cursor](../README.md#getting-started-in-cursor). This page is the reference behind it. The same build also runs as the standalone browser office (`node dist/cli.js`), with the same hooks.

## What gets installed

| Agent                           | File                                                                                                           | Events                                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Cursor (app and `cursor-agent`) | `~/.cursor/hooks.json`. Your own entries are kept, with a one-time backup in `hooks.json.pixel-agents.backup`. | `sessionStart`, `sessionEnd`, `postToolUse`, `postToolUseFailure`, `afterAgentThought`, `stop`           |
| Grok                            | `~/.grok/hooks/pixel-agents.json`, a file of its own. No file of yours is changed.                             | `SessionStart`, `SessionEnd`, `PostToolUse`, `PostToolUseFailure`, `Stop`, `StopFailure`, `Notification` |
| Claude Code                     | `~/.claude/settings.json`, as before                                                                           | unchanged                                                                                                |

Each hook runs a small script (`~/.pixel-agents/hooks/cursor-hook.js` or `grok-hook.js`) that posts the event to the Pixel Agents server on `127.0.0.1` and exits. It runs with `node` when that is on your PATH, and otherwise with the editor's own binary in Node mode (`ELECTRON_RUN_AS_NODE=1`). For Grok that entry names the program and the script with no shell in between. Every start of the extension rewrites the entries, so they follow the editor when an update moves it. See the [Windows notes](../README.md#windows-notes) for what the Cursor entry looks like there.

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

A chat appears only when it has had real activity in the last day. Opening an old chat is not activity: an empty Agents Window WAL, a database open, or merely selecting the chat does not create a character. Finished chats leave the office shortly after they go quiet. Thinking is shown only while a turn is running.

An Agents Window session with no workspace folder is stored by Grok Build under `projects/unrooted-<sessionId>`. That name is a host folder, not a Directory. The character is labelled with the session title, or `No folder` when the chat has none. Such a chat has no folder of its own, so it shows when **Watch All Sessions** is on.

An editor window shows a session if any of these is true:

- it runs in one of the window's folders, or in a git worktree of one of them (the worktree's agent carries the worktree mark);
- it runs in one of the window's terminals;
- **Settings → Watch All Sessions** is on. Then every session on the machine shows, grouped by its project folder.

Characters are grouped by project: the git checkout a session runs in, so a worktree's agent sits with its repo. The standalone office treats the folder it was started in, and its Directories, the same way.

## Click to focus

- **`cursor-agent` and `grok` in a terminal of this window:** clicking the character focuses that terminal. The hook script reports its own parent processes, and the extension matches one of them to the shell of one of its terminals. This works even though `cursor-agent` hides its working directory on Linux.
- **Agents Window chats:** clicking the character opens the chat in the Agents Window, through Cursor's own `cursor://` link for a session id. The browser office does the same when it is open on the computer the chats run on. The link shows the chat and nothing more.
- **Cursor editor chats:** clicking the character shows the chat when it belongs to this editor window and Cursor can find it by its id. Cursor documents no way to do this, so it may stop working with an update.
- **Anything else** (iTerm, tmux, a chat of another editor window): the character is selected, and a note at the foot of the office names the session and says why it can't be opened.

A click never approves, answers or sends anything.

Terminal matching uses `/proc` on Linux and `ps` on macOS. On Windows the hook asks PowerShell for the process table once per session, only when it runs inside an editor terminal, and caches the answer under `%TEMP%\pixel-agents-ancestry` ([Windows notes](../README.md#windows-notes)).

## Statuses

| Shown                              | Cursor                                                                                     | Grok                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Working on a tool                  | each tool call, reported when it finishes (Cursor has no non-blocking "tool started" hook) | each tool call, reported when it finishes        |
| Thinking                           | `afterAgentThought`                                                                        | a running Agents Window turn (non-empty WAL)     |
| Done                               | `stop` (Cursor sends no "waiting for input" signal)                                        | `Stop`, `StopFailure`                            |
| Needs approval / Waiting for input | an Agents Window chat only (below)                                                         | a `Notification` about an approval or a question |
| Leaves                             | `sessionEnd` (closing the chat or exiting the CLI)                                         | `SessionEnd`                                     |

**Agents Window chats waiting on you.** Neither the hooks nor the session files say that a chat waits for an approval or an answer, so the office also reads the end of the Agents Window's own log, `~/.grok/agent-host-daemon/daemon.log`, while Cursor or Grok live updates are on. A chat then joins the line at the approvals desk when it asks to run a command, holds up an edit or a delete for your approval, or asks a question, and leaves it once you answer or its turn ends. The office only reads: it changes neither the log nor the session's database, and keeps nothing but event names, tool names, ids and times, never a command or a chat's text.

- With several chats running, the log line's call id is looked up in their session files. A wait that can't be placed on exactly one chat is not shown on any.
- It shows a few seconds late: the log is read every 3 s, and a delete counts as waiting once it has been open for 3 s.
- A wait that began before the office started isn't shown. MCP approvals aren't either.
- The log is the app's internals, not something it promises. If an update changes it, chats stop joining the line and everything else works as before.

Cursor's editor chats have no such signal, so they show no approval.

## Removing it

Turn off an agent's **Instant Detection (Hooks)** switch in Settings, or uninstall the extension to remove all of them. The switch for Cursor removes only Pixel Agents' entries from `~/.cursor/hooks.json`, and the switch for Grok deletes `~/.grok/hooks/pixel-agents.json`. To do it by hand, see [Rolling back the hooks](../README.md#rolling-back-the-hooks).
