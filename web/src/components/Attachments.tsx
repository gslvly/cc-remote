// 随消息发的附件（输入框、目录页共用）：图片压缩后放进消息里，Claude 直接看；别的文件选了就传到会话目录，
// 发的时候在消息末尾写上路径（shared/attachments.ts）。选文件、粘贴、拖进来都行
import { type Accessor, createSignal, For, Show } from 'solid-js'
import { MAX_UPLOAD } from '../../../shared/attachments'
import type { FileEntry, ImageAttachment } from '../../../shared/protocol'
import { api } from '../api'
import { bytes, errorText } from '../format'
import { type PickedImage, prepareImage } from '../image'
import { isAbort, removeUploaded, uploadFile } from '../upload'
import { FileCard } from './FileChip'
import { Thumb } from './Lightbox'

/** 待发的一张图片：还在压缩时 img 为空 */
type ImageSlot = { kind: 'image'; img?: PickedImage }
/** 待发的一个文件：传完才有 path；progress 是 0–1 */
type FileSlot = { kind: 'file'; name: string; size: number; progress: Accessor<number>; path?: string; abort?: () => void }
type Slot = ImageSlot | FileSlot

/** 当图片发的。浏览器解不开的（电脑上的 HEIC 之类）回头当文件传；SVG 直接当文件（要的多半是源码） */
const asImage = (f: File) => f.type.startsWith('image/') && f.type !== 'image/svg+xml'

/**
 * 按添加的顺序占好位，好了填进去（Claude 说「第一张」要对得上）。不存草稿（太大）。
 * dir：文件传到哪（会话目录），还不知道时是 undefined
 */
export function createAttachments(dir: () => string | undefined, onError: (message: string) => void) {
  const [list, setList] = createSignal<Slot[]>([])
  const [dragging, setDragging] = createSignal(false)
  /** 好之前就点了 × 的：图片不再改传文件，文件传完再删 */
  const discarded = new WeakSet<Slot>()
  const replace = (from: Slot, to: Slot) => setList((l) => l.map((s) => (s === from ? to : s)))
  const drop = (gone: Slot[]) => setList((l) => l.filter((s) => !gone.includes(s)))

  /** at：顶替这个位置（图片解不开改传文件时） */
  const addFile = (f: File, at?: Slot) => {
    const put = (slot?: FileSlot) => (at ? (slot ? replace(at, slot) : drop([at])) : slot && setList((l) => [...l, slot]))
    const d = dir()
    if (!d || f.size > MAX_UPLOAD) {
      put()
      return onError(d ? `${f.name} 超过 ${bytes(MAX_UPLOAD)}` : '还不知道会话目录，等一下再加文件')
    }
    const [progress, setProgress] = createSignal(0)
    const up = uploadFile(d, f, setProgress)
    const slot: FileSlot = { kind: 'file', name: f.name, size: f.size, progress, abort: up.abort }
    put(slot)
    up.done.then(
      (e: FileEntry) => {
        if (discarded.has(slot)) return void removeUploaded(e.path)
        replace(slot, { kind: 'file', name: e.name, size: e.size, progress, path: e.path })
      },
      (e) => {
        drop([slot])
        if (!isAbort(e)) onError(`${f.name}：${errorText(e)}`)
      },
    )
  }

  const addImage = (f: File) => {
    const slot: ImageSlot = { kind: 'image' }
    setList((l) => [...l, slot])
    prepareImage(f).then(
      (img) => replace(slot, { kind: 'image', img }),
      () => discarded.has(slot) || addFile(f, slot),
    )
  }

  const add = (files: File[]) => {
    onError('')
    for (const f of files) (asImage(f) ? addImage : addFile)(f)
  }

  return {
    list,
    /** 还有没压缩完、没传完的 */
    pending: () => list().some((s) => (s.kind === 'image' ? !s.img : !s.path)),
    add,
    /** 去掉这些（发出去的）；发送期间又加的留着 */
    remove: drop,
    /** 点了 ×：还在传的取消，传完的服务端那份也删 */
    discard: (slot: Slot) => {
      drop([slot])
      discarded.add(slot)
      if (slot.kind !== 'file') return
      if (slot.path) void removeUploaded(slot.path)
      else slot.abort?.()
    },
    /** 回退后放回的（文件还在服务端）；已经没了的跳过 */
    restore: async (paths: string[]) => {
      const found = await Promise.all(
        paths.map((p) => api<FileEntry>(`/fs/stat?path=${encodeURIComponent(p)}`).then((f) => ({ ...f, path: p }), () => undefined)),
      )
      const slots = found.filter((f) => f !== undefined).map((f): FileSlot => ({ kind: 'file', ...f, progress: () => 1 }))
      setList((l) => [...l, ...slots])
    },
    /** 粘贴截图、文件（电脑上 Ctrl+V）；剪贴板里同时有文字的（表格之类）照常贴文字 */
    paste: (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])]
      if (!files.length || e.clipboardData?.getData('text/plain')) return
      e.preventDefault()
      add(files)
    },
    /** 正在往上拖文件，输入框描个边 */
    dragging,
    /** 放在外层容器上：拖进来的文件（电脑上） */
    dropZone: {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer?.types.includes('Files')) return
        e.preventDefault()
        setDragging(true)
      },
      onDragLeave: (e: DragEvent) => {
        if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) setDragging(false)
      },
      onDrop: (e: DragEvent) => {
        setDragging(false)
        const files = [...(e.dataTransfer?.files ?? [])]
        if (!files.length) return
        e.preventDefault()
        add(files)
      },
    },
  }
}

export type Attachments = ReturnType<typeof createAttachments>

/** 发的图片（调用方先等 pending 结束） */
export const imagesOf = (slots: Slot[]): ImageAttachment[] =>
  slots.flatMap((s) => (s.kind === 'image' && s.img ? [{ mediaType: s.img.mediaType, data: s.img.data }] : []))

/** 传好的文件路径，写进消息末尾 */
export const pathsOf = (slots: Slot[]) => slots.flatMap((s) => (s.kind === 'file' && s.path ? [s.path] : []))

/** 回形针按钮，带一个看不见的文件输入框。不限类型：iOS 上弹出「照片图库 / 拍照 / 选取文件」 */
export function AttachButton(props: { attachments: Attachments; class?: string }) {
  let picker!: HTMLInputElement
  return (
    <>
      <input
        ref={picker}
        type="file"
        multiple
        class="hidden"
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])]
          // 清掉，同一个还能再选
          e.currentTarget.value = ''
          if (files.length) props.attachments.add(files)
        }}
      />
      <button
        onClick={() => picker.click()}
        aria-label="添加图片或文件"
        class={`grid shrink-0 place-items-center text-neutral-400 ${props.class ?? ''}`}
      >
        <svg viewBox="0 0 24 24" class="size-6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
        </svg>
      </button>
    </>
  )
}

/** 待发的一排：图片缩略图、文件卡片，右上角 × 去掉。没有时不占地方 */
export function AttachStrip(props: { attachments: Attachments; class?: string }) {
  const a = () => props.attachments
  return (
    <Show when={a().list().length}>
      {/* 横向滚动会把竖向也裁掉，pt-1 给露出去的 × 留地方 */}
      <div class={`flex gap-2 overflow-x-auto pt-1 ${props.class ?? ''}`}>
        <For each={a().list()}>
          {(slot) => (
            <div class="relative shrink-0">
              {slot.kind === 'image' ? (
                <Show when={slot.img} fallback={<div class="size-14 animate-pulse rounded-lg bg-neutral-800" />}>
                  {(img) => <Thumb url={img().url} class="size-14" />}
                </Show>
              ) : (
                <FileCard name={slot.name} size={slot.size} progress={slot.path ? undefined : slot.progress()} />
              )}
              <button
                onClick={() => a().discard(slot)}
                aria-label={slot.kind === 'image' ? '去掉这张图片' : `去掉 ${slot.name}`}
                class="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-neutral-600 text-xs leading-none text-white"
              >
                ×
              </button>
            </div>
          )}
        </For>
      </div>
    </Show>
  )
}
