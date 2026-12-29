/**
 * The Cloud agents Settings line while a reload has not finished reading the
 * saved key. It must not say the key is missing.
 */

import assert from 'node:assert/strict';

import { test } from 'vitest';

import {
  CLOUD_AGENTS_LOADING_TEXT,
  cloudAgentsStatusText,
} from '../src/settings/cloudAgentsStatusText.js';

test('before the snapshot, and while a saved key is unread, the line says it is still loading', () => {
  assert.equal(CLOUD_AGENTS_LOADING_TEXT, 'Still loading the cloud agents key.');
  assert.equal(cloudAgentsStatusText(false, false, 'noKey'), CLOUD_AGENTS_LOADING_TEXT);
  assert.equal(cloudAgentsStatusText(false, true, 'loading'), CLOUD_AGENTS_LOADING_TEXT);
  assert.equal(cloudAgentsStatusText(true, true, 'loading'), CLOUD_AGENTS_LOADING_TEXT);
  assert.equal(cloudAgentsStatusText(true, true, 'noKey'), CLOUD_AGENTS_LOADING_TEXT);
});

test('once the key has been read, the line reports the real status', () => {
  assert.equal(
    cloudAgentsStatusText(true, false, 'noKey'),
    'No key is stored. Cloud agents stay hidden.',
  );
  assert.equal(
    cloudAgentsStatusText(true, true, 'connected'),
    'Connected. The office lists your cloud agents.',
  );
});
