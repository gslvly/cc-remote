// 附件的样子：扩展名角标（按类型上色）、输入框上面待发的文件卡片、消息里的文件条（点开全屏看）
import { For, Show } from 'solid-js'
import { extOf } from '../../../shared/media'
import { basename, bytes } from '../format'
import { openFile } from './FileSheet'

const TONES: [RegExp, string][] = [
  [/^pdf$/, 'bg-red-500/15 text-red-400'],
  [/^(docx?|rtf|odt|pages)$/, 'bg-blue-500/15 text-blue-400'],
  [/^(xlsx?|xlsm|csv|tsv|ods|numbers)$/, 'bg-emerald-500/15 text-emerald-400'],
  [/^(pptx?|odp|key)$/, 'bg-orange-500/15 text-orange-400'],
  [/^(zip|tar|gz|tgz|bz2|xz|zst|7z|rar)$/, 'bg-amber-500/15 text-amber-400'],
  [/^(mp4|m4v|mov|webm|mkv|avi|mp3|m4a|wav|ogg|flac|aac)$/, 'bg-fuchsia-500/15 text-fuchsia-400'],
  [/^(png|jpe?g|gif|webp|heic|heif|avif|svg|bmp|tiff?)$/, 'bg-sky-500/15 text-sky-400'],
]

/** 角标的颜色：文档蓝、表格绿、PDF 红、压缩包黄……其余（代码、文本）灰 */
export const toneOf = (name: string) => TONES.find(([re]) => re.test(extOf(name)))?.[1] ?? 'bg-neutral-500/15 text-neutral-300'

/** 方块里写扩展名（最多 4 个字母），没有扩展名的写 FILE */
export function FileBadge(props: { name: string; class?: string }) {
  return (
    <span
      class={`grid shrink-0 place-items-center rounded-md text-[10px] font-semibold tracking-wide ${toneOf(props.name)} ${props.class ?? ''}`}
    >
      {extOf(props.name).slice(0, 4).toUpperCase() || 'FILE'}
    </span>
  )
}

/** 输入框上面待发的一个文件，高度同图片缩略图。progress 有值时还在传，底下一条进度 */
export function FileCard(props: { name: string; size: number; progress?: number }) {
  return (
    <div class="relative flex h-14 w-44 items-center gap-2 overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900 pr-3 pl-2">
      <FileBadge name={props.name} class="size-9" />
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm leading-5 text-neutral-200">{props.name}</p>
        <p class="text-xs leading-4 text-neutral-500 tabular-nums">
          {props.progress === undefined ? bytes(props.size) : `上传中 ${Math.round(props.progress * 100)}%`}
        </p>
      </div>
      <Show when={props.progress !== undefined}>
        <div class="absolute bottom-0 left-0 h-0.5 bg-sky-400 transition-[width]" style={{ width: `${(props.progress ?? 0) * 100}%` }} />
      </Show>
    </div>
  )
}

/** 消息里带的文件，一个一条；点开全屏看（不触发气泡的点击） */
export function MessageFiles(props: { paths: string[]; class?: string }) {
  return (
    <div class={`flex flex-col gap-1.5 ${props.class ?? ''}`}>
      <For each={props.paths}>
        {(p) => (
          <button
            onClick={(e) => {
              e.stopPropagation()
              openFile(p)
            }}
            class="flex min-w-0 items-center gap-2.5 rounded-xl bg-neutral-950/50 py-1.5 pr-3.5 pl-1.5 text-left active:bg-neutral-950"
          >
            <FileBadge name={basename(p)} class="size-8" />
            <span class="min-w-0 flex-1 truncate text-sm text-neutral-200">{basename(p)}</span>
          </button>
        )}
      </For>
    </div>
  )
}
