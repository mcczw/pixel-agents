/**
 * A clicked agent whose session the host could not bring up (`sessionNotOpened`): said
 * once at the office's foot, in the Message dialogs' box, under that agent's face and name.
 */

import type { OfficeState } from '../office/engine/officeState.js';
import { dismissMessageDialog, messageDialogs, showMessageDialog } from './messageDialogStore.js';
import { speakerOf } from './presentMessage.js';

export function showSessionNotOpened(os: OfficeState, id: number, reason: string): void {
  const who = speakerOf(os, id);
  if (!who) return;
  // Clicked again: the notice starts over rather than stacking.
  for (const d of messageDialogs()) {
    if (d.to.length === 0 && d.from.id === id) dismissMessageDialog(d.key);
  }
  const directory = os.characters.get(id)?.directoryName;
  const chat = directory ? `This session (${directory})` : 'This session';
  showMessageDialog({ from: who, to: [], text: `${chat} can't be opened from here. ${reason}` });
}
