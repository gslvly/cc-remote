// 首页的会话列表直接关会话，不用进去一个个点标签上的 ×
//  1. 每行右边 × 关掉这一个，列表里马上没了，服务端也出了列表
//  2. 「关闭空闲的 N 个」确认后一次关掉剩下的空闲会话；都关了「会话」这一节就没了
import { api, check, run, shot, testDir, text, until } from './harness'

const idle = (id: string) => until('这一轮结束', async () => (await api(`/sessions/${id}`)).state === 'idle', 120_000)
/** 只数测试目录里的：本机终端里开着的 claude 也在列表里 */
const listed = async (dir: string) => ((await api('/sessions')) as { cwd: string }[]).filter((s) => s.cwd === dir).length

await run(
  async ({ page }) => {
    // run 开头会清掉测试根目录，所以在这里建
    const dir = testDir('home-close')
    const ids: string[] = []
    for (const n of [1, 2, 3]) ids.push((await api('/sessions', { cwd: dir, prompt: `Reply with just: ok${n}`, model: 'haiku' })).id)
    for (const id of ids) await idle(id)
    page.on('dialog', (d) => void d.accept())
    await page.evaluate(() => (location.hash = '#/'))
    const rows = page.locator('button[aria-label^="关闭 "]')
    await until('三个会话都在列表里', async () => ((await rows.count()) === 3 ? true : undefined), 10_000)
    await until('标题右边有「关闭空闲的 3 个」', async () => ((await text()).includes('关闭空闲的 3 个') ? true : undefined), 30_000)
    await shot('home-close-list')

    // ── 1. 关一个 ──
    await page.getByRole('button', { name: '关闭 Reply with just: ok2' }).click()
    await until('列表里剩两个', async () => ((await rows.count()) === 2 ? true : undefined), 5_000)
    check((await listed(dir)) === 2, '服务端也出了列表')
    check(!(await text()).includes('ok2'), '关掉的那个不在了')

    // ── 2. 一键关空闲的 ──
    await page.getByRole('button', { name: '关闭空闲的 2 个' }).click()
    await until('列表空了', async () => ((await rows.count()) === 0 ? true : undefined), 5_000)
    check((await listed(dir)) === 0, '服务端列表也空了')
    check(!(await text()).includes('关闭空闲的'), '「会话」这一节没了')
    await shot('home-close-empty')
  },
  { browser: true },
)
