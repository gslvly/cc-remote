// 首页的「会话」：手机上开着的和终端里开着的。每行右边 × 直接关（不用进去），多了一键关掉空闲的。
// 关掉只是停子进程、出列表，目录页的历史会话里还在
import { createSignal, For, Show } from 'solid-js'
import type { SessionInfo } from '../../../shared/protocol'
import { api } from '../api'
import { ago, basename, errorText } from '../format'
import { go } from '../router'
import { StateBadge } from './StateBadge'

const busy = (s: SessionInfo) => s.state === 'starting' || s.state === 'running' || s.state === 'requires_action'
/** 终端里正占着的归终端管，关不了（服务端也拦） */
const closable = (s: SessionInfo) => s.terminal !== 'running'
const name = (s: SessionInfo) => s.title || basename(s.cwd)

export function LiveSessions(props: { sessions: readonly SessionInfo[] }) {
  /** 点了关、还没从列表里消失的：调暗，不能再点 */
  const [closing, setClosing] = createSignal<ReadonlySet<string>>(new Set())
  const [error, setError] = createSignal('')
  const idle = () => props.sessions.filter((s) => closable(s) && !busy(s) && !closing().has(s.id))
  const forget = (ids: string[]) => setClosing((c) => new Set([...c].filter((id) => !ids.includes(id))))

  const close = async (ids: string[]) => {
    setError('')
    setClosing((c) => new Set([...c, ...ids]))
    const results = await Promise.allSettled(ids.map((id) => api(`/sessions/${id}/close`, {})))
    const failed = ids.filter((_, i) => results[i]!.status === 'rejected')
    // 关掉的等概览流推来新列表自己消失；过一会儿再忘掉，同一个会话以后再开进来不会是暗的
    setTimeout(() => forget(ids), 3000)
    if (!failed.length) return
    forget(failed)
    const why = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')!.reason
    setError(`${failed.length > 1 ? `${failed.length} 个会话` : `「${name(props.sessions.find((s) => s.id === failed[0])!)}」`}没关掉：${errorText(why)}`)
  }

  const closeOne = (s: SessionInfo) => {
    if (busy(s) && !confirm(`「${name(s)}」Claude 正在运行，关闭会中断。确定关闭？`)) return
    void close([s.id])
  }
  const closeIdle = () => {
    const ids = idle().map((s) => s.id)
    if (confirm(`关闭 ${ids.length} 个空闲的会话？\n正在运行的、终端里开着的不动；关掉的在目录页的历史会话里还能找到`)) void close(ids)
  }

  return (
    <section class="mb-6">
      <div class="mb-2 flex items-center justify-between">
        <h2 class="text-xs font-medium tracking-wide text-neutral-500">
          会话 <span class="text-neutral-600 tabular-nums">{props.sessions.length}</span>
        </h2>
        <Show when={idle().length > 1}>
          <button onClick={closeIdle} class="-my-2 -mr-2 px-2 py-2 text-xs text-neutral-400 active:text-neutral-200">
            关闭空闲的 {idle().length} 个
          </button>
        </Show>
      </div>
      <Show when={error()}>
        <p class="mb-2 text-sm text-red-400">{error()}</p>
      </Show>
      <ul class="divide-y divide-neutral-800 rounded-xl border border-neutral-800">
        <For each={props.sessions}>
          {(s) => (
            <li class={`flex items-stretch transition-opacity ${closing().has(s.id) ? 'pointer-events-none opacity-40' : ''}`}>
              <button
                onClick={() => go.session(s.id)}
                class={`flex min-w-0 flex-1 flex-col gap-1 py-2.5 pl-3 text-left ${closable(s) ? '' : 'pr-3'}`}
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="truncate">{s.title}</span>
                  <StateBadge state={s.state} terminal={s.terminal} />
                </div>
                <span class="text-xs text-neutral-500">
                  {basename(s.cwd)} · {ago(s.lastPromptAt)}
                </span>
              </button>
              <Show when={closable(s)}>
                <button
                  onClick={() => closeOne(s)}
                  aria-label={`关闭 ${name(s)}`}
                  class="grid w-11 shrink-0 place-items-center text-lg leading-none text-neutral-500 active:text-neutral-200"
                >
                  ×
                </button>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </section>
  )
}
