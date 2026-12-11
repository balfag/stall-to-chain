// Адаптация: прогноз спроса по каждому товару в каждой точке.
//
// Сигнал: за закрытый день по точке и товару берём наблюдаемый спрос =
//   продано + упущено (покупатель хотел, но товара не было).
// Поэтому дефицит не «прячет» спрос: прогноз не падает из-за пустых полок.
//
// Модель: прогноз(день) = level × ценовой_множитель(цена) × коэффициент_дня_недели.
//   level — базовый спрос при эталонной цене, учится экспоненциальным сглаживанием:
//     level' = level + a·(наблюдение_норм − level),  a = max(alpha, 1/(n+2))
//     (первые дни весят больше, затем скорость падает до alpha)
//   коэффициенты дня недели (7 на точку) учатся по суммарному спросу точки:
//     w' = w + beta·(факт/прогноз_без_дня_недели − w), затем нормируются к среднему 1.
// Начальные значения: level = справочный спрос поставщика × трафик точки, все w = 1.
// Адаптация меняет только будущие решения (автозаказ, подсказки), прошлые операции
// журнала не трогает. Сброс возвращает начальные значения и пишется в лог адаптации.
import { PRODUCT, priceFactor } from './catalog'
import { weekdayOf } from './money'
import type { AdaptEntry, AdaptState, ForecastParam, Kopecks, StoreInfo } from './types'

export const DEFAULT_ALPHA = 0.25
export const DEFAULT_BETA = 0.2

export function initialAdapt(): AdaptState {
  return { enabled: true, alpha: DEFAULT_ALPHA, beta: DEFAULT_BETA, products: {}, weekday: {}, resets: 0, lastResetDay: null }
}

export const initialLevel = (store: StoreInfo, productId: string) => PRODUCT[productId].base * store.traffic

export function param(a: AdaptState, store: StoreInfo, productId: string): ForecastParam {
  const s = (a.products[store.id] ??= {})
  return (s[productId] ??= { level: initialLevel(store, productId), n: 0, updatedDay: 0 })
}

export function weekdayFactors(a: AdaptState, storeId: string): number[] {
  return (a.weekday[storeId] ??= [1, 1, 1, 1, 1, 1, 1])
}

/** Прогноз спроса (шт) на день при данной цене */
export function forecast(a: AdaptState, store: StoreInfo, productId: string, day: number, price: Kopecks): number {
  return param(a, store, productId).level * priceFactor(productId, price) * weekdayFactors(a, store.id)[weekdayOf(day)]
}

/** Обновление по итогам дня. Возвращает записи лога (что изменилось и почему). */
export function learnDay(
  a: AdaptState,
  day: number,
  store: StoreInfo,
  productIds: string[],
  observed: Record<string, number>,
  priceOf: (pid: string) => Kopecks,
): AdaptEntry[] {
  if (!a.enabled) return []
  const out: AdaptEntry[] = []
  const wf = weekdayFactors(a, store.id)
  const wd = weekdayOf(day)
  let obsTotal = 0
  let baseTotal = 0
  for (const pid of productIds) {
    const p = param(a, store, pid)
    const pf = priceFactor(pid, priceOf(pid))
    const obs = observed[pid] ?? 0
    const predicted = p.level * pf * wf[wd]
    obsTotal += obs
    baseTotal += p.level * pf
    const norm = obs / Math.max(1e-6, pf * wf[wd])
    const rate = Math.max(a.alpha, 1 / (p.n + 2))
    const before = p.level
    p.level = Math.max(0.05, p.level + rate * (norm - p.level))
    p.n += 1
    p.updatedDay = day
    out.push({ day, storeId: store.id, productId: pid, kind: 'level', predicted, observed: obs, before, after: p.level })
  }
  if (baseTotal > 0) {
    const ratio = obsTotal / baseTotal
    const before = wf[wd]
    wf[wd] = Math.max(0.1, wf[wd] + a.beta * (ratio - wf[wd]))
    const mean = wf.reduce((x, y) => x + y, 0) / 7
    for (let i = 0; i < 7; i++) wf[i] /= mean
    out.push({ day, storeId: store.id, productId: '*', kind: 'weekday', predicted: before, observed: ratio, before, after: wf[wd] })
  }
  return out
}

/** При расширении ларька трафик растёт — прогноз масштабируется заранее известным множителем. */
export function scaleStore(a: AdaptState, storeId: string, k: number) {
  const s = a.products[storeId]
  if (!s) return
  for (const p of Object.values(s)) p.level *= k
}

export function resetAdapt(a: AdaptState, day: number): AdaptEntry {
  a.products = {}
  a.weekday = {}
  a.resets += 1
  a.lastResetDay = day
  return { day, storeId: '*', productId: '', kind: 'reset', predicted: 0, observed: 0, before: 0, after: 0 }
}
