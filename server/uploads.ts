// 随消息发的文件（图片以外的）：存到会话目录的 .cc-remote/uploads/ 下，消息里写上路径（见 shared/attachments.ts）。
// 原文件名保留，重名的加 (2)；发之前点了 × 的从这里删
import { mkdir, open, realpath, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { MAX_UPLOAD, UPLOAD_DIR } from '../shared/attachments'
import type { FileEntry } from '../shared/protocol'
import { checkFile, inRoots } from './fs'

type Fail = { ok: false; status: 400 | 403 | 404 | 409 | 413 | 500; error: string }
const fail = (status: Fail['status'], error: string): Fail => ({ ok: false, status, error })
const code = (e: unknown) => (e as NodeJS.ErrnoException).code ?? String(e)

export const TOO_LARGE = `单个文件不能超过 ${MAX_UPLOAD / 1024 / 1024}MB`

/** 文件名按 UTF-8 最多这么多字节（常见文件系统上限 255，留点给「 (2)」） */
const MAX_NAME = 200

/** 存盘用的名字：分隔符、控制字符（会拆断消息里的附件行）换成 _，太长的截短保留扩展名；. 和 .. 不行 */
export function safeName(name: unknown): string | undefined {
  if (typeof name !== 'string') return
  const n = name.replace(/[/\\\x00-\x1f\x7f]/g, '_').trim()
  if (!n || n === '.' || n === '..') return
  const size = (s: string) => Buffer.byteLength(s)
  if (size(n) <= MAX_NAME) return n
  const ext = extname(n).length <= 16 ? extname(n) : ''
  // 按码点截，不会截出半个 emoji
  const base = Array.from(n.slice(0, n.length - ext.length))
  while (size(base.join('') + ext) > MAX_NAME) base.pop()
  return base.join('') + ext
}

/** 「a.pdf」有了就「a (2).pdf」「a (3).pdf」…；wx 打开，同时传同名的也不会互相覆盖 */
async function create(dir: string, name: string) {
  const ext = extname(name)
  const base = name.slice(0, name.length - ext.length)
  for (let i = 1; ; i++) {
    const path = join(dir, i === 1 ? name : `${base} (${i})${ext}`)
    try {
      return { path, file: await open(path, 'wx') }
    } catch (e) {
      if (code(e) !== 'EEXIST' || i >= 1000) throw e
    }
  }
}

/** 把请求体存进 cwd（真实路径、已确认在 roots 内）的上传目录；超过 MAX_UPLOAD、传到一半断了都删掉 */
export async function saveUpload(
  cwd: string,
  name: string,
  body: ReadableStream<Uint8Array> | null,
  roots: string[],
): Promise<{ ok: true; file: FileEntry } | Fail> {
  let dir: string
  try {
    await mkdir(join(cwd, UPLOAD_DIR), { recursive: true })
    // 仓库里的 .cc-remote 可能是指到别处的符号链接
    dir = await realpath(join(cwd, UPLOAD_DIR))
  } catch (e) {
    return fail(403, `建不了上传目录：${code(e)}`)
  }
  if (!inRoots(dir, roots)) return fail(403, '上传目录不在 roots 内')
  await writeFile(join(dir, '.gitignore'), '*\n', { flag: 'wx' }).catch(() => {})

  const made = await create(dir, name).catch((e: unknown) => fail(500, `存不了：${code(e)}`))
  if ('ok' in made) return made
  const { path, file } = made
  let size = 0
  try {
    for await (const chunk of body ?? []) {
      size += chunk.byteLength
      if (size > MAX_UPLOAD) throw new RangeError(TOO_LARGE)
      await file.write(chunk)
    }
    const { mtimeMs } = await file.stat()
    await file.close()
    return { ok: true, file: { name: basename(path), path, size, mtime: Math.floor(mtimeMs) } }
  } catch (e) {
    await file.close()
    await unlink(path).catch(() => {})
    return e instanceof RangeError ? fail(413, TOO_LARGE) : fail(500, `没存下来：${code(e)}`)
  }
}

/** 删一个传上来的文件，只认上传目录里的 */
export async function removeUpload(p: unknown, roots: string[]): Promise<{ ok: true } | Fail> {
  const f = await checkFile(p, roots)
  if (!f.ok) return f
  if (!dirname(f.file.path).endsWith(`/${UPLOAD_DIR}`)) return fail(403, '只能删传上来的文件')
  await unlink(f.file.path)
  return { ok: true }
}
