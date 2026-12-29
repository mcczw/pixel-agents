import { useEffect, useState } from 'react';

import { transport } from '../../transport/index.js';
import { cloudAgentsStatusText } from '../cloudAgentsStatusText.js';
import { TextFieldRow } from '../rows.js';
import { useSettings } from '../useSettings.js';

/** Cloud agents: the API key, masked, and whether the source is connected. */
export function CloudAgentsPage() {
  const { cloudAgentsKeySet, cloudAgentsStatus, cloudAgentsSettingsReady } = useSettings();
  const [draft, setDraft] = useState('');
  useEffect(() => {
    if (cloudAgentsSettingsReady && !cloudAgentsKeySet) setDraft('');
  }, [cloudAgentsSettingsReady, cloudAgentsKeySet]);
  const keyKnown = cloudAgentsSettingsReady;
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
        actionDisabled={!keyKnown || (draft.trim() === '' && !cloudAgentsKeySet)}
        placeholder={!keyKnown ? 'Loading' : cloudAgentsKeySet ? 'Key saved' : 'Paste the key'}
        secret
        below={
          <span className="text-sm text-text-muted leading-tight">
            {cloudAgentsStatusText(cloudAgentsSettingsReady, cloudAgentsKeySet, cloudAgentsStatus)}
          </span>
        }
      />
    </>
  );
}
