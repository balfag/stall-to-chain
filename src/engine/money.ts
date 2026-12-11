import type { Kopecks } from './types'

const fmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const fmt2 = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** 123456 коп → «1 234 ₽» (копейки показываем, только если они есть) */
export function rub(k: Kopecks, opts: { sign?: boolean; exact?: boolean } = {}): string {
  const neg = k < 0
  const abs = Math.abs(k)
  const body = opts.exact || abs % 100 !== 0 ? fmt2.format(abs / 100) : fmt.format(abs / 100)
  const sign = neg ? '−' : opts.sign && k > 0 ? '+' : ''
  return `${sign}${body} ₽`
}

/** Рубли (из поля ввода) → копейки, без потерь на float */
export function toKopecks(rubles: string | number): Kopecks {
  const s = String(rubles).replace(/\s/g, '').replace(',', '.')
  const n = Number(s)
  if (!Number.isFinite(n)) return 0
  return Math.round(n * 100)
}

export function clockLabel(minute: number): string {
  const total = 8 * 60 + Math.min(minute, 840)
  const h = Math.floor(total / 60)
  const m = total % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
export const weekdayOf = (day: number) => (day - 1) % 7
