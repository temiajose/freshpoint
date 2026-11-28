import { useEffect, useRef, useState } from 'react'

let openSheetCount = 0
const listeners = new Set<() => void>()

function notifyListeners() {
  listeners.forEach((listener) => listener())
}

export function useOtherSheetsOpen() {
  const [open, setOpen] = useState(() => openSheetCount > 0)

  useEffect(() => {
    const listener = () => setOpen(openSheetCount > 0)
    listeners.add(listener)
    listener()
    return () => { listeners.delete(listener) }
  }, [])

  return open
}

export function useSheetDismiss(open: boolean, onClose: () => void, options: { track?: boolean } = {}) {
  const closeRef = useRef(onClose)

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open || options.track === false) return
    openSheetCount += 1
    notifyListeners()
    return () => {
      openSheetCount = Math.max(0, openSheetCount - 1)
      notifyListeners()
    }
  }, [open, options.track])

  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])
}
