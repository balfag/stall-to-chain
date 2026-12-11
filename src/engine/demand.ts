// Скрытая «правда» о спросе. Игрок и система прогноза её не видят — прогноз
// учится на наблюдениях (продано + упущено).
import { eventsForDay, LOCATION, PRODUCT, priceFactor } from './catalog'
import { weekdayOf } from './money'
import type { Kopecks, StoreInfo } from './types'

export function trueRate(store: StoreInfo, productId: string, day: number, price: Kopecks, noise: number): number {
  const p = PRODUCT[productId]
  const loc = LOCATION[store.profile]
  let r = p.base * store.traffic * (loc.mult[productId] ?? 1) * loc.weekday[weekdayOf(day)]
  for (const e of eventsForDay(day)) r *= e.mult[productId] ?? 1
  return r * priceFactor(productId, price) * noise
}
