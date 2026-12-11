import { createEffect, createSignal, Show, untrack } from 'solid-js'
import type { ImageAttachment, PermissionMode, SessionState } from '../../../shared/protocol'
import { loadDraft, saveDraft } from '../draft'
import { errorText, MODE_BORDER } from '../format'
import { CommandMenu, slashQuery } from './CommandMenu'
import { withFiles } from '../../../shared/attachments'
import { AttachButton, AttachStrip, createAttachments, imagesOf, pathsOf } from './Attachments'
import { BACK_TO_TERMINAL } from './TerminalBar'

export function Composer(props: {
  state: SessionState
  /** 只用来给输入框描边（非默认模式带颜色）；切模式在页头 */
  mode?: PermissionMode
  /** 只打开看、还没续接的历史会话：发消息就续接，进标签条 */
  history?: boolean
  /** 电脑终端里开着、空闲的会话：发出去先确认，关掉终端里的 claude 接到手机上 */
  takeover?: boolean
  /** 会话的目录：打 / 时按它取命令列表（还不知道就不弹） */
  cwd?: string
  /** 草稿按它存（会话 id），只取一次 */
  draftKey: string
  /** 换成这段文字（回退后放回的原文）；每次给新对象，同样的文字也会再填一次 */
  fill?: { text: string; files?: string[] }
  /** text 末尾已带上附件的路径 */
  onSend:(text: string, images: ImageAttachment[]) => Promise<unknown>
  /** ! 开头的：在会话目录里跑这条命令（终端里的 shell 模式） */
  onBash: (command: string) => Promise<unknown>
  onInterrupt: () => Promise<unknown>
}) {
  const draftKey = untrack(() => props.draftKey)
  const [text, setTextRaw] = createSignal(loadDraft(draftKey))
  const setText = (t: string) => {
    setTextRaw(t)
    saveDraft(draftKey, t)
  }
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  const att = createAttachments(() => props.cwd, setError)
  let input: HTMLTextAreaElement | undefined
  /** 量高度用的看不见的同款输入框 */
  let measure: HTMLTextAreaElement | undefined

  const busyState = () => props.state === 'starting' || props.state === 'running' || props.state === 'requires_action'
  /** ! 开头就是命令模式，返回要跑的命令 */
  const command = () => (text().startsWith('!') ? text().slice(1).trim() : undefined)
  const empty = () => command() === '' || (!text().trim() && !att.list().length)
  const showStop = () => busyState() && empty()

  createEffect(
    () => props.fill,
    (f) => {
      if (!f) return
      setText(f.text)
      if (f.files?.length) void att.restore(f.files)
    },
  )

  // 输入框随内容长高，最多 160px。在一个看不见的同款输入框里量：要是在输入框本身上先设 auto 再量，
  // 中间会按一行高排一次版，消息区跟着变高、scrollTop 被收小，输入框长回来后底部消息就被盖住一截
  createEffect(text, (t) => {
    if (!input || !measure) return
    measure.style.width = `${input.offsetWidth}px`
    measure.value = t
    input.style.height = `${Math.min(measure.scrollHeight, 160)}px`
  })

  const run = async (fn: () => Promise<unknown>, done?: () => void) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      done?.()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  /** 终端占着的：发之前确认要接管 */
  const confirmed = () => !props.takeover || confirm(`发出去会关掉电脑终端里的 claude，在手机上接着聊。\n${BACK_TO_TERMINAL}`)

  const submit = () => {
    if (showStop()) return run(props.onInterrupt)
    if (empty() || att.pending()) return
    const cmd = command()
    if (cmd !== undefined) {
      if (att.list().length) return setError('命令不能带附件')
      if (!confirmed()) return
      return run(
        () => props.onBash(cmd),
        () => setText(''),
      )
    }
    if (!confirmed()) return
    const t = text()
    const sent = att.list()
    return run(
      () => props.onSend(withFiles(t, pathsOf(sent)), imagesOf(sent)),
      () => {
        setText('')
        att.remove(sent)
      },
    )
  }

  // 选了命令：填进输入框，后面留个空格接着写参数（列表随之收起）
  const pick = (name: string) => {
    setText(`/${name} `)
    input?.focus()
  }
  const slash = () => slashQuery(text())

  return (
    <div
      {...att.dropZone}
      class="border-t border-neutral-800 bg-neutral-950 px-3 pt-2 pb-[max(0.5rem,var(--safe-bottom,env(safe-area-inset-bottom)))]"
    >
      <Show when={slash() !== undefined && props.cwd}>
        {(cwd) => <CommandMenu cwd={cwd()} query={slash() ?? ''} onPick={pick} />}
      </Show>
      <Show when={command() !== undefined}>
        <p class="px-1 pb-1 text-xs text-pink-400">命令模式：在会话目录里跑，输出也给 Claude 看</p>
      </Show>
      <Show when={error()}>
        <p class="px-1 pb-1 text-xs text-red-400">{error()}</p>
      </Show>
      <AttachStrip attachments={att} class="pb-2" />
      <div class="flex items-end gap-2">
        <AttachButton attachments={att} class="h-10 w-8" />
        <textarea
          ref={input}
          rows={1}
          value={text()}
          onInput={(e) => setText(e.currentTarget.value)}
          onPaste={att.paste}
          // Enter 发送，Shift/Option+Enter 换行；输入法选词时的 Enter 不算
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return
            e.preventDefault()
            if (e.altKey) {
              // Option+Enter 浏览器不一定插换行，手动插
              const el = e.currentTarget
              el.setRangeText('\n', el.selectionStart, el.selectionEnd, 'end')
              setText(el.value)
            } else if (!busy()) void submit()
          }}
          enterkeyhint="send"
          placeholder={busyState() ? '排队发给 Claude…' : props.history ? '发消息即续接…' : props.takeover ? '发消息即接管…' : '继续对话…'}
          class={`min-h-10 flex-1 resize-none rounded-2xl border bg-neutral-900 px-3.5 py-2 text-base leading-6 outline-none ${
            (att.dragging() && 'border-sky-500') ||
            (command() !== undefined && 'border-pink-700') ||
            (props.mode && MODE_BORDER[props.mode]) ||
            'border-neutral-700 focus:border-neutral-500'
          }`}
        />
        {/* 排版要和上面的输入框一致（边框、内边距、字号、行高） */}
        <textarea
          ref={measure}
          rows={1}
          aria-hidden="true"
          tabindex={-1}
          class="pointer-events-none invisible absolute h-0 resize-none overflow-hidden border px-3.5 py-2 text-base leading-6"
        />
        <button
          onClick={() => void submit()}
          disabled={busy() || (!showStop() && (empty() || att.pending()))}
          aria-label={showStop() ? '中断' : '发送'}
          class={`grid size-10 shrink-0 place-items-center rounded-full text-lg disabled:opacity-30 ${
            showStop() ? 'bg-red-500/90 text-white' : 'bg-neutral-100 text-neutral-900'
          }`}
        >
          {showStop() ? '■' : '↑'}
        </button>
      </div>
    </div>
  )
}
