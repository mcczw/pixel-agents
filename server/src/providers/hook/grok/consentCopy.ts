/**
 * The Grok provider's hooks consent copy, shipped verbatim to the Intro's
 * consent step (see ../claude/consentCopy.ts for how the pieces are shown).
 */

import { GROK_HOOK_EVENTS, GROK_HOOKS_FILE_NAME } from './constants.js';

export const GROK_CONSENT_HEADLINE = 'Live updates for Grok';

export const GROK_CONSENT_SUMMARY = 'Your grok sessions show up in the office, through Grok hooks.';

export const GROK_CONSENT_DISCLOSURE = [
  `So grok sessions appear and move in real time, Pixel Agents adds its own hook file, ` +
    `~/.grok/hooks/${GROK_HOOKS_FILE_NAME}, for ${GROK_HOOK_EVENTS.length} Grok events ` +
    `(${GROK_HOOK_EVENTS.join(', ')}); no file of yours is changed.`,
  'None of them can block or approve anything: the hooks only report what already happened.',
  'Tool names, file paths and commands go only to the Pixel Agents server on this machine ' +
    '(127.0.0.1), unless you start it with --host; tool output, file contents, prompts and ' +
    'replies are never sent.',
  'Remove them any time in Settings → Instant Detection (Hooks).',
].join(' ');
