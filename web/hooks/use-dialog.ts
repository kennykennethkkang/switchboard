import { useEffect, useRef, useState, type RefObject } from 'react'

/**
 * Remembers what had focus (read at first render, before showModal moves it) and gives it back on close.
 * With a dialog ref it also shows the dialog modal and closes it; onOpen then places focus inside.
 * No ref: for a panel that is not a native dialog, only the focus return.
 */
export function useDialog(ref?: RefObject<HTMLDialogElement | null>, onOpen?: (d: HTMLDialogElement) => void) {
  const [was] = useState(() => typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null)
  useEffect(() => {
    const d = ref?.current
    if (d && !d.open) { d.showModal(); onOpen?.(d) }
    return () => { d?.close(); was?.focus?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [was])
}

/**
 * Escape for a modal dialog with levels inside it. Browsers do not let every dialog cancel be stopped, so it is taken on keydown,
 * on document since focus can sit on the map bar or the body. A dialog on top keeps its own.
 */
export function useDialogEscape(onEsc: (e: KeyboardEvent) => void) {
  const on = useRef(onEsc)
  on.current = onEsc
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented || document.querySelectorAll('dialog:modal').length !== 1) return
      e.preventDefault()
      on.current(e)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
}
