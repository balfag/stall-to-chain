import type { Kopecks, Stage, StoreInfo } from './types'

export interface Product {
  id: string
  name: string
  emoji: string
  category: 'Напитки' | 'Снеки' | 'Бакалея' | 'Молочное' | 'Гастрономия' | 'Фрукты' | 'Готовая еда'
  /** Оптовая цена у поставщика */
  cost: Kopecks
  /** Рекомендованная розничная цена = эталон для эластичности спроса */
  price: Kopecks
  /** Справочный спрос, шт/день при трафике 1 — «что обещает поставщик» */
  base: number
  stage: Stage
}

export const PRODUCTS: Product[] = [
  { id: 'water', name: 'Вода 0,5 л', emoji: '💧', category: 'Напитки', cost: 2500, price: 4500, base: 14, stage: 1 },
  { id: 'soda', name: 'Газировка', emoji: '🥤', category: 'Напитки', cost: 4000, price: 7500, base: 10, stage: 1 },
  { id: 'coffee', name: 'Кофе с собой', emoji: '☕', category: 'Напитки', cost: 3000, price: 9000, base: 9, stage: 1 },
  { id: 'choco', name: 'Шоколадка', emoji: '🍫', category: 'Снеки', cost: 5000, price: 9000, base: 8, stage: 1 },
  { id: 'chips', name: 'Чипсы', emoji: '🍟', category: 'Снеки', cost: 6000, price: 11000, base: 7, stage: 1 },
  { id: 'gum', name: 'Жвачка', emoji: '🍬', category: 'Снеки', cost: 1800, price: 3900, base: 9, stage: 1 },
  { id: 'bread', name: 'Хлеб', emoji: '🍞', category: 'Бакалея', cost: 3500, price: 5500, base: 20, stage: 2 },
  { id: 'milk', name: 'Молоко 1 л', emoji: '🥛', category: 'Молочное', cost: 6500, price: 9500, base: 16, stage: 2 },
  { id: 'eggs', name: 'Яйца, 10 шт', emoji: '🥚', category: 'Молочное', cost: 9000, price: 13500, base: 8, stage: 2 },
  { id: 'cheese', name: 'Сыр 200 г', emoji: '🧀', category: 'Гастрономия', cost: 25000, price: 39000, base: 4, stage: 2 },
  { id: 'sausage', name: 'Колбаса', emoji: '🌭', category: 'Гастрономия', cost: 30000, price: 46000, base: 4, stage: 2 },
  { id: 'banana', name: 'Бананы 1 кг', emoji: '🍌', category: 'Фрукты', cost: 9000, price: 14900, base: 9, stage: 2 },
  { id: 'icecream', name: 'Мороженое', emoji: '🍦', category: 'Снеки', cost: 4500, price: 8900, base: 8, stage: 3 },
  { id: 'pizza', name: 'Пицца готовая', emoji: '🍕', category: 'Готовая еда', cost: 18000, price: 32000, base: 4, stage: 3 },
]

export const PRODUCT = Object.fromEntries(PRODUCTS.map((p) => [p.id, p])) as Record<string, Product>

export const productsForStage = (stage: Stage) => PRODUCTS.filter((p) => p.stage <= stage)

/** Эластичность спроса по цене: спрос ∝ (эталон / цена)^E. Известна системе прогноза. */
export const ELASTICITY = 1.6
export function priceFactor(productId: string, price: Kopecks): number {
  const ref = PRODUCT[productId].price
  if (price <= 0) return 3
  return Math.min(3, Math.max(0.03, Math.pow(ref / price, ELASTICITY)))
}

/** Скидка поставщика для сети (объём закупок) */
export const CHAIN_DISCOUNT = 0.05
export function wholesale(productId: string, stage: Stage): Kopecks {
  const c = PRODUCT[productId].cost
  return stage >= 3 ? Math.round(c * (1 - CHAIN_DISCOUNT)) : c
}

/* ---------------- Локации (скрытая «правда» о спросе) ---------------- */

export interface Location {
  id: string
  name: string
  emoji: string
  description: string
  /** Скрытые множители спроса по товарам — их и выучивает адаптация */
  mult: Record<string, number>
  /** Скрытый профиль по дням недели Пн..Вс */
  weekday: number[]
  traffic: number
  rent: Kopecks
}

const STD_WEEK = [0.95, 0.95, 1.0, 1.0, 1.1, 1.25, 1.15]

export const LOCATIONS: Location[] = [
  {
    id: 'yard',
    name: 'Двор на Лесной',
    emoji: '🏘️',
    description: 'Первая точка. Жилой двор, рядом остановка.',
    mult: { coffee: 1.4, chips: 0.7, gum: 0.8, bread: 1.1 },
    weekday: STD_WEEK,
    traffic: 1,
    rent: 0,
  },
  {
    id: 'station',
    name: 'У вокзала',
    emoji: '🚉',
    description: 'Поток пассажиров: вода, кофе и перекус. Продукты домой берут мало.',
    mult: { water: 1.8, coffee: 1.6, soda: 1.3, chips: 1.3, bread: 0.5, eggs: 0.3, cheese: 0.5, milk: 0.6, banana: 0.8 },
    weekday: [1.05, 1.0, 1.0, 1.05, 1.25, 1.1, 1.15],
    traffic: 3.2,
    rent: 250000,
  },
  {
    id: 'office',
    name: 'Бизнес-центр',
    emoji: '🏢',
    description: 'Офисы: кофе, шоколад и обеды по будням, в выходные пусто.',
    mult: { coffee: 2.2, choco: 1.4, pizza: 1.9, banana: 1.3, bread: 0.6, eggs: 0.3, sausage: 0.6, milk: 0.7 },
    weekday: [1.2, 1.2, 1.2, 1.2, 1.15, 0.4, 0.3],
    traffic: 3.0,
    rent: 280000,
  },
  {
    id: 'suburb',
    name: 'Спальный район',
    emoji: '🏡',
    description: 'Семьи: хлеб, молоко, яйца. Пик — вечер и выходные.',
    mult: { bread: 1.5, milk: 1.5, eggs: 1.6, sausage: 1.3, coffee: 0.6, water: 0.8 },
    weekday: [0.9, 0.9, 0.95, 0.95, 1.1, 1.35, 1.3],
    traffic: 2.6,
    rent: 180000,
  },
]
export const LOCATION = Object.fromEntries(LOCATIONS.map((l) => [l.id, l])) as Record<string, Location>

/* ---------------- События города (скрытые множители, видны как новости) ---------------- */

export interface CityEvent {
  from: number // день цикла 1..28
  to: number
  title: string
  emoji: string
  mult: Record<string, number>
}
const EVENT_CYCLE = 28
export const EVENTS: CityEvent[] = [
  { from: 8, to: 14, title: 'Жара! В городе +32°', emoji: '☀️', mult: { water: 1.8, soda: 1.6, icecream: 2.2, coffee: 0.8 } },
  { from: 19, to: 23, title: 'Фестиваль в парке', emoji: '🎪', mult: { chips: 1.6, soda: 1.4, choco: 1.3, pizza: 1.5 } },
  { from: 25, to: 28, title: 'Похолодание и дожди', emoji: '🌧️', mult: { coffee: 1.4, icecream: 0.4, water: 0.7, milk: 1.1 } },
]
export function eventsForDay(day: number): CityEvent[] {
  const d = ((day - 1) % EVENT_CYCLE) + 1
  return EVENTS.filter((e) => d >= e.from && d <= e.to)
}

/* ---------------- Этапы развития ---------------- */

export interface StageDef {
  stage: Stage
  title: string
  emoji: string
  storeType: 'kiosk' | 'shop'
  capacity: number
  traffic: number
  rent: Kopecks
  salary: Kopecks
  fee: Kopecks
  maxRules: number
  perks: string[]
}

export const STAGES: Record<Stage, StageDef> = {
  1: {
    stage: 1,
    title: 'Ларёк',
    emoji: '🛖',
    storeType: 'kiosk',
    capacity: 220,
    traffic: 1.6,
    rent: 30000,
    salary: 0,
    fee: 15000,
    maxRules: 1,
    perks: ['6 товаров: напитки и снеки', 'Склад на 220 шт', 'Аренда 300 ₽/день, за прилавком — вы сами', '1 правило автоматизации (по штукам)'],
  },
  2: {
    stage: 2,
    title: 'Магазин',
    emoji: '🏪',
    storeType: 'shop',
    capacity: 900,
    traffic: 3.0,
    rent: 150000,
    salary: 200000,
    fee: 30000,
    maxRules: 3,
    perks: [
      '+6 товаров: хлеб, молоко, яйца, сыр, колбаса, бананы',
      'Склад на 900 шт, поток покупателей ×1,9',
      'Аренда 1 500 ₽ + продавец 2 000 ₽ в день',
      'До 3 правил, заказ «по прогнозу спроса»',
    ],
  },
  3: {
    stage: 3,
    title: 'Торговая сеть',
    emoji: '🏬',
    storeType: 'shop',
    capacity: 900,
    traffic: 3.0,
    rent: 150000,
    salary: 200000,
    fee: 30000,
    maxRules: 99,
    perks: [
      'Новые точки: вокзал, бизнес-центр, спальный район (до 4 точек)',
      `Скидка поставщика ${CHAIN_DISCOUNT * 100}% на все закупки`,
      '+2 товара: мороженое и готовая пицца',
      'Перемещение товара между точками, правила без ограничений',
    ],
  },
}

export const START_CAPITAL: Kopecks = 1_000_000 // 10 000 ₽

export const UPGRADE_SHOP = {
  cost: 2_000_000 as Kopecks, // 20 000 ₽
  minDay: 5,
  minCash: 3_000_000 as Kopecks, // 30 000 ₽
  minSales: 250,
}

export const UPGRADE_CHAIN = {
  minDaysAsShop: 7,
  minProfit7: 4_000_000 as Kopecks, // 40 000 ₽ операционной прибыли за 7 дней
  minCash: 10_000_000 as Kopecks, // 100 000 ₽
  storeCost: (existing: number): Kopecks => 8_000_000 + (existing - 1) * 2_000_000, // 80k, 100k, 120k
  maxStores: 4,
}

export const TRANSFER_FEE: Kopecks = 10000

export function firstStore(): StoreInfo {
  const s = STAGES[1]
  return {
    id: 's1',
    name: LOCATION.yard.name,
    profile: 'yard',
    type: 'kiosk',
    openedDay: 1,
    capacity: s.capacity,
    traffic: s.traffic,
    rent: s.rent,
    salary: s.salary,
    fee: s.fee,
  }
}

/** Распределение покупателей по часам 8..21 */
export const HOUR_WEIGHTS = [0.6, 0.9, 0.8, 0.8, 1.2, 1.2, 0.9, 0.8, 0.9, 1.2, 1.4, 1.2, 0.8, 0.5]
const HW_SUM = HOUR_WEIGHTS.reduce((a, b) => a + b, 0)
export const minuteShare = (minute: number) => HOUR_WEIGHTS[Math.min(13, Math.floor(minute / 60))] / HW_SUM / 60

export const DAY_MINUTES = 840
/** Среднее число единиц в чеке: 1,5 позиции × 1,2 шт */
export const UNITS_PER_CUSTOMER = 1.8
