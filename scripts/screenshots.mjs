// Снимает скриншоты основного сценария в docs/screenshots.
// Нужен запущенный dev-сервер (npm run dev) и установленный Chrome или Edge.
//   node scripts/screenshots.mjs [http://localhost:5173]
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const url = process.argv[2] ?? 'http://localhost:5173'
const out = 'docs/screenshots'
mkdirSync(out, { recursive: true })

let browser
for (const channel of ['chrome', 'msedge']) {
  try {
    browser = await chromium.launch({ channel })
    break
  } catch {
    /* следующий */
  }
}
if (!browser) throw new Error('Не найден Chrome или Edge')

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ru-RU' })
const page = await ctx.newPage()
const shot = async (name, opts = {}) => {
  // для снимков всей страницы: шапка не липкая, всплывашки скрыты
  const tag = opts.fullPage ? await page.addStyleTag({ content: '.topbar{position:static!important}.toasts{display:none!important}' }) : null
  await page.screenshot({ path: `${out}/${name}.png`, ...opts })
  if (tag) await tag.evaluate((el) => el.remove())
}
const click = (text) => page.getByRole('button', { name: text }).first().click()
const tab = (name) => page.locator('.tabs button', { hasText: name }).click()
const wait = (ms) => page.waitForTimeout(ms)

async function generate(days) {
  await click('Промотать дни')
  await page.locator('.modal input').first().fill(String(days))
  await page.locator('.modal .btn.primary').click()
  await page.locator('.gen-progress', { hasText: '✅' }).waitFor({ timeout: 120000 })
}

await page.goto(url)
await page.locator('.kpis').waitFor()
// Новая игра с фиксированным seed — скриншоты воспроизводимы
await page.locator('.topbar .btn.icon').click()
await page.locator('.modal input[type=number]').fill('2024')
await click('Новая игра…')
await click('Да, удалить')
await wait(600)
await shot('01-start')

// Поставка и продажи
await click('По прогнозу на 2 дня')
await shot('02-order', { clip: { x: 0, y: 560, width: 1440, height: 340 } })
await click('Принять поставку')
await page.locator('.seg button').nth(2).click()
await wait(5200)
await shot('03-shop-live')
await page.locator('.seg button').first().click()

// Правило автозаказа
await tab('Автоматизация')
await click('Новое правило')
await page.locator('.rule-editor input[type=number]').nth(0).fill('12')
await page.locator('.rule-editor input[type=number]').nth(1).fill('40')
await shot('04-rule-editor')
await click('Сохранить')

// Массовая генерация
await generate(14)
await shot('05-generator')
await page.keyboard.press('Escape')
await page.locator('.modal-bg').click({ position: { x: 5, y: 5 } })

// Деньги владельцу
await tab('Магазин')
await page.locator('.owner-card input').fill('5000')
await page.locator('.owner-card').getByRole('button', { name: 'Забрать' }).click()

// Сверка
await tab('Отчёты')
await click('всё время')
await click('Сверить')
await wait(300)
await shot('06-reports-reconcile', { fullPage: true })

// Рост: магазин → сеть
await tab('Развитие')
await shot('07-growth-kiosk', { fullPage: true })
await click('Перестроить за')
await tab('Автоматизация')
await page.locator('.rules .btn.xs:not(.ghost)').first().click()
const sel = page.locator('.rule-editor select')
await sel.nth(3).selectOption('days')
await sel.nth(4).selectOption('forecast')
await page.locator('.rule-editor input[type=number]').nth(0).fill('1.5')
await page.locator('.rule-editor input[type=number]').nth(1).fill('3')
await click('Сохранить')
await generate(14)
await page.locator('.modal-bg').click({ position: { x: 5, y: 5 } })
await tab('Развитие')
await page.getByRole('button', { name: /Открыть за/ }).first().click()
await wait(300)
await generate(21)
await page.locator('.modal-bg').click({ position: { x: 5, y: 5 } })
await tab('Развитие')
await shot('08-growth-chain', { fullPage: true })

await tab('Автоматизация')
await shot('09-automation-log', { fullPage: true })
await tab('Адаптация')
await shot('10-adaptation', { fullPage: true })
await tab('Журнал')
await wait(300)
await shot('11-journal')
await page.locator('.filters input').first().fill('кофе')
await page.locator('.chips .chip', { hasText: 'Поставка' }).click()
await wait(300)
await shot('12-journal-filtered')
await page.locator('.vt-row').first().click()
await shot('13-op-details')
await page.locator('.modal-bg').click({ position: { x: 5, y: 5 } })
await tab('Товары')
await shot('14-products')
await tab('Магазин')
await page.locator('.seg button').nth(2).click()
await wait(4000)
await shot('15-shop-chain')
await page.locator('.seg button').first().click()

// Узкий экран
await page.setViewportSize({ width: 390, height: 844 })
await wait(400)
await shot('16-mobile-shop')
await tab('Журнал')
await wait(300)
await shot('17-mobile-journal')

await browser.close()
console.log('Скриншоты сохранены в', out)
