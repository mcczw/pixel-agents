/**
 * The Cursor provider's hooks consent copy, shipped verbatim to the Intro's
 * consent step (see ../claude/consentCopy.ts for how the pieces are shown).
 */

import { CURSOR_HOOK_EVENTS, CURSOR_HOOKS_BACKUP_SUFFIX } from './constants.js';

export const CURSOR_CONSENT_HEADLINE = 'Live updates for Cursor CLI';

export const CURSOR_CONSENT_SUMMARY =
  'Your cursor-agent sessions show up in the office, through Cursor hooks.';

export const CURSOR_CONSENT_DISCLOSURE = [
  `So cursor-agent sessions running in your terminals appear and move in real time, Pixel Agents ` +
    `adds hooks for ${CURSOR_HOOK_EVENTS.length} Cursor events (${CURSOR_HOOK_EVENTS.join(', ')}) ` +
    `to ~/.cursor/hooks.json (your existing hooks are kept, with a one-time backup in ` +
    `hooks.json${CURSOR_HOOKS_BACKUP_SUFFIX}).`,
  'None of them can block or approve anything: the hooks only report what already happened.',
  'Tool names, file paths and commands go only to the Pixel Agents server on this machine ' +
    '(127.0.0.1), unless you start it with --host; tool output, file contents, prompts and ' +
    'replies are never sent.',
  'Cursor runs the same hooks for its desktop chats; those are not shown.',
  'Remove them any time in Settings → Instant Detection (Hooks).',
].join(' ');
