// 传附件（图片以外的文件）：选了就传到会话目录的 .cc-remote/uploads/，发的时候消息末尾写上路径，Claude 用 Read 读
//  1. 回形针选两个文件：卡片显示名字、大小；再选一个点 ×，服务端那份也删了
//  2. 发出去的文字末尾是「[附件] 路径」；Claude 读到了文件内容；气泡里是文件条，看不到「[附件]」原文
//  3. 点文件条全屏看到内容；同名再传一次存成「(2)」
//  4. 目录页开新会话：只放一个文件不打字，会话标题是「[附件] 文件名」
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { api, check, run, shot, testDir, text, until } from './harness'

const idle = (id: string) => until('这一轮结束', async () => (await api(`/sessions/${id}`)).state === 'idle', 120_000)
/** 等这几个文件都传完（卡片上没有「上传中」） */
const uploaded = (page: Page, names: string[]) =>
  until(`${names.join('、')} 传完`, async () => {
    const all = await Promise.all(names.map((n) => page.locator(`[aria-label="去掉 ${n}"]`).count()))
    return all.every((c) => c === 1) && !(await text()).includes('上传中') ? true : undefined
  }, 15_000)
const file = (name: string, content: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) })

await run(
  async ({ page }) => {
    const dir = testDir('attach')
    const up = join(dir, '.cc-remote/uploads')
    const s = await api('/sessions', { cwd: dir, prompt: 'Reply with just: ok' })
    await idle(s.id)
    await page.evaluate((id) => (location.hash = `#/s/${id}`), s.id)
    await page.waitForSelector('textarea')

    // ── 1. 选文件、去掉一个 ──
    const picker = page.locator('input[type=file]')
    await picker.setInputFiles([file('secret.txt', 'The secret word is PELICAN-42.\n'), file('data.csv', 'name,qty\napple,3\npear,5\nfig,7\n')])
    await uploaded(page, ['secret.txt', 'data.csv'])
    check((await text()).includes('31 B'), '卡片上有大小', await text())
    await picker.setInputFiles([file('drop.md', '# drop')])
    await uploaded(page, ['drop.md'])
    check(existsSync(join(up, 'drop.md')), '选了就传到 .cc-remote/uploads')
    check(readFileSync(join(up, '.gitignore'), 'utf8') === '*\n', '上传目录有忽略全部的 .gitignore')
    await shot('attach-picked')
    await page.getByRole('button', { name: '去掉 drop.md' }).click()
    await until('点 × 后服务端那份删掉', () => !existsSync(join(up, 'drop.md')) || undefined, 5_000)

    // ── 2. 发出去，Claude 读到 ──
    await page.getByRole('textbox').fill('What is the secret word in secret.txt, and how many data rows (excluding the header) are in data.csv? Answer like: WORD, N')
    const req = page.waitForRequest((r) => r.url().endsWith('/messages') && r.method() === 'POST')
    await page.getByRole('button', { name: '发送' }).click()
    const body = (await req).postDataJSON() as { text: string; images?: unknown[] }
    check(
      body.text.endsWith(`\n\n[附件] ${join(up, 'secret.txt')}\n[附件] ${join(up, 'data.csv')}`) && !body.images,
      '文字末尾写上两个附件的路径，没有图片',
      body.text,
    )
    await idle(s.id)
    check((await page.locator('[aria-label^="去掉 "]').count()) === 0, '发完卡片清空')
    const all = await text()
    const reply = all.split('Answer like: WORD, N')[1] ?? ''
    check(reply.includes('PELICAN-42') && /\b3\b/.test(reply), 'Claude 读到了两个文件', reply.slice(0, 300))
    check(!all.includes('[附件]'), '气泡里不显示「[附件]」原文')
    await shot('attach-sent')

    // ── 3. 点文件条全屏看；同名再传存成 (2) ──
    await page.locator('button', { hasText: /^TXTsecret\.txt$/ }).click()
    const sheet = page.getByRole('dialog', { name: 'secret.txt' })
    await sheet.waitFor()
    await until('全屏看到内容', async () => ((await sheet.innerText()).includes('PELICAN-42') ? true : undefined), 10_000)
    check(!(await text()).includes('回退到这里'), '点文件条没连带点开气泡')
    await shot('attach-sheet')
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    await picker.setInputFiles([file('secret.txt', 'again')])
    await uploaded(page, ['secret (2).txt'])
    check(readFileSync(join(up, 'secret (2).txt'), 'utf8') === 'again', '同名的存成「secret (2).txt」')
    await page.getByRole('button', { name: '去掉 secret (2).txt' }).click()

    // ── 4. 目录页：只放一个文件 ──
    await page.evaluate((d) => (location.hash = `#/dir?path=${encodeURIComponent(d)}`), dir)
    await page.waitForSelector('text=历史会话')
    await page.locator('input[type=file]').setInputFiles([file('只有附件.txt', 'Reply with just: got it')])
    await uploaded(page, ['只有附件.txt'])
    const create = page.waitForRequest((r) => r.url().endsWith('/api/sessions') && r.method() === 'POST')
    await page.getByRole('button', { name: '开始' }).click()
    const sent = (await create).postDataJSON() as { prompt: string }
    check(sent.prompt === `[附件] ${join(up, '只有附件.txt')}`, '只有附件时 prompt 就是附件行', sent.prompt)
    await page.waitForURL(/#\/s\//)
    const id = page.url().split('#/s/')[1]!
    const info = await api(`/sessions/${id}`)
    check(info.title === '[附件] 只有附件.txt', '标题是「[附件] 文件名」', info.title)
    await page.locator('button', { hasText: /只有附件\.txt$/ }).first().waitFor()
    await shot('attach-dir')
    await idle(id)
  },
  { browser: true },
)
