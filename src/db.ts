// IndexedDB через Dexie. localStorage не подходит: массовая генерация даёт десятки
// тысяч операций, а у localStorage лимит ~5 МБ.
//  ops    — журнал операций (источник истины), ключ seq
//  adapt  — лог адаптации прогноза
//  kv     — 'world': кэш снимка, часы, правила, параметры адаптации, RNG, дневная статистика
import Dexie, { type Table } from 'dexie'
import { Game } from './engine/game'
import type { AdaptEntry, Op, World } from './engine/types'

class GameDB extends Dexie {
  ops!: Table<Op, number>
  adapt!: Table<AdaptEntry, number>
  kv!: Table<{ key: string; value: unknown }, string>
  constructor() {
    super('stall-to-chain')
    this.version(1).stores({ ops: 'seq, day, type, storeId', adapt: '++id, day', kv: 'key' })
  }
}

export const db = new GameDB()

export async function loadGame(): Promise<Game | null> {
  const w = await db.kv.get('world')
  if (!w) return null
  const [ops, adapt] = await Promise.all([db.ops.orderBy('seq').toArray(), db.adapt.orderBy('id').toArray()])
  return new Game(w.value as World, ops, adapt)
}

let chain: Promise<void> = Promise.resolve()

/** Сохраняет новые операции, лог адаптации и состояние мира одной транзакцией. */
export function saveGame(g: Game): Promise<void> {
  const { ops, adapt } = g.takePending()
  const world = structuredClone(g.world)
  chain = chain.then(() =>
    db.transaction('rw', db.ops, db.adapt, db.kv, async () => {
      if (ops.length) await db.ops.bulkPut(ops)
      if (adapt.length) await db.adapt.bulkAdd(adapt.map(({ id: _id, ...e }) => e as AdaptEntry))
      await db.kv.put({ key: 'world', value: world })
    }),
  )
  return chain
}

export async function wipe() {
  await chain
  await db.transaction('rw', db.ops, db.adapt, db.kv, async () => {
    await Promise.all([db.ops.clear(), db.adapt.clear(), db.kv.clear()])
  })
}

export async function storageEstimate(): Promise<string> {
  try {
    const e = await navigator.storage?.estimate?.()
    if (!e?.usage) return ''
    return `${(e.usage / 1024 / 1024).toFixed(1)} МБ`
  } catch {
    return ''
  }
}
