/**
 * Where local Cursor and Grok Build sessions keep their transcripts.
 *
 * Live Agents Window sessions on Windows (Grok Build) sit under
 * `~/.grok/agent-host-daemon/`: session state in `sessions/<id>/` and
 * transcripts in `projects/<project-key>/agent-transcripts/<id>/<id>.jsonl`.
 * Older layouts are still scanned: `~/.grok/agent-host`, `~/.grok/sessions`,
 * and `~/.cursor/projects`.
 *
 * `PIXEL_AGENTS_TRANSCRIPT_ROOTS` (path-delimiter separated) replaces the
 * defaults, so a test or a machine with another layout can point the scan.
 */

import * as os from 'os';
import * as path from 'path';

export type TranscriptSurface = 'grok-build' | 'cursor';

export interface TranscriptRoot {
  surface: TranscriptSurface;
  path: string;
}

/** The Agents Window's folder among `roots`: its sessions and its daemon's log. */
export function agentsWindowRoot(roots: readonly TranscriptRoot[]): string | undefined {
  return roots.find(
    (root) => root.surface === 'grok-build' && path.basename(root.path) !== 'sessions',
  )?.path;
}

/** Roots the local-transcript pollers scan, Grok Build first. */
export function localTranscriptRoots(
  home: string = os.homedir(),
  env: NodeJS.ProcessEnv = process.env,
): TranscriptRoot[] {
  const override = env.PIXEL_AGENTS_TRANSCRIPT_ROOTS?.trim();
  if (override) {
    return override
      .split(path.delimiter)
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((root) => ({
        surface: root.includes(`${path.sep}.cursor${path.sep}`) ? 'cursor' : 'grok-build',
        path: root,
      }));
  }
  return [
    { surface: 'grok-build', path: path.join(home, '.grok', 'agent-host-daemon') },
    { surface: 'grok-build', path: path.join(home, '.grok', 'agent-host') },
    { surface: 'grok-build', path: path.join(home, '.grok', 'sessions') },
    { surface: 'cursor', path: path.join(home, '.cursor', 'projects') },
  ];
}
