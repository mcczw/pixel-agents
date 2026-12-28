/**
 * The script ~/.grok/hooks/pixel-agents.json runs for grok's events. Grok
 * also runs the Claude and Cursor hooks, whose scripts stand down when
 * GROK_HOOK_EVENT is set, so this is the one that reports a grok session.
 */

import { runHookScript } from '../../shared/forwardHook.js';

runHookScript({ providerId: 'grok' });
