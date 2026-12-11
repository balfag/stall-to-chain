import { useState } from 'react'
import { rub } from '../engine/money'
import { runGenerator, useGame, useStore } from '../store'
import { Modal } from './OpDetails'

export function GeneratorModal({ onClose }: { onClose: () => void }) {
  const g = useGame()
  const gen = useStore((s) => s.gen)
  const [days, setDays] = useState(7)
  const [seed, setSeed] = useState(2024)
  const running = gen?.running
  const reorder = g.world.rules.filter((r) => r.enabled && r.kind === 'reorder').length
  return (
    <Modal title="⏩ Промотать дни — массовая генерация операций" onClose={() => !running && onClose()}>
      <p>
        Симуляция прогонит выбранное число игровых дней без анимации: покупатели, продажи, упущенный спрос, аренда, зарплаты, срабатывания правил и обучение прогноза. Все
        операции пишутся в журнал (отметка «⏩ Генератор»).
      </p>
      <p className="muted">
        Генератор детерминирован: из одного и того же сохранения с одним seed всегда получится один и тот же результат.
      </p>
      {!reorder && <p className="warn">⚠️ Нет включённого правила автозаказа — товар быстро закончится, и операции будут в основном «упущено». Настройте правило во вкладке «Автоматизация».</p>}
      <div className="form-grid">
        <label>
          Дней
          <input className="inp" type="number" min={1} max={90} value={days} disabled={running} onChange={(e) => setDays(Math.max(1, Math.min(90, Number(e.target.value))))} />
        </label>
        <label>
          Seed
          <input className="inp" type="number" value={seed} disabled={running} onChange={(e) => setSeed(Number(e.target.value))} />
        </label>
      </div>
      <div className="row gap">
        {[3, 7, 14, 30].map((d) => (
          <button key={d} className="btn sm ghost" disabled={running} onClick={() => setDays(d)}>
            {d} дн.
          </button>
        ))}
      </div>
      {gen && (
        <div className="gen-progress">
          <div className="progress">
            <div style={{ width: `${(gen.done / gen.total) * 100}%` }} />
          </div>
          <div>
            {gen.running ? '⏳' : '✅'} Дней: {gen.done}/{gen.total} · новых операций: <b>{gen.opsAdded.toLocaleString('ru-RU')}</b> · выручка {rub(gen.revenue)} · {(gen.ms / 1000).toFixed(1)} с
          </div>
          {gen.finished && <p className="muted">Теперь откройте «Отчёты и сверка» и нажмите «Сверить» — итоги должны сойтись с журналом.</p>}
        </div>
      )}
      <div className="modal-actions">
        {running ? (
          <button className="btn" onClick={() => useStore.setState((s) => ({ gen: s.gen && { ...s.gen, cancel: true } }))}>
            Остановить
          </button>
        ) : (
          <>
            <button className="btn ghost" onClick={onClose}>
              Закрыть
            </button>
            <button className="btn primary" onClick={() => runGenerator(days, seed)}>
              Сгенерировать {days} дн. с дня {g.day}
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
