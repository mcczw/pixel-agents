<h1 align="center">
  <a href="https://github.com/pixel-agents-hq/pixel-agents/discussions">
    <img src="webview-ui/public/banner.png" alt="Pixel Agents" width="728">
  </a>
</h1>
<div align="center">

[![version](https://img.shields.io/endpoint?url=https%3A%2F%2Fgist.githubusercontent.com%2Fpablodelucca%2F3cd28398fa4a2c0a636e1d51d41aee39%2Fraw%2Fversion.json)](https://github.com/pixel-agents-hq/pixel-agents/releases)
[![marketplaces](https://img.shields.io/endpoint?url=https%3A%2F%2Fgist.githubusercontent.com%2Fpablodelucca%2F3cd28398fa4a2c0a636e1d51d41aee39%2Fraw%2Finstalls.json)](https://marketplace.visualstudio.com/items?itemName=pablodelucca.pixel-agents)
[![npm downloads](https://img.shields.io/endpoint?url=https%3A%2F%2Fgist.githubusercontent.com%2Fpablodelucca%2F3cd28398fa4a2c0a636e1d51d41aee39%2Fraw%2Fnpm-downloads.json)](https://www.npmjs.com/package/pixel-agents)
[![stars](https://img.shields.io/github/stars/pixel-agents-hq/pixel-agents?logo=github&color=0183ff&style=flat)](https://github.com/pixel-agents-hq/pixel-agents/stargazers)
[![license](https://img.shields.io/github/license/pixel-agents-hq/pixel-agents?color=0183ff&style=flat)](https://github.com/pixel-agents-hq/pixel-agents/blob/main/LICENSE)
[![discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white&style=flat)](https://discord.gg/Yk7jXebv9H)

</div>

<div align="center">
<a href="https://pixel-agents.com">🌐 Website</a> • <a href="https://marketplace.visualstudio.com/items?itemName=pablodelucca.pixel-agents">🛒 VS Code</a> • <a href="https://open-vsx.org/extension/pablodelucca/pixel-agents">🛒 Open VSX</a> • <a href="https://www.npmjs.com/package/pixel-agents">📦 npm</a> • <a href="https://discord.gg/Yk7jXebv9H">👾 Discord</a> • <a href="CONTRIBUTING.md">🤝 Contributing</a> • <a href="CHANGELOG.md">📋 Changelog</a>
</div>

<br/>

> **This is the MCC fork of Pixel Agents, built for Cursor.** It installs as its own extension, **Pixel Agents (MCC)** (`mcc.pixel-agents`), and adds Cursor chats, `cursor-agent` and `grok` to the office. Claude Code keeps working as in [upstream Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents), whose links and badges are above.

Pixel Agents turns your AI coding agents into animated pixel-art characters working in a tiny office. They walk to their desks, sit down, type when they're editing files, read when they're searching, and show **Done** when their turn ends. In Cursor, every chat in the app and every `cursor-agent` or `grok` session in a terminal gets its own character, and clicking a terminal agent's character takes you to its terminal.

![Pixel Agents screenshot](webview-ui/public/office.png)

## Features

- **One agent, one character** — every Cursor chat, `cursor-agent`, `grok` or Claude Code session gets its own animated character
- **Live activity tracking** — characters animate based on what the agent is actually doing (writing, reading, running commands). Claude Code's sub-agents and teammates show up as their own characters
- **Notifications** — speech bubbles, plus optional chimes, when an agent needs input or permission or finishes its turn
- **Office layout editor** — design your office with floors, walls, furniture, and named Areas; layouts are saved across windows, export as JSON, and take external asset packs
- **Your own team** — design your agents: a wardrobe of bodies, hair, clothes and accessories, colour pickers, a pixel editor, and custom items. The pixel art is based on the amazing work of [JIK-A-4, Metro City](https://jik-a-4.itch.io/metrocity-free-topdown-character-pack).
- **In the browser and on your phone** — the standalone office launches agents into an embedded terminal. On a phone, via Tailscale, it can become an app with the office and the terminal a swipe apart
- **Recent conversations** — past sessions listed per Directory, resumed with one click as the character they had
- **Usage and context bars** — health bars for your plan limits, and one on every agent for the context it has left
- **Office radio** — procedural 8-bit background music with moods and shareable song codes
- **Agents that work the office** — with the [Pixel Office MCP](#pixel-office-mcp), agents you launch can see the office, rearrange it, launch helpers and message each other, and you watch them walk over to do it
- **A hands-on tutorial** — at the end of the first-run Intro, [the greeter, Byte, can become a real agent](#the-tutorial) and show you around the office
- **Worktrees** — launch an agent into a git Worktree of its own; when it leaves, the office removes, parks or asks about it depending on what it holds
- **PCs that open a shell** — click a free PC for a terminal on the host in its Area's Directory
- **Files to the terminal** — drop, attach or paste files into an agent's terminal: they are saved on the host and their paths typed in

<p align="center">
  <img src="webview-ui/public/characters.png" alt="Pixel Agents characters" width="600" style="image-rendering: pixelated;">
</p>

## Requirements

- **Cursor** on Windows, macOS or Linux (any editor based on VS Code 1.105.0 or later also works)
- **No Node.js needed.** When `node` isn't on your PATH, the hooks run with Cursor's own runtime ([Windows notes](#windows-notes))
- Any of the agents you want to see: Cursor's chats, the Cursor CLI (`cursor-agent`), the Grok CLI (`grok`), or [Claude Code](#also-supported-claude-code)

## Getting started in Cursor

### 1. Install the extension

1. Get the `.vsix` (for example `pixel-agents-1.7.0-mcc.vsix`), or build one from this repository with `npm install && npm run package && npx @vscode/vsce package`.
2. In Cursor, run **Extensions: Install from VSIX…** from the command palette and pick the file. Or, from a terminal:

   ```bash
   cursor --install-extension pixel-agents-1.7.0-mcc.vsix
   ```

3. It appears in the Extensions view as **Pixel Agents (MCC)**, with the id `mcc.pixel-agents`. It isn't published on any marketplace, so nothing updates it behind your back: install a newer `.vsix` the same way to update.

**If you also have the official Pixel Agents** (`pablodelucca.pixel-agents`), uninstall it. Both extensions register the same panel, commands and `pixel-agents.*` settings, so only one of them should run. If you'd rather keep the official one installed, **disable** it, and in its gear menu turn off **Auto Update** so a Marketplace release doesn't change it under you. Your office layout, characters and settings live in `~/.pixel-agents/` and carry over between the two.

### 2. Turn on live updates in the Intro

Open the **Pixel Agents** panel (command palette: **Pixel Agents: Show Panel**). The first-run Intro asks **Which tools do you use?** with a card each for **Claude Code**, **Cursor** and **Grok**, ticked where it found the tool on this computer (the Cursor app counts). Tick the ones you use and press **Continue**. The Intro then sets up only those: Claude Code's install and sign-in steps, its usage bars and the Pixel Office MCP appear only when Claude Code is ticked, and the next step offers **Live updates** for each ticked tool. Leave them ticked and press **Continue**. That installs the hooks the office listens to ([what gets installed](docs/cursor-and-grok.md#what-gets-installed)).

- A tool you leave unticked gets no hooks. Turn its **Live updates** on later under **Settings → Cursor / Grok / Claude Code → Instant Detection (Hooks)**, or replay the tour from **Settings → Help → Replay the Intro**.
- At the end, the greeter offers a tour. With Claude Code ticked and installed, the greeter becomes a Claude Code agent that shows you around. Otherwise the tour is a checklist of first steps that tick themselves off as you do them, and nothing is launched.

**The hooks only report; they can't block, approve or deny anything.** Only events that report what already happened are installed. Prompts, replies, file contents and tool output never leave the hook: only tool names, file paths and commands reach the office, which listens on `127.0.0.1` only.

### 3. Start your agents

Start your agents the way you always do. Each one appears with its first event, sits at a desk, animates while it works, and shows **Done** when its turn ends. A chat with no real activity in the last day does not get a character, and opening an old chat does not count as activity. An Agents Window chat with no workspace folder is labelled with its title, or `No folder` when it has none.

| You start                               | Its character is labelled | Click it to                          |
| --------------------------------------- | ------------------------- | ------------------------------------ |
| A chat in the Agents Window             | `Grok Build`              | open the chat there                  |
| A chat in Cursor's chat panel           | `Cursor`                  | show the chat, in this window        |
| `cursor-agent` in a Cursor terminal     | `Cursor CLI`              | focus that terminal                  |
| `grok` in a Cursor terminal             | `Grok`                    | focus that terminal                  |
| `cursor-agent` or `grok` in iTerm, tmux | `Cursor CLI` / `Grok`     | (selected: the office can't open it) |

- **A click only shows the session**: it never approves or answers. When a session can't be opened from the office, a note names it and says why. [Details](docs/cursor-and-grok.md#click-to-focus).
- **`grok` needs folder trust once per project**: answer yes when grok asks, run `/hooks-trust` inside grok, or start it with `grok --trust`. Until then grok skips your hooks there and its sessions don't appear. [More on grok's trust](docs/cursor-and-grok.md#grok-trust-the-folder-once).
- **Start the Cursor CLI as `cursor-agent`.** Installing grok re-points `agent` to Grok.
- A window shows the sessions in its own folders and terminals. To see every session on the machine, turn on **Settings → Watch All Sessions**. [Details](docs/cursor-and-grok.md#which-sessions-show-up-where).

### 4. Launch agents from the office

- **A terminal agent, from a PC:** click a free PC in the office. It opens a Cursor terminal in that Area's Directory (or the window's first folder) and lights the PC. Type `cursor-agent` or `grok` there: the agent's character joins the office, and clicking it brings you back to that terminal.
- **From +:** the **+** button (bottom left) launches the tool the Intro recorded. Cursor selected (alone, or with other tools) opens that Directory in the Agents Window (`grok-build --glass` or `cursor --glass`), or starts `cursor-agent` if those launchers are absent. Grok selected and Cursor not starts `grok`. Claude Code selected, or an office whose Intro never asked, launches Claude Code. The recent-conversations list still resumes Claude Code. If more than one tool is selected, + says which one it launches.
- **A Cursor chat:** start it in the Agents Window or Cursor's chat panel as usual. Agents Window chats write their sessions under `~/.grok/agent-host-daemon/` and do not fire Cursor hooks; the office reads those files while Cursor live updates are on.

### Windows notes

- **No Node.js needed.** When there's no `node` on your PATH, the Cursor and Grok hooks run with Cursor's own `Cursor.exe` in Node mode (`ELECTRON_RUN_AS_NODE=1`). Cursor runs hook commands through PowerShell, so the entry in `%USERPROFILE%\.cursor\hooks.json` reads `$env:ELECTRON_RUN_AS_NODE='1'; & 'C:\…\Cursor.exe' 'C:\Users\you\.pixel-agents\hooks\cursor-hook.js'`. Each start of the extension rewrites it, so it follows Cursor when an update moves it, and switches to `node "<script>"` if you install Node later.
- **Workspace folders** that Cursor reports as `/E:/My Projects` are read as `E:\My Projects`, and the byte order mark PowerShell puts in front of a hook's input is skipped.
- **Click to focus** on Windows: the first event of a `cursor-agent` or `grok` session in a Cursor terminal runs one PowerShell process lookup (`Get-CimInstance Win32_Process`) to find which terminal it runs in, cached for the session under `%TEMP%\pixel-agents-ancestry`. That first event can take a second or two longer; later events don't. Cursor chats and agents outside Cursor's terminals skip the lookup.
- If Cursor has `hooks.json` open while the extension updates it, the write is retried.
- The **Claude Code** hooks still run `node`, which a Claude Code install brings along.

### Rolling back the hooks

- **One agent at a time:** turn off **Settings → Cursor / Grok / Claude Code → Instant Detection (Hooks)**. Cursor's switch removes only Pixel Agents' entries from `~/.cursor/hooks.json` and keeps yours; Grok's deletes `~/.grok/hooks/pixel-agents.json`, a file of its own.
- **Everything:** uninstall **Pixel Agents (MCC)**. Its uninstall step removes the Cursor, Grok and Claude Code hooks once Cursor finishes removing the extension (after a restart, if Cursor asks for one).
- **By hand** (on Windows, `~` is `%USERPROFILE%`):
  - In `~/.cursor/hooks.json`, delete the entries whose command names `.pixel-agents/hooks/cursor-hook.js`. If the file held hooks of yours before Pixel Agents first changed it, that original is in `~/.cursor/hooks.json.pixel-agents.backup`; restoring it also drops anything you've added since.
  - Delete `~/.grok/hooks/pixel-agents.json`.
  - Optionally delete `~/.pixel-agents/hooks/`, the scripts the entries run. Delete all of `~/.pixel-agents/` to also forget the office layout, characters and settings.

The full reference for Cursor and Grok — the events installed, how one grok session is kept to one character, the statuses each agent can show — is in [docs/cursor-and-grok.md](docs/cursor-and-grok.md).

## Also supported: Claude Code

Claude Code works as in upstream Pixel Agents, alongside the Cursor and Grok agents. Install and sign in to the [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code), and keep its **Live updates** box ticked in the Intro (or turn on **Settings → Claude Code → Instant Detection (Hooks)**).

### Claude Code in the editor

1. Open the **Pixel Agents** panel.
2. Click **+** (bottom left) to open its drawer of **Directories**, then click one to launch the tool + is set to. With Claude Code selected, that is Claude Code in an editor terminal. The drawer is empty at first: turn on **Settings → Show Workspace Folders**, or add a folder with **+ Directory** (see [Directories](#directories) below).

Choose how much agents ask before they act in **Settings → Agents → Permission Mode**: **Ask** (Claude Code's own default), **Auto** (safe actions go through, risky ones still ask; the office's default) or **Skip** (`--dangerously-skip-permissions`: never asks). It applies to every agent launched or resumed from that host until you change it. Only use Skip when you accept the security implications.

Pixel Agents also detects Claude sessions started outside the extension. Turn on **Settings → Watch All Sessions** to include sessions from other workspaces.

### Standalone CLI

The same office also runs as a browser app, useful for tmux, remote, and non-editor workflows. It launches Claude Code into an embedded terminal, and Cursor and Grok sessions show up in it too. The extension and the standalone office can run side by side: both share the office layout but keep separate agents and settings.

`npx pixel-agents` runs upstream's npm package, without this fork's Cursor and Grok support. To run this fork's, build it and start `dist/cli.js`:

```bash
npm install && npm run package
node dist/cli.js
```

The CLI prints a local URL. Click **+** to open the drawer of Directories: add one with **+ Directory**, or turn on **Settings → Show Start Directory** to list the folder you started in. Pick a Directory to launch the tool + is set to (on a phone, tap the **+** card). Sessions started in your own terminal show up too. Upstream's package installs globally with:

```bash
npm install --global pixel-agents
pixel-agents
```

Use a fixed address or port when needed (the same flags work with `node dist/cli.js`):

```bash
pixel-agents --port 3100
pixel-agents --host 127.0.0.1 --port 3100
pixel-agents --no-terminal
pixel-agents --help
```

The printed URL carries a `?token=`. Without it you can watch the office in a sort of read-only mode: no agents can be launched, terminals are not shown, and layout and settings cannot be edited. The token is kept in `~/.pixel-agents/standalone-token`, so a bookmark keeps working if you also fix `--port`. Treat the URL as a secret: whoever holds it can do all of the above.

### On your phone, via Tailscale

1. Install [Tailscale](https://tailscale.com/download) on the computer running Pixel Agents and on your phone, both signed in to the same tailnet.
2. Start the server on a fixed port, allowing the computer's tailnet name:

   ```bash
   pixel-agents --port 3100 --allowed-host my-computer.my-tailnet.ts.net
   ```

3. Serve it to your tailnet over HTTPS:

   ```bash
   tailscale serve --bg 3100
   ```

4. On your phone, open `https://my-computer.my-tailnet.ts.net/?token=…` (the `?token=` from the URL the CLI printed) and add it to the home screen. The fixed port keeps that shortcut working across restarts.

Only devices on your tailnet can reach it.

## Customizing the Office

### Layout

Click **Layout** to edit the office: paint floors, walls and carpets, place and recolour furniture, add pets you can click on, and paint named **Areas** that a Directory's agents prefer to sit in. Layouts can be exported and imported as JSON. The default office comes with three Areas: Approvals, Studio and Lounge.

Two Area names have a job. Agents that need your approval or an answer line up at the desk in **Approvals**, in front of your own character, and agents whose turn is over rest in the **Lounge**. To add either to an office you already have, paint an Area with that name. Approvals also needs a desk with a chair behind it and free floor in front.

### Office assets

Use **Settings → External assets** to link a pack of furniture, characters and pets, or a single furniture folder or image, or to import one from the device you are on (the office keeps its own copy). See [docs/external-assets.md](docs/external-assets.md) for furniture directory structure and manifest details. The visual asset manager at `scripts/asset-manager.html` helps create furniture manifests.

### Directories

A Directory is a folder you launch agents into. Click **+** to open the drawer, then **+ Directory** to add one: a name, a path (suggested from your past Claude Code sessions), and optionally the Areas its agents should sit in and the characters they wear by default. The pencil on a row you added edits or deletes it; on the start directory's row (marked **host**) it sets the default characters. On a phone, long-press the row.

Your workspace folders (VS Code) or the directory the CLI started in (standalone) are listed too once you turn on **Settings → Show Workspace Folders** or **Show Start Directory**.

### Characters

Open the roster from the arrow beside **+** and press a character's pencil (or **+ New**) to open the **Characters** view. Dress a character from the wardrobe tabs, recolour any piece, and touch up pixels in the editor; a piece you redraw can be saved as a custom item for the rest of the cast. Nothing changes in the office until you press **Save**. Characters export as a PNG or a config file, and the whole roster as a zip.

Picking a character in the roster and then a Directory launches an agent as that character. In a Directory's settings you can also list its default characters, so its agents are recognisable at a glance.

## Pixel Office MCP

The **Pixel Agents Office MCP** (Pixel Office MCP for short) lets the agents you launch from the office see and act on it. An agent can list who else is working and what they are doing, read and rearrange the office, launch a helper into another Directory with a first instruction, read another agent's terminal and message it, and close agents when the work is done. You see it happen in the office: a character walks over to the agent it messages and the gist opens in a dialog at the office's foot, an agent sent on a visit walks to the spot, and a layout edit builds outward from where the editing agent's character stands.

### Turning it on

- **The Intro asks.** The first-run tour's choices step has a box for it (off to start) beside the live updates and usage bars ones; if you finished the tour before it existed, the greeter asks this one alone. Unanswered means no: agents launched meanwhile get nothing.
- **Settings → Pixel Office MCP** turns it on or off at any time. Off takes effect at once, also for agents already running.
- **Tool groups** — on the same page, each group of tools (layout, characters, agents, Directories, shells, help) is off, read-only (agents may look but not change anything) or full, and the group's **Tools** button switches single tools by hand. Also at once.

Ask an agent in plain words — "start an agent in the api repo to review the README", "tell agent 3 the tests pass", "make a room for the docs repo" — and it picks the tools.

### What it never does

- **Nothing is installed.** Nothing is written to your `~/.claude` files. The office adds `--mcp-config <file>` to the agents it launches or resumes, so agents started outside the office (in your own terminal, or adopted by Watch All Sessions) never get it.
- **Each agent has its own key.** The file, readable only by you under `~/.pixel-agents/mcp/`, holds the server address and a key made for that one agent. It stops working when the agent leaves, when the server stops, or when you turn the feature off — and it is never the server token in your browser's URL. Agents kept alive across a `--pty-host` restart need a resume to get access back.
- **Claude Code still asks.** Its own MCP permission prompts apply in the agent's terminal, so you can approve risky calls there.
- **A read-only office stays read-only.** A browser without the token can't reach any of it.
- **Your unsaved work wins.** Layout edits wait while someone has unsaved changes in the layout editor, and undoing an agent's edit is refused once the layout has changed since.

### Tools

| Tool                  | What an agent can do                                                                                                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_agents`         | See every agent: id, nickname, Directory, Worktree, status, activity, sub-agents, context left, conversation title, team, seat and Area, character, whether it can be messaged, and which one is itself     |
| `get_layout`          | Read the office: a summary of Areas, seats and furniture by default, or the furniture list, or a tile map                                                                                                   |
| `list_catalog`        | See what can be placed: furniture, floor patterns, wall sets, carpets, pets                                                                                                                                 |
| `edit_layout`         | Change the office in one all-or-nothing batch: furniture, floors, walls, erase, carpets, pets, Areas and their Directories, grid size                                                                       |
| `picture_layout`      | Take a picture of the office as you see it, to check a layout edit                                                                                                                                          |
| `undo_layout_edit`    | Undo the last agent layout edit (also a button in the layout editor: "Undo <agent>'s edit")                                                                                                                 |
| `visit`               | Walk a character to a tile or next to a piece of furniture, briefly or to stay until its agent has work                                                                                                     |
| `launch_agent`        | Launch an agent into a Directory with a first message, character, seat, nickname, new Worktree, model or permission mode, or resume a past conversation (skipping permissions only when Settings allows it) |
| `close_agent`         | Close an agent, answering the Worktree question if its Worktree has uncommitted files                                                                                                                       |
| `read_agent_terminal` | Read another agent's terminal screen                                                                                                                                                                        |
| `send_message`        | Type text (tagged with who sent it) or press keys (to answer a prompt or a menu) in other agents' terminals                                                                                                 |
| `list_characters`     | See the cast (with pictures on request) and `list_wardrobe` what characters are made of; `edit_characters` creates, changes and deletes them, `undo_character_edit` undoes the last agent edit              |
| `list_directories`    | See the Directories, with their Areas, default characters and Worktree settings; `edit_directories` adds, changes and removes yours                                                                         |
| `list_pc_shells`      | See the PCs' shells; `open_pc_shell`, `read_pc_shell`, `type_in_pc_shell` and `close_pc_shell` drive them as you would (standalone only)                                                                    |
| `get_feature_guide`   | Read what Pixel Agents does, feature by feature, to answer your questions about the office accurately                                                                                                       |
| `tutorial`            | The tutorial's quests and progress; its Guide also gets its skill's name (the brief on request) and skips a quest when you ask it to. Quests tick when the office sees them                                 |

In VS Code there is no screen to read: `read_agent_terminal` gives an agent's status only, and `send_message` types text only, and only to agents that are done or working. `launch_agent` and `close_agent` aren't offered in VS Code yet: agents there are launched and closed from the office.

### The tutorial

The Intro's last step offers a guided tour, saying up front what yes does, because the tour is run by a **real Claude Code session**: the greeter (Byte, unless you renamed that character) walks to a free desk, sits down, and becomes an agent with its own terminal and card: the Guide. It tells you what Pixel Agents is, then asks whether you'd like to try something in particular or be shown around. It uses your plan like any session you start. It needs the Pixel Office MCP on, and you can start it later from **Settings → Help → Replay the Tutorial**, where one of your characters joins already seated as the Guide.

- **Four first steps, in any order**: create your first character, add a project (a Directory), put an agent to work, and make the office yours. Each ticks itself off when the office sees it happen. Along the way the Guide offers more (an Area for your Directory, default characters, resuming conversations, what agents can do through the Pixel Office MCP), and it stays around once you're done.
- **A checklist** sits collapsed at the top right; open it to see progress, **Skip** a step, or **Quit** at any time: quitting closes the Guide's session. Once every step is done it says so and goes away.
- **How the Guide knows what to do**: an onboarding skill, loaded for that one session with `--plugin-dir` from a folder under `~/.pixel-agents` (nothing is installed into `~/.claude`).
- **What the Guide may do**: read the office without asking (its read-only tools are pre-approved for this one session). It runs in Claude Code's auto mode, even when Settings skips permissions: safe actions go ahead, and anything risky waits for Claude Code's own permission prompt in its terminal. It launches into the folder `pixel-agents` was started in (VS Code: the first workspace folder).

## Where This Is Going

The vision is to play a game and build a product. Two goals follow from it: to build a familiar, intuitive interface for running and orchestrating a lot of agents; and to make the hours you spend doing it feel less like administration and more like play.

Three things get there, and they are happening in parallel, not in sequence:

- **Actually a game.** Scores for whatever you care about. Furniture that _does_ things. Offices you open like save files, one per project.
- **Expand the orchestration frontier.** Embedded orchestration. Form a team by dragging a box around them. Hand work between agents. Point them at a board and let them pick up tasks themselves.
- **Everywhere, with everything.** Today it's Claude Code in VS Code or the browser. It should be whatever agent you run, wherever you work. A new CLI is a subdirectory, not a rewrite — this is where help is most useful right now.

Most of this is still ahead. See [Issues](https://github.com/pixel-agents-hq/pixel-agents/issues) and [Discussions](https://github.com/pixel-agents-hq/pixel-agents/discussions) for what's open, and [CONTRIBUTING.md](CONTRIBUTING.md) to jump in.

## How It Works

Cursor's app and `cursor-agent` run the user hooks in `~/.cursor/hooks.json`, and `grok` runs `~/.grok/hooks/pixel-agents.json`. Each hook runs a small script that posts a slimmed copy of the event to the Pixel Agents server on `127.0.0.1`, along with its own parent processes so the office can find the agent's terminal, and exits. Agents Window chats do not fire those hooks: while Cursor live updates are on, the office also reads their session files under `~/.grok/agent-host-daemon/`. A session already shown from a hook is not shown a second time. See [docs/cursor-and-grok.md](docs/cursor-and-grok.md).

Pixel Agents uses two Claude Code detection paths:

- **Hooks mode** (default) — a hook script receives Claude events such as `SessionStart`, `PreToolUse`, `PermissionRequest`, and `Stop`. It discovers active Pixel Agents servers and sends authenticated events to each one.
- **Heuristic mode** (fallback) — when hooks are unavailable, the runtime infers agent status by scanning Claude's JSONL session transcripts under `~/.claude/projects/`. Transcripts are also read in hooks mode for details not present in an event.

Pixel Agents does not modify Claude Code. Its hook configuration and persistent data live under `~/.claude/` and `~/.pixel-agents/` respectively. The usage bars are opt-in (**Settings → Usage Bars**): Claude Code reports plan limits only to its status line, so turning them on wraps your `statusLine` command in `~/.claude/settings.json` (yours keeps running unchanged), and turning them off restores it.

## Development

To build from source, run the tests, or add support for another agent CLI, see [CONTRIBUTING.md](CONTRIBUTING.md). It covers setup, the project structure, how an event reaches the office, the asset format, and the hosted test reports. The end-to-end suite is described in [e2e/README.md](e2e/README.md).

## Troubleshooting

- **Standalone will not start:** verify Node.js 20+, omit `--port` to choose a free port, or select another fixed port.
- **An agent is missing:** confirm its agent's **Settings → Cursor / Grok / Claude Code → Instant Detection (Hooks)** is on and that the session belongs to the current workspace. Enable **Watch All Sessions** if needed. A `grok` session in an untrusted folder sends nothing: see [step 3](#3-start-your-agents).
- **Cursor agents don't appear on Windows:** check that `%USERPROFILE%\.cursor\hooks.json` has the Pixel Agents entries (turning the Cursor switch off and on rewrites them), and reload the Cursor window. Cursor's **Hooks** output channel shows each hook run and its errors.
- **Two Pixel Agents panels, or commands that do nothing:** the official extension is still enabled beside this one. Uninstall or disable it ([step 1](#1-install-the-extension)).
- **The UI looks disconnected:** open **Settings → Debug View** to inspect the server connection, transcript path, and latest agent data.
- **Extension and standalone are both running:** this is supported. Current versions create separate files under `~/.pixel-agents/servers/`; stopping one does not remove the other.

Still stuck? Ask in [Discord](https://discord.gg/Yk7jXebv9H) or open an [issue](https://github.com/pixel-agents-hq/pixel-agents/issues).

## Community & Contributing

Join the [Discord](https://discord.gg/Yk7jXebv9H) to chat with other users and follow development. Use [Issues](https://github.com/pixel-agents-hq/pixel-agents/issues) to report bugs or request features, and [Discussions](https://github.com/pixel-agents-hq/pixel-agents/discussions) for questions and ideas.

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request and read our [Code of Conduct](CODE_OF_CONDUCT.md) before participating.

## Supporting the Project

<a href="https://github.com/sponsors/pablodelucca">
  <img src="https://img.shields.io/badge/Sponsor-GitHub-ea4aaa?logo=github" alt="GitHub Sponsors">
</a>
<a href="https://ko-fi.com/pablodelucca">
  <img src="https://img.shields.io/badge/Support-Ko--fi-ff5e5b?logo=ko-fi" alt="Ko-fi">
</a>

## Star History

<a href="https://www.star-history.com/?repos=pixel-agents-hq%2Fpixel-agents&type=date&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=pixel-agents-hq/pixel-agents&type=date&theme=dark&legend=bottom-right&sealed_token=Vn3YGMuZ_HFZAf56zIUQGCBJDYtDq38sOReKlcxWklxR_ilwVLynb7CPraf5uPhnAU7fwHXXoO88tzLkq9tpEYIExl4N8tcXOmu0ehAXPu5DdXNwjixYsxb00LSfeJ25f_jLkcZcTpRKLKYOb9p4_dR1jjAyrWDs7aicdbqejaDtLcVyj-oSoKkBfrS5" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=pixel-agents-hq/pixel-agents&type=date&legend=bottom-right&sealed_token=Vn3YGMuZ_HFZAf56zIUQGCBJDYtDq38sOReKlcxWklxR_ilwVLynb7CPraf5uPhnAU7fwHXXoO88tzLkq9tpEYIExl4N8tcXOmu0ehAXPu5DdXNwjixYsxb00LSfeJ25f_jLkcZcTpRKLKYOb9p4_dR1jjAyrWDs7aicdbqejaDtLcVyj-oSoKkBfrS5" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=pixel-agents-hq/pixel-agents&type=date&legend=bottom-right&sealed_token=Vn3YGMuZ_HFZAf56zIUQGCBJDYtDq38sOReKlcxWklxR_ilwVLynb7CPraf5uPhnAU7fwHXXoO88tzLkq9tpEYIExl4N8tcXOmu0ehAXPu5DdXNwjixYsxb00LSfeJ25f_jLkcZcTpRKLKYOb9p4_dR1jjAyrWDs7aicdbqejaDtLcVyj-oSoKkBfrS5" />
 </picture>
</a>

## License

Pixel Agents is available under the [MIT License](LICENSE).
