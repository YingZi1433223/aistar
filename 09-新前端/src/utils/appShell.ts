/** True when the UI runs inside the Android WebView shell (com.lan.chat), not a browser tab. */
export function isAppShell(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /;\s*wv\)/i.test(ua) || /AIStarApp/i.test(ua);
}
