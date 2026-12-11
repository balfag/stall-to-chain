import { useStore } from '../store'

export function Toasts() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => useStore.setState((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) }))}>
          <b>{t.title}</b>
          {t.text && <div>{t.text}</div>}
        </div>
      ))}
    </div>
  )
}
