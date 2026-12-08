/**
 * Share helpers used by both 顏控9選 (sukigao) and the collection cards.
 *
 * Image shares carry the file only: on macOS the share sheet's 「拷貝」 writes every
 * item it was given to the pasteboard, so a file plus a text holding the link pasted
 * as two pictures (the PNG and the link's preview). The link has its own button.
 */

/** True when the browser's share sheet accepts this image file (phones, Safari / Chrome on macOS). */
export function canShareFile(file: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/**
 * Opens the share sheet with exactly one image and nothing else.
 * Resolves 'shared', 'cancelled' (the person closed the sheet) or 'failed' (offer a download instead).
 */
export async function shareImageFile(file: File): Promise<'shared' | 'cancelled' | 'failed'> {
  try {
    await navigator.share({ files: [file] });
    return 'shared';
  } catch (err) {
    return (err as DOMException)?.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}

/** Saves a blob (or an existing object URL) as `name` through a temporary <a download>. */
export function downloadBlob(source: Blob | string, name: string): void {
  if (typeof document === 'undefined') return;
  const href = typeof source === 'string' ? source : URL.createObjectURL(source);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // The download reads the URL after this tick; free our own URL later, never the caller's.
  if (typeof source !== 'string') setTimeout(() => URL.revokeObjectURL(href), 30_000);
}

/** Copies plain text (the clipboard API, else execCommand). Writes text only, never an image. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy route
  }
  return legacyCopy(text);
}

function legacyCopy(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.createElement('textarea');
  el.value = text;
  el.setAttribute('readonly', '');
  el.style.position = 'fixed';
  el.style.opacity = '0';
  document.body.appendChild(el);
  el.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  el.remove();
  return ok;
}
