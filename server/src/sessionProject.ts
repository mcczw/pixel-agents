/**
 * Which project a hooks-only session (Cursor, Grok) belongs to, from the
 * folder its hooks name: the git checkout holding that folder and, when the
 * checkout is a linked worktree, the main checkout it was made from. Read
 * from the `.git` files alone — no git process per hook — so sessions in a
 * repo's worktrees group under the repo, wherever the worktrees live.
 */

import * as fs from 'fs';
import * as path from 'path';

import { branchAt } from './worktreeGit.js';

export interface SessionProject {
  /** The main checkout: the project the session is grouped under. */
  projectRoot: string;
  /** The linked worktree the session runs in, when it isn't the main checkout. */
  worktree?: { name: string; path: string; branch: string };
}

/** Deeper than any real folder nesting; stops a walk on a looping mount. */
const MAX_UP = 64;

function checkoutRootOf(folder: string): string | null {
  let current = path.resolve(folder);
  for (let i = 0; i < MAX_UP; i++) {
    if (fs.existsSync(path.join(current, '.git'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
  return null;
}

/** The main checkout a linked worktree's `.git` file points back to, or null
 *  for a main checkout (or anything unreadable). */
function mainCheckoutOf(checkout: string): string | null {
  try {
    const dotGit = path.join(checkout, '.git');
    if (!fs.statSync(dotGit).isFile()) return null;
    const pointer = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'));
    if (!pointer) return null;
    const gitDir = path.resolve(checkout, pointer[1].trim());
    const commonFile = path.join(gitDir, 'commondir');
    if (!fs.existsSync(commonFile)) return null;
    const commonDir = path.resolve(gitDir, fs.readFileSync(commonFile, 'utf8').trim());
    // A submodule's common dir is not a `.git` folder: no main checkout to group under.
    return path.basename(commonDir) === '.git' ? path.dirname(commonDir) : null;
  } catch {
    return null;
  }
}

/** The project of a session running in `cwd`: its checkout's main checkout,
 *  or `cwd` itself outside git. */
export function sessionProjectOf(cwd: string): SessionProject {
  const checkout = checkoutRootOf(cwd);
  if (!checkout) return { projectRoot: path.resolve(cwd) };
  const main = mainCheckoutOf(checkout);
  if (!main) return { projectRoot: checkout };
  return {
    projectRoot: main,
    worktree: {
      name: path.basename(checkout),
      path: checkout,
      branch: branchAt(checkout) ?? path.basename(checkout),
    },
  };
}
