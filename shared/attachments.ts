// 随消息发的文件（图片以外的）：先传到会话目录的 .cc-remote/uploads/（server/uploads.ts），
// 消息末尾一行一个「[附件] 绝对路径」，Claude 用 Read 读。服务端发消息不用管这些；
// 手机上把这几行从文字里拆出来显示成文件卡片，标题里只留文件名。终端里 claude -c 看到的也是能读懂的文字

/** 相对会话目录。里面放一个忽略全部的 .gitignore，不弄脏 git status */
export const UPLOAD_DIR = '.cc-remote/uploads'

/** 单个文件的上限（Bun 默认收 128MB 的请求体） */
export const MAX_UPLOAD = 100 * 1024 * 1024

const MARK = '[附件] '

/** 文字后面空一行接上附件；只有附件时就只有这几行 */
export function withFiles(text: string, paths: string[]): string {
  if (!paths.length) return text
  const tail = paths.map((p) => MARK + p).join('\n')
  return text.trim() ? `${text.trimEnd()}\n\n${tail}` : tail
}

/** 拆出末尾的附件行（绝对路径的才算） */
export function splitFiles(text: string): { text: string; files: string[] } {
  const lines = text.split('\n')
  let i = lines.length
  while (i > 0 && lines[i - 1]!.startsWith(`${MARK}/`)) i--
  if (i === lines.length) return { text, files: [] }
  return { text: lines.slice(0, i).join('\n').trimEnd(), files: lines.slice(i).map((l) => l.slice(MARK.length)) }
}

/** 标题里附件只留文件名（SDK 的 firstPrompt 可能把几行并成一行，所以不按行拆） */
export const tidyFiles = (text: string) => text.replace(/\[附件\] [^\n]*?\/\.cc-remote\/uploads\//g, MARK)
