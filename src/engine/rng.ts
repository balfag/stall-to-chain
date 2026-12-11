// Детерминированный генератор (mulberry32). Состояние — одно 32-битное число,
// хранится в World.rng, поэтому симуляция воспроизводится после перезапуска.

export class Rng {
  state: number
  constructor(state: number) {
    this.state = state >>> 0
  }
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next()
  }
  /** Пуассон (Кнут) — для малых λ */
  poisson(lambda: number): number {
    if (lambda <= 0) return 0
    if (lambda > 30) {
      // нормальное приближение
      const u = Math.max(1e-12, this.next())
      const v = this.next()
      const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
      return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * z))
    }
    const L = Math.exp(-lambda)
    let k = 0
    let p = 1
    do {
      k++
      p *= this.next()
    } while (p > L)
    return k - 1
  }
  pickWeighted<T extends string>(keys: T[], weights: number[]): number {
    let sum = 0
    for (const w of weights) sum += w
    if (sum <= 0) return -1
    let r = this.next() * sum
    for (let i = 0; i < keys.length; i++) {
      r -= weights[i]
      if (r <= 0) return i
    }
    return keys.length - 1
  }
}

export function hashSeed(seed: number, salt = 0): number {
  let h = (seed ^ 0x9e3779b9 ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return (h ^ (h >>> 16)) >>> 0
}
