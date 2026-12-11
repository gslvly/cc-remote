// 附件：消息里的写法（shared/attachments.ts）、存到会话目录、删的限制
import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_UPLOAD, splitFiles, tidyFiles, UPLOAD_DIR, withFiles } from '../shared/attachments'
import { removeUpload, safeName, saveUpload } from './uploads'
import { promptTitle } from './transcript'

const ROOT = realpathSync(mkdtempSync(join(tmpdir(), 'ccr-up-')))
const roots = [ROOT]
afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

const body = (...parts: string[]) => new Response(parts.join('')).body

describe('消息里的附件', () => {
  test('拼上再拆开还是原样', () => {
    const text = withFiles('看看这两个\n', ['/p/.cc-remote/uploads/a.pdf', '/p/.cc-remote/uploads/b c.csv'])
    expect(text).toBe('看看这两个\n\n[附件] /p/.cc-remote/uploads/a.pdf\n[附件] /p/.cc-remote/uploads/b c.csv')
    expect(splitFiles(text)).toEqual({ text: '看看这两个', files: ['/p/.cc-remote/uploads/a.pdf', '/p/.cc-remote/uploads/b c.csv'] })
  })

  test('只有附件、没有附件、相对路径的不算', () => {
    expect(splitFiles(withFiles('  ', ['/a.zip']))).toEqual({ text: '', files: ['/a.zip'] })
    expect(withFiles('hi', [])).toBe('hi')
    expect(splitFiles('hi\n[附件] a.zip')).toEqual({ text: 'hi\n[附件] a.zip', files: [] })
  })

  test('标题里只留文件名，几行并成一行的也行', () => {
    expect(tidyFiles('[附件] /p/x/.cc-remote/uploads/a.pdf [附件] /p/x/.cc-remote/uploads/b.pdf')).toBe('[附件] a.pdf [附件] b.pdf')
    expect(promptTitle(withFiles('', ['/p/.cc-remote/uploads/报告.pdf']))).toBe('[附件] 报告.pdf')
    expect(promptTitle(withFiles('总结一下', ['/p/.cc-remote/uploads/a.pdf']))).toBe('总结一下')
  })
})

describe('safeName', () => {
  test('分隔符、换行换成 _，. 和 .. 不行', () => {
    expect(safeName('a/b\\c\nd.txt')).toBe('a_b_c_d.txt')
    expect(safeName(' 报告.pdf ')).toBe('报告.pdf')
    for (const n of ['', ' ', '.', '..', 1, undefined]) expect(safeName(n)).toBeUndefined()
  })

  test('太长的截短，扩展名留着，不截出半个字', () => {
    const n = safeName(`${'中'.repeat(100)}😀.xlsx`)!
    expect(Buffer.byteLength(n)).toBeLessThanOrEqual(200)
    expect(n.endsWith('中.xlsx')).toBe(true)
  })
})

describe('saveUpload', () => {
  test('存到 .cc-remote/uploads，带忽略全部的 .gitignore；重名加 (2)', async () => {
    const a = await saveUpload(ROOT, 'a.txt', body('hello ', 'world'), roots)
    const b = await saveUpload(ROOT, 'a.txt', body('2'), roots)
    expect(a).toMatchObject({ ok: true, file: { name: 'a.txt', path: join(ROOT, UPLOAD_DIR, 'a.txt'), size: 11 } })
    expect(b).toMatchObject({ ok: true, file: { name: 'a (2).txt' } })
    expect(readFileSync(join(ROOT, UPLOAD_DIR, 'a.txt'), 'utf8')).toBe('hello world')
    expect(readFileSync(join(ROOT, UPLOAD_DIR, '.gitignore'), 'utf8')).toBe('*\n')
  })

  test('超过上限的不留', async () => {
    const big = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(new Uint8Array(MAX_UPLOAD / 4 + 1))
      },
    })
    expect(await saveUpload(ROOT, 'big.bin', big, roots)).toMatchObject({ ok: false, status: 413 })
    expect(existsSync(join(ROOT, UPLOAD_DIR, 'big.bin'))).toBe(false)
  })

  test('.cc-remote 链到 roots 外面的不存', async () => {
    const proj = join(ROOT, 'proj')
    const outside = realpathSync(mkdtempSync(join(tmpdir(), 'ccr-out-')))
    mkdirSync(proj)
    symlinkSync(outside, join(proj, '.cc-remote'))
    try {
      expect(await saveUpload(proj, 'a.txt', body('x'), roots)).toMatchObject({ ok: false, status: 403 })
    } finally {
      rmSync(outside, { recursive: true, force: true })
    }
  })
})

describe('removeUpload', () => {
  test('只删上传目录里的', async () => {
    const r = await saveUpload(ROOT, 'gone.txt', body('x'), roots)
    if (!r.ok) throw new Error(r.error)
    writeFileSync(join(ROOT, 'keep.txt'), '')
    expect(await removeUpload(join(ROOT, 'keep.txt'), roots)).toMatchObject({ ok: false, status: 403 })
    expect(await removeUpload(r.file.path, roots)).toEqual({ ok: true })
    expect(existsSync(r.file.path)).toBe(false)
    expect(existsSync(join(ROOT, 'keep.txt'))).toBe(true)
  })
})
