'use client'
import { useEffect, useState } from 'react'
import { DOCK_AT, keyboardGap } from '@/lib/dock'

/**
 * The chat page's message box at the foot of a phone's screen. on: the Chats page shows a chat.
 * seen: the chat itself is on screen, not the list above it. slot: where the box goes, in the page column above the status bar.
 */
export function useDock(on: boolean) {
  const [phone, setPhone] = useState(false), [seen, setSeen] = useState(false)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const m = matchMedia(DOCK_AT), read = () => setPhone(m.matches)
    read()
    m.addEventListener('change', read)
    return () => m.removeEventListener('change', read)
  }, [])
  useEffect(() => {
    const main = on && phone && document.querySelector('.hub-chat-main')
    if (!main) return
    const o = new IntersectionObserver(rows => setSeen(rows.at(-1)!.isIntersecting), { rootMargin: '0px 0px -40% 0px' })
    o.observe(main)
    return () => { o.disconnect(); setSeen(false) }
  }, [on, phone])
  useEffect(() => {
    if (!seen) return
    const root = document.documentElement, v = window.visualViewport
    const fit = () => {
      root.style.setProperty('--cdk-kb', `${keyboardGap(innerHeight, v)}px`)
      root.style.setProperty('--cdk-vh', `${Math.round(v?.height ?? innerHeight)}px`)
    }
    root.dataset.cdk = ''
    fit()
    v?.addEventListener('resize', fit)
    v?.addEventListener('scroll', fit)
    return () => {
      v?.removeEventListener('resize', fit); v?.removeEventListener('scroll', fit)
      delete root.dataset.cdk
      root.style.removeProperty('--cdk-kb'); root.style.removeProperty('--cdk-vh')
    }
  }, [seen])
  useEffect(() => {
    if (!slot) return
    const root = document.documentElement, o = new ResizeObserver(() => root.style.setProperty('--cdk-h', `${slot.offsetHeight}px`))
    o.observe(slot)
    return () => { o.disconnect(); root.style.removeProperty('--cdk-h') }
  }, [slot])
  return { phone, seen, slot, setSlot }
}
