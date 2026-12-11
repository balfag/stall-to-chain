import { PRODUCT } from '../engine/catalog'
import type { Op, OpSource, OpType } from '../engine/types'

export const OP_TYPES: Record<OpType, { label: string; emoji: string; cls: string; hint: string }> = {
  sale: { label: 'Продажа', emoji: '🛒', cls: 't-sale', hint: 'Запас −, касса +' },
  missed: { label: 'Упущено', emoji: '😞', cls: 't-missed', hint: 'Товара не было, покупатель ушёл. Деньги и запас не меняются' },
  purchase: { label: 'Поставка', emoji: '🚚', cls: 't-purchase', hint: 'Запас +, касса − (товар + доставка)' },
  expense: { label: 'Расход', emoji: '🧾', cls: 't-expense', hint: 'Аренда или зарплата, касса −' },
  withdraw: { label: 'Изъятие', emoji: '💼', cls: 't-owner', hint: 'Касса −, кошелёк владельца +' },
  invest: { label: 'Вложение', emoji: '🏦', cls: 't-owner', hint: 'Кошелёк владельца −, касса +' },
  price: { label: 'Цена', emoji: '🏷️', cls: 't-info', hint: 'Смена розничной цены' },
  rejected: { label: 'Отклонён', emoji: '⛔', cls: 't-reject', hint: 'Автозаказ не прошёл: не хватило денег. Ничего не изменилось' },
  upgrade: { label: 'Расширение', emoji: '🏗️', cls: 't-growth', hint: 'Ларёк → магазин, касса −' },
  open_store: { label: 'Новая точка', emoji: '🏬', cls: 't-growth', hint: 'Открытие точки, касса −' },
  transfer: { label: 'Перемещение', emoji: '🔁', cls: 't-info', hint: 'Товар между точками, касса − (логистика)' },
  capital: { label: 'Капитал', emoji: '💰', cls: 't-owner', hint: 'Стартовые деньги в кассе' },
}

export const SOURCES: Record<OpSource | 'generated', string> = {
  player: '🙋 Игрок',
  customer: '🧍 Покупатель',
  auto: '🤖 Правило',
  system: '⚙️ Система',
  generated: '⏩ Генератор',
}

export const itemsLabel = (op: Op) =>
  op.lines
    .filter((l) => l.storeId === op.storeId || op.type !== 'transfer')
    .map((l) => `${PRODUCT[l.productId]?.emoji ?? l.productId}×${Math.abs(l.qty)}`)
    .join(' ')

const cache = new WeakMap<Op, string>()
export function searchText(op: Op, storeName: (id: string | null) => string): string {
  let s = cache.get(op)
  if (s === undefined) {
    const names = op.lines.map((l) => PRODUCT[l.productId]?.name ?? '').join(' ')
    const missed = op.missed?.map((m) => PRODUCT[m.productId]?.name ?? '').join(' ') ?? ''
    s = `№${op.seq} ${op.note} ${names} ${missed} ${OP_TYPES[op.type].label} ${storeName(op.storeId)}`.toLowerCase()
    cache.set(op, s)
  }
  return s
}
