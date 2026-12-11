import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'

const mq = typeof window !== 'undefined' ? window.matchMedia('(max-width: 760px)') : null

export function useNarrow(): boolean {
  const [n, setN] = useState(mq?.matches ?? false)
  useEffect(() => {
    if (!mq) return
    const h = () => setN(mq.matches)
    mq.addEventListener('change', h)
    return () => mq.removeEventListener('change', h)
  }, [])
  return n
}

/** Номер ревизии, обновляемый не чаще, чем раз в ms — для тяжёлых таблиц во время игры. */
export function useThrottledRev(ms = 1000): number {
  const rev = useStore((s) => s.rev)
  const [val, setVal] = useState(rev)
  const last = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (rev === val) return
    const wait = ms - (Date.now() - last.current)
    if (wait <= 0) {
      last.current = Date.now()
      setVal(rev)
    } else if (!timer.current) {
      timer.current = setTimeout(() => {
        timer.current = null
        last.current = Date.now()
        setVal(useStore.getState().rev)
      }, wait)
    }
  }, [rev, val, ms])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  return val
}
