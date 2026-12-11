// Все деньги — целые копейки. Никаких float для денег.
export type Kopecks = number

export type Stage = 1 | 2 | 3

export type OpType =
  | 'capital' // стартовый капитал
  | 'purchase' // поставка от поставщика: запас +, касса −
  | 'sale' // продажа покупателю: запас −, касса +
  | 'missed' // покупатель ушёл ни с чем (товара не было)
  | 'expense' // аренда / зарплата
  | 'withdraw' // владелец забрал деньги: касса −, кошелёк владельца +
  | 'invest' // владелец вложил деньги: кошелёк владельца −, касса +
  | 'price' // смена цены (деньги не двигаются)
  | 'rejected' // заказ отклонён (не хватило денег) — ничего не меняет, только запись
  | 'upgrade' // ларёк → магазин
  | 'open_store' // открытие новой точки сети
  | 'transfer' // перемещение товара между точками

export type OpSource = 'player' | 'customer' | 'auto' | 'system'

export interface OpLine {
  storeId: string
  productId: string
  /** Изменение запаса со знаком: поставка +, продажа − */
  qty: number
  /** Цена за единицу: закупочная для поставки, розничная для продажи */
  price: Kopecks
  /** Сумма по строке (без знака) */
  amount: Kopecks
  /** Себестоимость списанного товара (для продаж/перемещений), копейки */
  cogs?: Kopecks
  /** Остаток после операции — заполняет движок */
  stockAfter?: number
}

export interface MissedItem {
  productId: string
  qty: number
}

export interface Op {
  seq: number
  day: number
  minute: number
  type: OpType
  storeId: string | null
  source: OpSource
  lines: OpLine[]
  /** Изменение кассы бизнеса, со знаком */
  cashDelta: Kopecks
  /** Изменение кошелька владельца, со знаком */
  ownerDelta: Kopecks
  cashAfter: Kopecks
  ownerAfter: Kopecks
  /** Плата за доставку (входит в cashDelta) */
  fee?: Kopecks
  expenseKind?: 'rent' | 'salary'
  missed?: MissedItem[]
  ruleId?: string
  /** Номер пачки генератора, если операция создана массовой генерацией */
  batch?: number
  note: string
  data?: OpData
}

export type OpData =
  | { kind: 'price'; productId: string; from: Kopecks; to: Kopecks }
  | { kind: 'upgrade'; toStage: Stage; storeId: string; capacity: number; traffic: number; rent: Kopecks; salary: Kopecks; fee: Kopecks }
  | { kind: 'open_store'; store: StoreInfo }
  | { kind: 'rejected'; need: Kopecks; available: Kopecks; reserve: Kopecks; lines: { productId: string; qty: number }[] }
  | { kind: 'transfer'; toStoreId: string }

export interface StoreInfo {
  id: string
  name: string
  profile: string
  type: 'kiosk' | 'shop'
  openedDay: number
  capacity: number
  traffic: number
  rent: Kopecks
  salary: Kopecks
  /** Фиксированная плата за доставку одного заказа */
  fee: Kopecks
}

export interface StockItem {
  qty: number
  /** Средняя себестоимость единицы (копейки, может быть дробной) */
  avg: number
}

/** Состояние, которое полностью выводится из журнала операций. */
export interface Snapshot {
  lastSeq: number
  cash: Kopecks
  owner: Kopecks
  stage: Stage
  stageSinceDay: number
  stores: StoreInfo[]
  stock: Record<string, Record<string, StockItem>>
  prices: Record<string, Record<string, Kopecks>>
}

export interface Clock {
  day: number
  /** Минута рабочего дня: 0 = 08:00, 840 = 22:00 */
  minute: number
}

export type RuleKind = 'reorder' | 'withdraw'

export interface Rule {
  id: string
  name: string
  enabled: boolean
  kind: RuleKind
  storeId: string // '*' — все точки
  productId: string // '*' — все товары
  /** Порог: остаток ≤ threshold (шт) или ≤ threshold дней по прогнозу */
  thresholdMode: 'units' | 'days'
  threshold: number
  /** fixed — заказать amount шт; upto — довести до amount шт; forecast — покрыть amount дней по прогнозу */
  orderMode: 'fixed' | 'upto' | 'forecast'
  amount: number
  /** Не тратить кассу ниже этого резерва */
  reserve: Kopecks
  /** Для withdraw: процент от операционной прибыли дня */
  percent: number
  createdDay: number
}

export interface ForecastParam {
  /** Базовый спрос, шт/день при эталонной цене и среднем дне недели */
  level: number
  /** Сколько дней наблюдений учтено */
  n: number
  updatedDay: number
}

export interface AdaptState {
  enabled: boolean
  /** Скорость обучения уровня спроса */
  alpha: number
  /** Скорость обучения коэффициентов дня недели */
  beta: number
  products: Record<string, Record<string, ForecastParam>>
  weekday: Record<string, number[]>
  resets: number
  lastResetDay: number | null
}

export interface AdaptEntry {
  id?: number
  day: number
  storeId: string
  productId: string // '*' для коэффициента дня недели, '' для сброса
  kind: 'level' | 'weekday' | 'reset' | 'settings'
  /** Что спрогнозировали на этот день до обновления */
  predicted: number
  /** Что наблюдали: продано + упущено */
  observed: number
  before: number
  after: number
}

export interface DailyStat {
  day: number
  storeId: string
  revenue: Kopecks
  cogs: Kopecks
  purchases: Kopecks
  fees: Kopecks
  rent: Kopecks
  salary: Kopecks
  capex: Kopecks
  customers: number
  missedCustomers: number
  unitsSold: number
  unitsMissed: number
  sold: Record<string, number>
  missed: Record<string, number>
}

/** Случайный шум спроса на текущий день (тянется из RNG утром). Сами ставки спроса
 *  пересчитываются из шума + цен + этапа, поэтому смена цены действует сразу. */
export interface DayPlan {
  day: number
  noise: Record<string, Record<string, number>>
}

export interface World {
  version: 1
  seed: number
  rng: number
  clock: Clock
  snap: Snapshot
  plan: DayPlan
  rules: Rule[]
  adapt: AdaptState
  daily: DailyStat[]
  nextBatch: number
}
