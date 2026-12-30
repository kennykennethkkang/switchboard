/** Copies text; false when it could not. A page over plain http, as on a phone with no https, has no clipboard, so a selected box is copied there. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { /* below */ }
  const box = document.createElement('textarea'), was = document.activeElement as HTMLElement | null
  box.value = text
  box.readOnly = true
  box.style.cssText = 'position:fixed;top:0;opacity:0;font-size:16px'
  // Inside an open dialog, or its focus trap takes the selection.
  ;(was?.closest('dialog') ?? document.body).append(box)
  box.select()
  box.setSelectionRange(0, text.length)
  try { return document.execCommand('copy') } catch { return false } finally { box.remove(); was?.focus({ preventScroll: true }) }
}
