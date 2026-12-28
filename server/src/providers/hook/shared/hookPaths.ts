/**
 * Folder paths as the hook CLIs spell them, made native. Cursor on Windows
 * names a workspace root the way a URI path does, `/E:/Cursor Projects`
 * (sometimes as a whole `file:///e%3A/...` URI), which path.resolve would
 * read as a folder under the current drive's root (`E:\E:\Cursor Projects`).
 */

/** `p` as a native path on `platform`; anything else is returned unchanged. */
export function nativeHookPath(p: string, platform: NodeJS.Platform = process.platform): string {
  if (platform !== 'win32') return p;
  let s = p;
  if (/^file:\/\//i.test(s)) {
    s = s.replace(/^file:\/\//i, '');
    try {
      s = decodeURIComponent(s);
    } catch {
      // A stray `%` in a folder name: keep the text as it is.
    }
    // file://server/share/... is a UNC path.
    if (!s.startsWith('/')) s = `//${s}`;
  }
  if (/^\/[a-zA-Z]:([/\\]|$)/.test(s)) s = s.slice(1);
  if (/^[a-zA-Z]:$/.test(s)) s += '\\';
  return /^([a-zA-Z]:[/\\]|\/\/|\\\\)/.test(s) ? s.replace(/\//g, '\\') : s;
}
