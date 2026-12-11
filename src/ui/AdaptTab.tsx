import { useMemo, useState } from 'react'
import { initialLevel } from '../engine/adaptation'
import { PRODUCT, STAGES } from '../engine/catalog'
import { WEEKDAYS } from '../engine/money'
import type { AdaptEntry } from '../engine/types'
import { persist, toast, useGame, useStore } from '../store'
import { useThrottledRev } from './hooks'

export function AdaptTab() {
  const g = useGame()
  const rev = useThrottledRev(1500)
  const storeId0 = useStore((s) => s.storeId)
  const [storeId, setStoreId] = useState(storeId0)
  const [confirm, setConfirm] = useState(false)
  const [alpha, setAlpha] = useState<number | null>(null)
  const commitAlpha = () => {
    if (alpha === null) return
    g.setAdaptSettings({ alpha })
    setAlpha(null)
    persist(true)
    useStore.setState((s) => ({ rev: s.rev + 1 }))
  }
  const store = g.snap.stores.find((s) => s.id === storeId) ?? g.snap.stores[0]
  const a = g.world.adapt

  const byProduct = useMemo(() => {
    const m: Record<string, AdaptEntry[]> = {}
    let lastReset = 0
    for (const e of g.adaptLog) if (e.kind === 'reset') lastReset = Math.max(lastReset, e.day)
    for (const e of g.adaptLog) {
      if (e.kind !== 'level' || e.storeId !== store.id) continue
      ;(m[e.productId] ??= []).push(e)
    }
    return { m, lastReset }
  }, [rev, store.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Ошибка прогноза по дням (по всем товарам точки): Σ|прогноз − факт| / Σ факт
  // Для сравнения — «справочный» прогноз без обучения: базовый спрос × трафик точки на тот день.
  const errors = useMemo(() => {
    const upgradeDay = g.ops.find((o) => o.type === 'upgrade' && o.storeId === store.id)?.day ?? Infinity
    const by = new Map<number, { e: number; o: number; naive: number }>()
    for (const e of g.adaptLog) {
      if (e.kind !== 'level' || e.storeId !== store.id) continue
      const x = by.get(e.day) ?? { e: 0, o: 0, naive: 0 }
      const traffic = e.day <= upgradeDay && store.type === 'shop' && upgradeDay !== Infinity ? STAGES[1].traffic : store.traffic
      x.e += Math.abs(e.predicted - e.observed)
      x.naive += Math.abs(PRODUCT[e.productId].base * traffic - e.observed)
      x.o += e.observed
      by.set(e.day, x)
    }
    return [...by.entries()].sort((p, q) => p[0] - q[0]).map(([day, v]) => ({ day, err: v.o ? v.e / v.o : 0, naive: v.o ? v.naive / v.o : 0 }))
  }, [rev, store.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = g.products().map((p) => {
    const prm = a.products[store.id]?.[p.id]
    const init = initialLevel(store, p.id)
    const hist = byProduct.m[p.id] ?? []
    const last7 = hist.slice(-7)
    const actual = last7.length ? last7.reduce((s, e) => s + e.observed, 0) / last7.length : null
    return { p, init, level: prm?.level ?? init, n: prm?.n ?? 0, actual, hist: hist.slice(-21), fc: g.forecast(store.id, p.id) }
  })
  const wf = a.weekday[store.id] ?? [1, 1, 1, 1, 1, 1, 1]

  const reset = () => {
    g.resetAdaptation()
    persist(true)
    setConfirm(false)
    useStore.setState((s) => ({ rev: s.rev + 1 }))
    toast({ kind: 'info', title: 'Адаптация сброшена', text: 'Прогноз вернулся к справочным значениям. Проведённые операции не изменились.' })
  }

  return (
    <div className="adapt-layout">
      <section className="card">
        <div className="card-head">
          <h3>🧠 Адаптация: прогноз спроса учится на продажах</h3>
          <div className="row gap wrap">
            <label className="switch-l">
              <input
                type="checkbox"
                checked={a.enabled}
                onChange={(e) => {
                  g.setAdaptSettings({ enabled: e.target.checked })
                  persist(true)
                  useStore.setState((s) => ({ rev: s.rev + 1 }))
                }}
              />{' '}
              обучение включено
            </label>
            <label className="row gap nowrap" title="Скорость обучения: какую долю ошибки исправлять за день">
              α = {(alpha ?? a.alpha).toFixed(2)}
              <input
                type="range"
                min={0.05}
                max={0.8}
                step={0.05}
                value={alpha ?? a.alpha}
                onChange={(e) => setAlpha(Number(e.target.value))}
                onPointerUp={commitAlpha}
                onKeyUp={commitAlpha}
                onBlur={commitAlpha}
              />
            </label>
            {confirm ? (
              <>
                <button className="btn danger sm" onClick={reset}>
                  Да, сбросить
                </button>
                <button className="btn ghost sm" onClick={() => setConfirm(false)}>
                  Отмена
                </button>
              </>
            ) : (
              <button className="btn sm" onClick={() => setConfirm(true)}>
                ↺ Сбросить адаптацию
              </button>
            )}
          </div>
        </div>
        <div className="explain">
          <div>
            <b>Сигнал.</b> Каждую ночь для каждой точки и товара берётся наблюдаемый спрос дня = <i>продано + упущено</i> (покупатель хотел, но товара не было). Поэтому пустые
            полки не занижают прогноз.
          </div>
          <div>
            <b>Начальные параметры.</b> Уровень = справочный спрос поставщика × трафик точки; коэффициенты дней недели = 1; α = 0,25, β = 0,2.
          </div>
          <div>
            <b>Правило.</b> уровень ← уровень + a·(факт, приведённый к эталонной цене и дню недели − уровень), где a = max(α, 1/(n+2)). Коэффициент дня недели ← w + β·(факт
            точки / прогноз без дня недели − w).
          </div>
          <div>
            <b>На что влияет.</b> Только на будущее: автозаказ «по прогнозу», порог «дней запаса», кнопка «По прогнозу на 2 дня», цвет полок. Журнал операций не меняется.
            Параметры сохраняются; сбросов было: {a.resets}
            {a.lastResetDay ? ` (последний — день ${a.lastResetDay})` : ''}.
          </div>
        </div>
        {g.snap.stores.length > 1 && (
          <div className="store-switch">
            {g.snap.stores.map((s) => (
              <button key={s.id} className={s.id === store.id ? 'on' : ''} onClick={() => setStoreId(s.id)}>
                {s.name}
              </button>
            ))}
          </div>
        )}
        <div className="tbl-wrap">
          <table className="tbl adapt-tbl">
            <thead>
              <tr>
                <th>Товар</th>
                <th className="r">Начальный, шт/д</th>
                <th className="r">Выучено, шт/д</th>
                <th className="r">Факт 7д, шт/д</th>
                <th className="r">Дней данных</th>
                <th>Прогноз vs факт (21 день)</th>
                <th className="r">Завтра</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const change = r.level / r.init - 1
                return (
                  <tr key={r.p.id}>
                    <td>
                      {r.p.emoji} {r.p.name}
                    </td>
                    <td className="r muted">{r.init.toFixed(1)}</td>
                    <td className="r">
                      <b>{r.level.toFixed(1)}</b>{' '}
                      {Math.abs(change) > 0.05 && (
                        <span className={change > 0 ? 'pos small' : 'neg small'}>
                          {change > 0 ? '▲' : '▼'}
                          {Math.round(Math.abs(change) * 100)}%
                        </span>
                      )}
                    </td>
                    <td className="r">{r.actual === null ? '—' : r.actual.toFixed(1)}</td>
                    <td className="r">{r.n}</td>
                    <td>
                      <Spark hist={r.hist} />
                    </td>
                    <td className="r">{r.fc.toFixed(1)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="hint">
          «Выучено» — базовый уровень при эталонной цене. «Завтра» — прогноз с учётом вашей цены и дня недели. В спарклайне: <span className="lg-obs">■</span> факт,{' '}
          <span className="lg-pred">■</span> что прогноз ожидал в тот день.
        </p>
      </section>

      <section className="card">
        <h3>📉 Ошибка прогноза по дням — «{store.name}»</h3>
        <ErrorChart data={errors} resetDay={byProduct.lastReset} />
        <p className="hint">Σ|прогноз − факт| / Σ факт по всем товарам точки. Оранжевая линия — выученный прогноз, серая пунктирная — справочный прогноз поставщика без обучения. Разница между ними — это и есть эффект накопленных данных.</p>
        <h4>Коэффициенты дня недели</h4>
        <div className="weekdays">
          {wf.map((w, i) => (
            <div key={i} className="wd">
              <div className="wd-bar">
                <i style={{ height: `${Math.min(100, w * 50)}%` }} className={w > 1.05 ? 'hi' : w < 0.95 ? 'lo' : ''} />
              </div>
              <div>{WEEKDAYS[i]}</div>
              <div className="small">{w.toFixed(2)}</div>
            </div>
          ))}
        </div>
      </section>

      <AdaptLog storeId={store.id} />
    </div>
  )
}

function Spark({ hist }: { hist: AdaptEntry[] }) {
  if (hist.length < 2) return <span className="muted small">мало данных</span>
  const W = 160
  const H = 34
  const max = Math.max(1, ...hist.map((h) => Math.max(h.observed, h.predicted)))
  const x = (i: number) => (i / (hist.length - 1)) * W
  const y = (v: number) => H - 2 - (v / max) * (H - 4)
  const path = (f: (h: AdaptEntry) => number) => hist.map((h, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(f(h)).toFixed(1)}`).join('')
  return (
    <svg width={W} height={H} className="spark" aria-hidden>
      <path d={path((h) => h.observed)} className="sp-obs" />
      <path d={path((h) => h.predicted)} className="sp-pred" />
    </svg>
  )
}

function ErrorChart({ data, resetDay }: { data: { day: number; err: number; naive: number }[]; resetDay: number }) {
  if (data.length < 2) return <p className="muted">Закройте хотя бы два дня, чтобы увидеть динамику.</p>
  const pts = data.slice(-60)
  const W = 1000
  const H = 140
  const max = Math.max(0.3, ...pts.map((p) => Math.max(p.err, p.naive)))
  const last = pts.slice(-7)
  const avg = (f: (p: (typeof pts)[number]) => number) => last.reduce((a, p) => a + f(p), 0) / last.length
  const x = (i: number) => 10 + (i / (pts.length - 1)) * (W - 20)
  const y = (v: number) => H - 18 - (v / max) * (H - 30)
  return (
    <>
      <p className="row gap wrap">
        <span className="badge t-sale">с адаптацией: ошибка {Math.round(avg((p) => p.err) * 100)}%</span>
        <span className="badge t-info">справочный прогноз без обучения: {Math.round(avg((p) => p.naive) * 100)}%</span>
        <span className="muted small">среднее за последние {last.length} дн.</span>
      </p>
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Ошибка прогноза по дням">
      <line x1={0} x2={W} y1={y(0)} y2={y(0)} className="axis" />
      <path d={pts.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.naive)}`).join('')} className="naive-line" />
      <path d={pts.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.err)}`).join('')} className="err-line" />
      {pts.map((p, i) => (
        <g key={p.day}>
          <circle cx={x(i)} cy={y(p.err)} r={3} className={p.day === resetDay ? 'err-reset' : 'err-dot'}>
            <title>
              День {p.day}: ошибка {Math.round(p.err * 100)}%
            </title>
          </circle>
          {(pts.length < 15 || i % 5 === 0) && (
            <text x={x(i)} y={H - 3} className="tick">
              {p.day}
            </text>
          )}
        </g>
      ))}
      <text x={W - 4} y={12} className="tick" style={{ textAnchor: 'end' }}>
        макс {Math.round(max * 100)}%
      </text>
    </svg>
    </>
  )
}

function AdaptLog({ storeId }: { storeId: string }) {
  const g = useGame()
  const rev = useThrottledRev(1500)
  const rows = useMemo(() => {
    const out: AdaptEntry[] = []
    for (let i = g.adaptLog.length - 1; i >= 0 && out.length < 120; i--) {
      const e = g.adaptLog[i]
      if (e.storeId === storeId || e.storeId === '*') out.push(e)
    }
    return out
  }, [rev, storeId]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="card">
      <h3>🗂 Лог адаптации — какие данные что изменили</h3>
      <div className="tbl-wrap scroll-y">
        <table className="tbl">
          <thead>
            <tr>
              <th>День</th>
              <th>Параметр</th>
              <th className="r">Ожидали</th>
              <th className="r">Факт (продано+упущено)</th>
              <th className="r">До → после</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e, i) => (
              <tr key={i} className={e.kind === 'reset' || e.kind === 'settings' ? 'hl' : ''}>
                <td>{e.day}</td>
                {e.kind === 'reset' ? (
                  <td colSpan={4}>↺ Сброс адаптации к начальным значениям</td>
                ) : e.kind === 'settings' ? (
                  <td colSpan={4}>⚙️ Изменены настройки обучения</td>
                ) : e.kind === 'weekday' ? (
                  <>
                    <td>День недели {WEEKDAYS[(e.day - 1) % 7]}</td>
                    <td className="r">×1,00</td>
                    <td className="r">×{e.observed.toFixed(2)}</td>
                    <td className="r">
                      {e.before.toFixed(2)} → <b>{e.after.toFixed(2)}</b>
                    </td>
                  </>
                ) : (
                  <>
                    <td>
                      {PRODUCT[e.productId]?.emoji} {PRODUCT[e.productId]?.name}
                    </td>
                    <td className="r">{e.predicted.toFixed(1)}</td>
                    <td className="r">{e.observed}</td>
                    <td className="r">
                      {e.before.toFixed(1)} → <b className={e.after > e.before ? 'pos' : 'neg'}>{e.after.toFixed(1)}</b>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
