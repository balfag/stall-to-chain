import { PRODUCT } from '../engine/catalog'
import { clockLabel, rub } from '../engine/money'
import { useGame, useStore } from '../store'
import { OP_TYPES, SOURCES } from './meta'

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className={`modal ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn ghost icon" onClick={onClose} aria-label="Закрыть">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}

/** Карточка операции: что именно она изменила в остатках и деньгах */
export function OpDetails() {
  const seq = useStore((s) => s.detailSeq)
  const g = useGame()
  if (seq === null) return null
  const op = g.ops[seq - 1]
  if (!op) return null
  const t = OP_TYPES[op.type]
  const close = () => useStore.setState({ detailSeq: null })
  const store = (id: string | null) => (id ? g.snap.stores.find((s) => s.id === id)?.name ?? id : 'Вся сеть')
  const rule = op.ruleId ? g.world.rules.find((r) => r.id === op.ruleId) : null
  return (
    <Modal title={`Операция №${op.seq}`} onClose={close} wide>
      <div className="detail-head">
        <span className={`badge ${t.cls}`}>
          {t.emoji} {t.label}
        </span>
        <span>
          День {op.day}, {clockLabel(op.minute)}
        </span>
        <span>🏪 {store(op.storeId)}</span>
        <span>{op.batch !== undefined ? SOURCES.generated + ' #' + op.batch : SOURCES[op.source]}</span>
        {rule && <span>🤖 Правило «{rule.name}»</span>}
      </div>
      {op.note && <p className="detail-note">{op.note}</p>}
      <p className="muted">{t.hint}</p>

      <div className="money-move">
        <div>
          <div className="muted">Касса бизнеса</div>
          {rub(op.cashAfter - op.cashDelta)} → <b>{rub(op.cashAfter)}</b> <span className={op.cashDelta >= 0 ? 'pos' : 'neg'}>({rub(op.cashDelta, { sign: true })})</span>
        </div>
        <div>
          <div className="muted">Кошелёк владельца</div>
          {rub(op.ownerAfter - op.ownerDelta)} → <b>{rub(op.ownerAfter)}</b> {op.ownerDelta !== 0 && <span className="owner-c">({rub(op.ownerDelta, { sign: true })})</span>}
        </div>
        {op.fee ? (
          <div>
            <div className="muted">в т.ч. доставка</div>
            {rub(op.fee)}
          </div>
        ) : null}
      </div>

      {op.lines.length > 0 && (
        <table className="tbl">
          <thead>
            <tr>
              <th>Товар</th>
              <th>Точка</th>
              <th className="r">Кол-во</th>
              <th className="r">Цена</th>
              <th className="r">Сумма</th>
              <th className="r">Себестоимость</th>
              <th className="r">Остаток до → после</th>
            </tr>
          </thead>
          <tbody>
            {op.lines.map((l, i) => (
              <tr key={i}>
                <td>
                  {PRODUCT[l.productId].emoji} {PRODUCT[l.productId].name}
                </td>
                <td>{store(l.storeId)}</td>
                <td className={`r ${l.qty > 0 ? 'pos' : 'neg'}`}>{l.qty > 0 ? '+' + l.qty : l.qty}</td>
                <td className="r">{rub(l.price)}</td>
                <td className="r">{rub(l.amount)}</td>
                <td className="r">{l.cogs !== undefined ? rub(l.cogs) : '—'}</td>
                <td className="r">
                  {(l.stockAfter ?? 0) - l.qty} → <b>{l.stockAfter}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {op.missed && op.missed.length > 0 && (
        <p className="warn">
          Упущенный спрос (не было на складе): {op.missed.map((m) => `${PRODUCT[m.productId].emoji} ${PRODUCT[m.productId].name} ×${m.qty}`).join(', ')}. Эти данные учитывает прогноз спроса.
        </p>
      )}
      {op.data?.kind === 'rejected' && (
        <p className="warn">
          Нужно было {rub(op.data.need)}, в кассе {rub(op.data.available)}
          {op.data.reserve ? `, резерв правила ${rub(op.data.reserve)}` : ''}. Хотели заказать: {op.data.lines.map((l) => `${PRODUCT[l.productId].emoji}×${l.qty}`).join(' ')}
        </p>
      )}
    </Modal>
  )
}
