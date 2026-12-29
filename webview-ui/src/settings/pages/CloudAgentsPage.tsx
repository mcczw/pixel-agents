import { useEffect, useState } from 'react';

import { transport } from '../../transport/index.js';
import { TextFieldRow } from '../rows.js';
import { useSettings } from '../useSettings.js';

const STATUS_TEXT: Record<string, string> = {
  noKey: 'No key is stored. Cloud agents stay hidden.',
  connected: 'Connected. The office lists your cloud agents.',
  offline: 'Cloud agents offline. The office is not showing old statuses.',
  badKey: 'The key was refused. Enter a new one.',
  noAccess: 'This key cannot read cloud agents.',
};

/** Cloud agents: the API key, masked, and whether the source is connected. */
export function CloudAgentsPage() {
  const { cloudAgentsKeySet, cloudAgentsStatus } = useSettings();
  const [draft, setDraft] = useState('');
  useEffect(() => {
    if (!cloudAgentsKeySet) setDraft('');
  }, [cloudAgentsKeySet]);
  return (
    <>
      <TextFieldRow
        name="API Key"
        description="A Cursor personal API key with Run agents. The field is masked. Leave empty and Save to disconnect."
        value={draft}
        onChange={setDraft}
        onSubmit={() => {
          transport.send({ type: 'setCloudAgentsApiKey', key: draft });
          setDraft('');
        }}
        action="Save"
        actionDisabled={draft.trim() === '' && !cloudAgentsKeySet}
        placeholder={cloudAgentsKeySet ? 'Key saved' : 'Paste the key'}
        secret
        below={
          <span className="text-sm text-text-muted leading-tight">
            {STATUS_TEXT[cloudAgentsStatus] ?? STATUS_TEXT.noKey}
          </span>
        }
      />
    </>
  );
}
