import { useEffect, useState } from 'react'
import { storageEstimate } from '../db'
import { newGame, useGame } from '../store'
import { Modal } from './OpDetails'

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const g = useGame()
  const [seed, setSeed] = useState(g.world.seed)
  const [size, setSize] = useState('')
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    storageEstimate().then(setSize)
  }, [])
  return (
    <Modal title="⚙️ Сохранение и новая игра" onClose={onClose}>
      <p>
        Прогресс сохраняется автоматически в <b>IndexedDB</b> браузера (база <code>stall-to-chain</code>): журнал операций, лог адаптации и состояние мира. После перезагрузки
        страницы игра продолжится с того же момента.
      </p>
      <ul className="plain">
        <li>Операций в журнале: {g.ops.length.toLocaleString('ru-RU')}</li>
        <li>Записей адаптации: {g.adaptLog.length.toLocaleString('ru-RU')}</li>
        <li>Seed игры: {g.world.seed}</li>
        {size && <li>Занято в хранилище сайта: {size}</li>}
      </ul>
      <h4>Новая игра</h4>
      <p className="muted">Удалит журнал и весь прогресс. Отменить нельзя.</p>
      <div className="row gap">
        <label className="row gap">
          Seed <input className="inp" type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
        </label>
        {confirm ? (
          <button
            className="btn danger"
            onClick={async () => {
              await newGame(seed)
              onClose()
            }}
          >
            Да, удалить и начать заново
          </button>
        ) : (
          <button className="btn" onClick={() => setConfirm(true)}>
            Новая игра…
          </button>
        )}
      </div>
    </Modal>
  )
}
