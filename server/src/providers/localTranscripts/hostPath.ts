/**
 * Grok Build's own project folders are not the user's workspace.
 *
 * A session with no workspace path is stored under
 * `projects/unrooted-<sessionId>`. That basename is a host folder name, not a
 * Directory the user opened.
 */

/** True when `folder` is a Grok Build host project directory. */
export function isAgentHostProjectPath(folder: string): boolean {
  const normalized = folder.replace(/\\/g, '/').toLowerCase();
  return (
    normalized.includes('/.grok/agent-host-daemon/projects/') ||
    normalized.includes('/.grok/agent-host/projects/')
  );
}
