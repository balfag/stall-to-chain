import { create } from 'zustand'
import { loadGame, saveGame, wipe } from './db'
import { PRODUCT } from './engine/catalog'
import { Game } from './engine/game'
import type { DayReport } from './engine/game'
import { LedgerError } from './engine/ledger'
import { rub } from './engine/money'
import type { Op } from './engine/types'

export type Tab = 'shop' | 'journal' | 'products' | 'reports' | 'auto' | 'adapt' | 'growth'

export interface Toast {
  id: number
  kind: 'info' | 'error' | 'success' | 'auto' | 'day'
  title: string
  text?: string
  seq?: number
}

export interface Visual {
  id: number
  kind: 'buyer' | 'sad' | 'truck' | 'reject'
  text: string
  emoji: string
  lane: number
}

export interface GenState {
  running: boolean
  done: number
  total: number
  opsBefore: number
  opsAdded: number
  ms: number
  seed: number
  cancel: boolean
  revenue: number
  finished: boolean
}

interface S {
  ready: boolean
  game: Game | null
  rev: number
  speed: number
  storeId: string
  tab: Tab
  toasts: Toast[]
  visuals: Visual[]
  gen: GenState | null
  saving: boolean
  detailSeq: number | null
  journalPreset: { day?: number; ruleId?: string; type?: string } | null
}

export const useStore = create<S>(() => ({
  ready: false,
  game: null,
  rev: 0,
  speed: 0,
  storeId: 's1',
  tab: 'shop',
  toasts: [],
  visuals: [],
  gen: null,
  saving: false,
  detailSeq: null,
  journalPreset: null,
}))

const set = useStore.setState
const get = useStore.getState

export function useGame(): Game {
  useStore((s) => s.rev)
  return useStore.getState().game!
}

let toastId = 1
export function toast(t: Omit<Toast, 'id'>, ms = 5000) {
  const id = toastId++
  set((s) => ({ toasts: [...s.toasts.slice(-4), { ...t, id }] }))
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), ms)
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
export function persist(now = false) {
  const g = get().game
  if (!g) return
  if (saveTimer) clearTimeout(saveTimer)
  const run = () => {
    saveTimer = null
    set({ saving: true })
    saveGame(g)
      .then(() => set({ saving: false }))
      .catch((e) => toast({ kind: 'error', title: 'Не удалось сохранить', text: String(e) }))
  }
  if (now) run()
  else saveTimer = setTimeout(run, 1500)
}

const bump = () => set((s) => ({ rev: s.rev + 1 }))

/** Выполнить действие игрока: ошибки правил показываются тостом, состояние не меняется. */
export function act<T>(fn: (g: Game) => T, okMsg?: string | ((r: T) => string)): T | undefined {
  const g = get().game!
  try {
    const before = g.snap.lastSeq
    const r = fn(g)
    bump()
    persist(true)
    if (okMsg) toast({ kind: 'success', title: typeof okMsg === 'function' ? okMsg(r) : okMsg })
    feedVisuals(g, before)
    return r
  } catch (e) {
    if (e instanceof LedgerError) toast({ kind: 'error', title: 'Действие не выполнено', text: e.message }, 7000)
    else {
      console.error(e)
      toast({ kind: 'error', title: 'Ошибка', text: String(e) })
    }
    return undefined
  }
}

let visId = 1
let lane = 0
function pushVisual(v: Omit<Visual, 'id' | 'lane'>, ms: number) {
  const id = visId++
  lane = (lane + 1) % 4
  set((s) => (s.visuals.length > 7 ? s : { visuals: [...s.visuals, { ...v, id, lane }] }))
  setTimeout(() => set((s) => ({ visuals: s.visuals.filter((x) => x.id !== id) })), ms)
}

function emojis(op: Op) {
  return op.lines.map((l) => `${emojiOf(l.productId)}×${Math.abs(l.qty)}`).join(' ')
}
const emojiOf = (pid: string) => PRODUCT[pid]?.emoji ?? pid

function feedVisuals(g: Game, fromSeq: number) {
  const storeId = get().storeId
  const speed = get().speed
  const ops = g.ops
  let shown = 0
  for (let i = fromSeq; i < ops.length; i++) {
    const op = ops[i]
    if (op.storeId !== storeId) continue
    if (shown > 3) break
    const dur = speed >= 10 ? 1600 : 3200
    if (op.type === 'sale') {
      pushVisual({ kind: 'buyer', emoji: pick(op.seq), text: `${emojis(op)}  ${rub(op.cashDelta, { sign: true })}` }, dur)
      shown++
    } else if (op.type === 'missed') {
      pushVisual({ kind: 'sad', emoji: '😞', text: `нет ${op.missed?.map((m) => emojiOf(m.productId)).join('')}` }, dur)
      shown++
    } else if (op.type === 'purchase') {
      pushVisual({ kind: 'truck', emoji: '🚚', text: `+${op.lines.reduce((a, l) => a + l.qty, 0)} шт  ${rub(op.cashDelta)}` }, 3600)
    } else if (op.type === 'rejected') {
      pushVisual({ kind: 'reject', emoji: '⛔', text: 'заказ отклонён' }, 3600)
    }
  }
}
const PEOPLE = ['🧑', '👩', '👨', '🧓', '👵', '🧔', '👱‍♀️', '🧑‍🦱', '👩‍🦰', '🧑‍💼', '👷', '🧑‍🎓']
const pick = (n: number) => PEOPLE[n % PEOPLE.length]

function onDays(reports: DayReport[]) {
  for (const r of reports) {
    const auto = r.autoOps.filter((o) => o.type === 'purchase').length
    const rej = r.autoOps.filter((o) => o.type === 'rejected').length
    const wd = r.autoOps.filter((o) => o.type === 'withdraw')
    toast(
      {
        kind: 'day',
        title: `День ${r.day} закрыт`,
        text: `Выручка ${rub(r.revenue)}, результат ${rub(r.profit, { sign: true })}, покупателей ${r.customers} (без покупки ${r.missedCustomers})${
          auto ? `. 🤖 Автозаказов: ${auto}` : ''
        }${rej ? `, отклонено: ${rej}` : ''}${wd.length ? `. 🤖 Изъято: ${rub(wd.reduce((a, o) => a + o.ownerDelta, 0))}` : ''}`,
      },
      7000,
    )
  }
}

/* ------------------------------ игровой цикл ------------------------------ */

let loop: ReturnType<typeof setInterval> | null = null
function startLoop() {
  if (loop) return
  loop = setInterval(() => {
    const { game, speed, gen } = get()
    if (!game || speed <= 0 || gen?.running) return
    const before = game.snap.lastSeq
    const reps = game.advance(speed)
    feedVisuals(game, before)
    bump()
    if (reps.length) {
      onDays(reps)
      persist(true)
    } else persist()
  }, 100)
}

export function setSpeed(speed: number) {
  set({ speed })
}

export function finishDay() {
  const g = get().game!
  const before = g.snap.lastSeq
  const rep = g.finishDay()
  feedVisuals(g, before)
  onDays([rep])
  bump()
  persist(true)
}

export async function runGenerator(days: number, seed: number) {
  const g = get().game!
  const t0 = performance.now()
  const opsBefore = g.ops.length
  set({ speed: 0, gen: { running: true, done: 0, total: days, opsBefore, opsAdded: 0, ms: 0, seed, cancel: false, revenue: 0, finished: false } })
  let revenue = 0
  try {
    await g.generate(
      days,
      seed,
      async (done, rep) => {
        revenue += rep.revenue
        set((s) => ({ gen: s.gen && { ...s.gen, done, opsAdded: g.ops.length - opsBefore, ms: performance.now() - t0, revenue } }))
        await saveGame(g)
        await new Promise((r) => setTimeout(r, 0))
      },
      () => !!get().gen?.cancel,
    )
  } finally {
    await saveGame(g)
    set((s) => ({ gen: s.gen && { ...s.gen, running: false, finished: true, opsAdded: g.ops.length - opsBefore, ms: performance.now() - t0, revenue } }))
    bump()
  }
}

export async function init() {
  let g = await loadGame()
  if (g?.recovered) toast({ kind: 'info', title: 'Кэш состояния не совпал с журналом', text: 'Состояние пересчитано из журнала операций.' })
  if (!g) {
    g = Game.create(Date.now() % 100000)
    await saveGame(g)
  }
  set({ game: g, ready: true, storeId: g.snap.stores[0].id })
  startLoop()
}

export async function newGame(seed: number) {
  set({ speed: 0 })
  await wipe()
  localStorage.removeItem('reconciled')
  const g = Game.create(seed)
  await saveGame(g)
  set({ game: g, storeId: 's1', tab: 'shop', visuals: [], rev: get().rev + 1, gen: null })
  toast({ kind: 'info', title: 'Новая игра', text: `Seed ${seed}. Начните с закупки товара.` })
}

export function openOp(seq: number) {
  set({ detailSeq: seq })
}
export function goJournal(preset: S['journalPreset']) {
  set({ tab: 'journal', journalPreset: preset })
}

/** Для демонстрации сверки: портим кэш кассы, журнал не трогаем */
export function corruptCache() {
  const g = get().game!
  g.snap.cash += 12345
  bump()
  persist(true)
  toast({ kind: 'info', title: 'Кэш кассы испорчен на 123,45 ₽', text: 'Журнал не тронут. Нажмите «Сверить» — расхождение будет найдено.' })
}
