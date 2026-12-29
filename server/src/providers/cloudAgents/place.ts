/**
 * A click on a cloud agent opens its cursor.com page. Only that address is
 * accepted; nothing is typed, answered or approved.
 */

import type { SessionPlace } from '../../../../core/src/provider.js';
import { cloudAgentPageUrl, isCloudAgentId } from './ids.js';

const urls = new Map<string, string>();

export function rememberCloudAgentUrl(id: string, url?: string): void {
  const page = cloudAgentPageUrl(id, url);
  if (page) urls.set(id, page);
}

export function forgetCloudAgentUrl(id: string): void {
  urls.delete(id);
}

export function cloudAgentPlace(sessionId: string): SessionPlace | null {
  if (!isCloudAgentId(sessionId)) return null;
  const url = urls.get(sessionId) ?? cloudAgentPageUrl(sessionId);
  return url ? { kind: 'link', url } : null;
}

export function clearCloudAgentPlacesForTests(): void {
  urls.clear();
}
