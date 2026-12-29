/**
 * The user's own character (CONTEXT.md): who sits behind the approvals desk. It is an
 * ordinary profile, restyled in the Characters view like any other, kept in the same list
 * and file under a reserved id — but no agent wears it.
 *
 * A palette is an index into the characters agents can wear, so the user's profile is kept
 * LAST and left out of every palette lookup (`agentProfiles`): giving it to an office that
 * never had one renumbers nothing.
 */

import {
  CHARACTER_PROFILE_VERSION,
  type CharacterProfile,
  parseCharacterProfiles,
  USER_CHARACTER_ID,
} from './characterProfiles.js';

export { USER_CHARACTER_ID };

/** Its look until the user changes it. */
export const DEFAULT_USER_CHARACTER: CharacterProfile = {
  id: USER_CHARACTER_ID,
  name: 'You',
  body: 'flat',
  eyeShape: 'plain',
  under: 'basic',
  hair: 'short',
  top: 'tshirt',
  jacket: 'blazer',
  pants: 'jeans',
  shoes: 'sneakers',
  hat: 'crown',
  colors: {
    hair: { h: 29, s: 42, b: -18, c: 6, colorize: true },
    top: { h: 18, s: 78, b: 0, c: -14, colorize: true },
    jacket: { h: 347, s: 0, b: -72, c: -78, colorize: true },
    pants: { h: 7, s: 2, b: -70, c: -69, colorize: true },
    shoes: { h: 0, s: 0, b: 0, c: 0, palette: 'White' },
    hat: { h: 0, s: 0, b: 0, c: 0, palette: 'Original' },
  },
  v: CHARACTER_PROFILE_VERSION,
};

export const isUserCharacter = (profile: { id?: string } | undefined): boolean =>
  profile?.id === USER_CHARACTER_ID;

const agentLists = new WeakMap<readonly CharacterProfile[], readonly CharacterProfile[]>();

/** The characters agents can wear, in palette order: `profiles` without the user's own.
 *  The same array for the same list, so it can be compared by identity. */
export function agentProfiles(profiles: readonly CharacterProfile[]): readonly CharacterProfile[] {
  if (!profiles.some(isUserCharacter)) return profiles;
  let list = agentLists.get(profiles);
  if (!list) {
    list = profiles.filter((p) => !isUserCharacter(p));
    agentLists.set(profiles, list);
  }
  return list;
}

/** The user's own character in `profiles`, else its default look. */
export const userCharacterOf = (profiles: readonly CharacterProfile[]): CharacterProfile =>
  profiles.find(isUserCharacter) ?? DEFAULT_USER_CHARACTER;

/** `profiles` with the user's own character last: its own there, else `fallback`. The same
 *  array when it already is. */
export function withUserCharacter(
  profiles: CharacterProfile[],
  fallback: CharacterProfile = DEFAULT_USER_CHARACTER,
): CharacterProfile[] {
  const at = profiles.findIndex(isUserCharacter);
  if (at >= 0 && at === profiles.length - 1) return profiles;
  const own = at >= 0 ? profiles[at] : structuredClone(fallback);
  return [...profiles.filter((p) => !isUserCharacter(p)), own];
}

/**
 * A saved or received roster: valid profiles (parseCharacterProfiles) with at least one an
 * agent can wear, and the user's own character last — `user` when the list has none (a list
 * from before it existed, or one that tried to delete it). Null when it isn't one.
 */
export function parseRoster(value: unknown, user?: CharacterProfile): CharacterProfile[] | null {
  const profiles = parseCharacterProfiles(value);
  if (!profiles || agentProfiles(profiles).length === 0) return null;
  return withUserCharacter(profiles, user);
}
