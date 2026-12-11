// 传附件（图片以外的文件）到会话目录，见 server/uploads.ts。用 XHR：fetch 拿不到上传进度
import type { FileEntry } from '../../shared/protocol'
import { api, ApiError } from './api'
import { go } from './router'

export interface Upload {
  /** 存下的文件（重名时服务端会改名） */
  done: Promise<FileEntry>
  abort(): void
}

/** onProgress 给 0–1 */
export function uploadFile(dir: string, file: File, onProgress: (p: number) => void): Upload {
  const xhr = new XMLHttpRequest()
  const done = new Promise<FileEntry>((resolve, reject) => {
    xhr.open('POST', `/api/fs/upload?${new URLSearchParams({ dir, name: file.name })}`)
    xhr.upload.onprogress = (e) => onProgress(e.loaded / (e.total || file.size || 1))
    xhr.onload = () => {
      let data: { error?: string } = {}
      try {
        data = JSON.parse(xhr.responseText)
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data as FileEntry)
      if (xhr.status === 401) go.login()
      // 413 可能是 nginx 回的（client_max_body_size），没有 JSON
      reject(new ApiError(xhr.status, data.error ?? (xhr.status === 413 ? '文件太大，服务端不收' : `HTTP ${xhr.status}`)))
    }
    xhr.onerror = () => reject(new Error('上传失败，网络断了？'))
    xhr.onabort = () => reject(new DOMException('取消了', 'AbortError'))
    xhr.send(file)
  })
  return { done, abort: () => xhr.abort() }
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

/** 发之前去掉的，服务端那份也删；删不掉无所谓 */
export const removeUploaded = (path: string) => api('/fs/upload/rm', { path }).catch(() => {})
