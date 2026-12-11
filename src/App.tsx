import { useEffect, useState } from 'react'
import { eventsForDay, STAGES } from './engine/catalog'
import { operatingProfit } from './engine/game'
import { clockLabel, rub, WEEKDAYS, weekdayOf } from './engine/money'
import { finishDay, init, setSpeed, type Tab, useGame, useStore } from './store'
import { AdaptTab } from './ui/AdaptTab'
import { AutoTab } from './ui/AutoTab'
import { GeneratorModal } from './ui/GeneratorModal'
import { GrowthTab } from './ui/GrowthTab'
import { JournalTab } from './ui/JournalTab'
import { OpDetails } from './ui/OpDetails'
import { ProductsTab } from './ui/ProductsTab'
import { ReportsTab } from './ui/ReportsTab'
import { SettingsModal } from './ui/SettingsModal'
import { ShopTab } from './ui/ShopTab'
import { Toasts } from './ui/Toasts'

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'shop', label: 'Магазин', icon: '🏪' },
  { id: 'products', label: 'Товары', icon: '📦' },
  { id: 'journal', label: 'Журнал', icon: '📒' },
  { id: 'reports', label: 'Отчёты и сверка', icon: '📊' },
  { id: 'auto', label: 'Автоматизация', icon: '🤖' },
  { id: 'adapt', label: 'Адаптация', icon: '🧠' },
  { id: 'growth', label: 'Развитие', icon: '🚀' },
]

const SPEEDS = [
  { v: 0, label: '⏸', title: 'Пауза' },
  { v: 1, label: '▶', title: '1× (день ≈ 84 с)' },
  { v: 4, label: '▶▶', title: '4×' },
  { v: 15, label: '▶▶▶', title: '15×' },
]

export default function App() {
  const ready = useStore((s) => s.ready)
  useEffect(() => {
    init()
  }, [])
  if (!ready) return <div className="loading">🏪 Загружаем журнал операций…</div>
  return <Main />
}

function Main() {
  const g = useGame()
  const tab = useStore((s) => s.tab)
  const speed = useStore((s) => s.speed)
  const saving = useStore((s) => s.saving)
  const [genOpen, setGenOpen] = useState(false)
  const [settings, setSettings] = useState(false)
  const { day, minute } = g.world.clock
  const stage = STAGES[g.snap.stage]

  // показатели текущего дня (из журнала, с начала дня)
  const today = g.computeDaily(day)
  const rev = today.reduce((a, d) => a + d.revenue, 0)
  const res = today.reduce((a, d) => a + operatingProfit(d), 0)
  const cust = today.reduce((a, d) => a + d.customers, 0)
  const missed = today.reduce((a, d) => a + d.missedCustomers, 0)
  const events = eventsForDay(day)
  const night = minute < 60 || minute > 720

  return (
    <div className={`app ${night ? 'evening' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">{stage.emoji}</span>
          <div>
            <div className="brand-title">От ларька до сети</div>
            <div className="brand-sub">
              Этап: <b>{stage.title}</b> · точек: {g.snap.stores.length}
            </div>
          </div>
        </div>
        <div className="clock">
          <div className="clock-day">
            День {day}, {WEEKDAYS[weekdayOf(day)]}
          </div>
          <div className="clock-time">{clockLabel(minute)}</div>
          <div className="daybar">
            <div style={{ width: `${(minute / 840) * 100}%` }} />
          </div>
        </div>
        <div className="controls">
          <div className="seg" role="group" aria-label="Скорость">
            {SPEEDS.map((s) => (
              <button key={s.v} className={speed === s.v ? 'on' : ''} title={s.title} onClick={() => setSpeed(s.v)}>
                {s.label}
              </button>
            ))}
          </div>
          <button className="btn" onClick={finishDay} title="Досимулировать день до 22:00 и закрыть его">
            ⏭ Закрыть день
          </button>
          <button className="btn accent" onClick={() => setGenOpen(true)} title="Сгенерировать операции за несколько дней">
            ⏩ Промотать дни
          </button>
          <button className="btn ghost icon" onClick={() => setSettings(true)} title="Сохранение и новая игра">
            ⚙️
          </button>
        </div>
      </header>

      <section className="kpis">
        <Kpi label="Касса бизнеса" value={rub(g.snap.cash)} cls={g.snap.cash < 0 ? 'neg big' : 'big'} hint="Деньги магазина/сети. Из них платятся закупки, аренда, зарплата" />
        <Kpi label="Владелец забрал себе" value={rub(g.snap.owner)} cls="owner" hint="Отдельный кошелёк владельца — не деньги магазина" />
        <Kpi label="Выручка сегодня" value={rub(rev)} hint="Сумма продаж за текущий день" />
        <Kpi label="Результат сегодня" value={rub(res, { sign: true })} cls={res < 0 ? 'neg' : 'pos'} hint="Выручка − себестоимость − доставка − аренда − зарплата" />
        <Kpi label="Покупатели" value={`${cust}`} sub={missed ? `${missed} ушли ни с чем` : 'все с покупкой'} subCls={missed ? 'neg' : ''} hint="Сегодня, по всем точкам" />
        <Kpi label="Операций в журнале" value={g.ops.length.toLocaleString('ru-RU')} sub={saving ? 'сохраняю…' : 'сохранено в IndexedDB'} hint="Журнал — источник истины" />
      </section>

      {events.length > 0 && (
        <div className="news">
          {events.map((e) => (
            <span key={e.title}>
              {e.emoji} Новости города: <b>{e.title}</b>
            </span>
          ))}
        </div>
      )}

      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => useStore.setState({ tab: t.id })}>
            <span>{t.icon}</span> {t.label}
          </button>
        ))}
      </nav>

      <main className="content">
        {tab === 'shop' && <ShopTab />}
        {tab === 'products' && <ProductsTab />}
        {tab === 'journal' && <JournalTab />}
        {tab === 'reports' && <ReportsTab />}
        {tab === 'auto' && <AutoTab />}
        {tab === 'adapt' && <AdaptTab />}
        {tab === 'growth' && <GrowthTab />}
      </main>

      {genOpen && <GeneratorModal onClose={() => setGenOpen(false)} />}
      {settings && <SettingsModal onClose={() => setSettings(false)} />}
      <OpDetails />
      <Toasts />
    </div>
  )
}

function Kpi({ label, value, sub, cls = '', subCls = '', hint }: { label: string; value: string; sub?: string; cls?: string; subCls?: string; hint?: string }) {
  return (
    <div className={`kpi ${cls}`} title={hint}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className={`kpi-sub ${subCls}`}>{sub}</div>}
    </div>
  )
}
