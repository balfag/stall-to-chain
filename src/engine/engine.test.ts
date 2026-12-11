import { describe, expect, it } from 'vitest'
import { newRule } from './automation'
import { Game } from './game'
import { LedgerError } from './ledger'
import { canUpgradeToShop } from './progression'
import { periodReport, reconcile } from './reports'

const fresh = () => Game.create(42)

describe('журнал и деньги', () => {
  it('старт: ларёк и 10 000 ₽ в кассе', () => {
    const g = fresh()
    expect(g.snap.cash).toBe(1_000_000)
    expect(g.snap.owner).toBe(0)
    expect(g.snap.stores).toHaveLength(1)
    expect(g.ops.map((o) => o.type)).toEqual(['open_store', 'capital'])
  })

  it('поставка увеличивает запас и уменьшает деньги', () => {
    const g = fresh()
    const op = g.purchase('s1', [{ productId: 'water', qty: 20 }])
    expect(g.qty('s1', 'water')).toBe(20)
    // 20 × 25 ₽ + доставка 150 ₽ = 650 ₽
    expect(op.cashDelta).toBe(-65_000)
    expect(g.snap.cash).toBe(1_000_000 - 65_000)
    expect(op.lines[0].stockAfter).toBe(20)
    expect(op.cashAfter).toBe(g.snap.cash)
  })

  it('продажа уменьшает запас и увеличивает деньги; продать больше, чем есть, нельзя', () => {
    const g = fresh()
    g.purchase('s1', [{ productId: 'choco', qty: 2 }])
    const cash = g.snap.cash
    const sale = g.commit({ type: 'sale', storeId: 's1', source: 'customer', lines: [{ storeId: 's1', productId: 'choco', qty: -2, price: 9000, amount: 18000, cogs: 10000 }], cashDelta: 18000, ownerDelta: 0, note: '' })
    expect(g.qty('s1', 'choco')).toBe(0)
    expect(g.snap.cash).toBe(cash + 18000)
    expect(sale.lines[0].stockAfter).toBe(0)
    expect(() =>
      g.commit({ type: 'sale', storeId: 's1', source: 'customer', lines: [{ storeId: 's1', productId: 'choco', qty: -1, price: 9000, amount: 9000 }], cashDelta: 9000, ownerDelta: 0, note: '' }),
    ).toThrow(LedgerError)
    expect(g.snap.cash).toBe(cash + 18000) // снимок не изменился после отказа
  })

  it('ручной заказ без денег не проводится и ничего не меняет', () => {
    const g = fresh()
    const before = g.ops.length
    expect(() => g.purchase('s1', [{ productId: 'chips', qty: 200 }])).toThrow(/Не хватает/)
    expect(g.ops.length).toBe(before)
    expect(g.snap.cash).toBe(1_000_000)
  })

  it('автозаказ без денег отклоняется целиком и пишется в журнал', () => {
    const g = fresh()
    g.withdraw(990_000)
    g.addRule(newRule(1, { threshold: 5, orderMode: 'fixed', amount: 30 }))
    g.finishDay()
    const rej = g.ops.filter((o) => o.type === 'rejected')
    expect(rej.length).toBe(1)
    expect(rej[0].cashDelta).toBe(0)
    expect(rej[0].ruleId).toBeTruthy()
  })

  it('изъятие владельцем хранится отдельно от кассы', () => {
    const g = fresh()
    g.withdraw(300_000)
    expect(g.snap.cash).toBe(700_000)
    expect(g.snap.owner).toBe(300_000)
    g.invest(100_000)
    expect(g.snap.cash).toBe(800_000)
    expect(g.snap.owner).toBe(200_000)
    expect(() => g.withdraw(10_000_000)).toThrow()
  })
})

describe('симуляция, генерация, сверка', () => {
  const play = async (seed: number, days: number) => {
    const g = Game.create(7)
    g.addRule(newRule(1, { threshold: 8, orderMode: 'upto', amount: 30 }))
    g.purchase('s1', ['water', 'soda', 'coffee', 'choco', 'chips', 'gum'].map((p) => ({ productId: p, qty: 25 })))
    await g.generate(days, seed)
    return g
  }

  it('генерация воспроизводима при одном seed', async () => {
    const a = await play(123, 10)
    const b = await play(123, 10)
    const c = await play(124, 10)
    expect(a.ops.length).toBe(b.ops.length)
    expect(a.snap.cash).toBe(b.snap.cash)
    expect(a.ops.length === c.ops.length && a.snap.cash === c.snap.cash).toBe(false)
  })

  it('после массовой генерации итоги сходятся с журналом', async () => {
    const g = await play(1, 20)
    expect(g.ops.length).toBeGreaterThan(1000)
    const r = reconcile(g)
    expect(r.problems).toEqual([])
    expect(r.ok).toBe(true)
    const rep = periodReport(g.ops, 1, g.day, 'all')
    expect(rep.cashCheck).toBe(true)
    expect(rep.cashEnd).toBe(g.snap.cash)
  })

  it('сверка ловит испорченный кэш', async () => {
    const g = await play(1, 3)
    g.snap.cash += 100
    expect(reconcile(g).ok).toBe(false)
  })

  it('отчёт: Σ кассы по типам = изменение кассы', async () => {
    const g = await play(5, 8)
    const rep = periodReport(g.ops, 3, 6, 'all')
    const sum = Object.values(rep.byType).reduce((a, t) => a + (t?.cash ?? 0), 0)
    expect(rep.cashStart + sum).toBe(rep.cashEnd)
  })
})

describe('адаптация', () => {
  it('прогноз учится на данных, сброс возвращает начальные значения и не трогает журнал', async () => {
    const g = Game.create(3)
    g.addRule(newRule(1, { threshold: 15, orderMode: 'upto', amount: 40 }))
    g.purchase('s1', ['water', 'soda', 'coffee', 'choco', 'chips', 'gum'].map((p) => ({ productId: p, qty: 30 })))
    const initial = g.forecast('s1', 'coffee', 10)
    await g.generate(14, 9)
    const learned = g.forecast('s1', 'coffee', 17)
    // во дворе кофе берут в 1,4 раза чаще справочного → прогноз должен вырасти
    expect(learned).toBeGreaterThan(initial * 1.1)
    const opsBefore = g.ops.length
    const cash = g.snap.cash
    g.resetAdaptation()
    expect(g.forecast('s1', 'coffee', 10)).toBeCloseTo(initial)
    expect(g.ops.length).toBe(opsBefore)
    expect(g.snap.cash).toBe(cash)
  })
})

describe('развитие', () => {
  it('ларёк нельзя расширить сразу', () => {
    const g = fresh()
    expect(canUpgradeToShop(g).ok).toBe(false)
    expect(() => g.upgradeToShop()).toThrow()
  })
})
