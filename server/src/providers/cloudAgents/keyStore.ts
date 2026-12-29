/**
 * The Cloud agents API key. Read from the surface's setting; never logged,
 * never put in layout.json, config.json, state files, or a ServerMessage.
 *
 * Standalone keeps it in `~/.pixel-agents/cloud-agents-key` (0600). VS Code
 * registers a reader (and writer) for `pixel-agents.cloudAgentsApiKey`.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { PIXEL_AGENTS_DIR } from '../../constants.js';

export const CLOUD_AGENTS_KEY_FILE = 'cloud-agents-key';

let keyReader: (() => string) | null = null;
let keyWriter: ((key: string) => void | PromiseLike<void>) | null = null;
let pollNow: (() => Promise<void>) | null = null;

export function setCloudAgentsKeyAccess(
  reader: () => string,
  writer?: (key: string) => void | PromiseLike<void>,
): void {
  keyReader = reader;
  keyWriter = writer ?? null;
}

function keyFilePath(): string {
  return path.join(os.homedir(), PIXEL_AGENTS_DIR, CLOUD_AGENTS_KEY_FILE);
}

function readStandaloneKey(): string {
  try {
    return fs.readFileSync(keyFilePath(), 'utf8').trim();
  } catch {
    return '';
  }
}

function writeStandaloneKey(key: string): void {
  const dir = path.join(os.homedir(), PIXEL_AGENTS_DIR);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = keyFilePath();
  if (!key) {
    try {
      fs.unlinkSync(file);
    } catch {
      /* already gone */
    }
    return;
  }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${key}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* Windows has no POSIX mode */
  }
}

/** The key as currently stored, trimmed. Empty = none. Never log the result. */
export function readCloudAgentsApiKey(): string {
  const raw = keyReader ? keyReader() : readStandaloneKey();
  return typeof raw === 'string' ? raw.trim() : '';
}

export function cloudAgentsKeyIsSet(): boolean {
  return readCloudAgentsApiKey().length > 0;
}

/**
 * Store a key from the Settings field. Empty clears it. VS Code writes the
 * application setting; standalone writes the 0600 file. The value is never
 * echoed back.
 */
export async function writeCloudAgentsApiKey(key: string): Promise<void> {
  const trimmed = key.trim();
  if (keyWriter) {
    await keyWriter(trimmed);
    return;
  }
  writeStandaloneKey(trimmed);
}

/** The running poll loop, so a key change is read at once. */
export function bindCloudAgentsPoll(handle: { pollNow(): Promise<void> } | null): void {
  pollNow = handle ? () => handle.pollNow() : null;
}

export async function pollCloudAgentsNow(): Promise<void> {
  await pollNow?.();
}

/** Tests: drop the VS Code override so the standalone file is used. */
export function resetCloudAgentsKeyAccessForTests(): void {
  keyReader = null;
  keyWriter = null;
  pollNow = null;
}
