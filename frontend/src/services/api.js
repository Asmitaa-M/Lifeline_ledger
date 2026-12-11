import axios from 'axios'

// In dev/preview Vite proxies /api to FastAPI. For a deployed API set VITE_API_URL.
export const API_BASE = import.meta.env?.VITE_API_URL || ''
const api = axios.create({ baseURL: API_BASE, timeout: 15000 })

const TOKEN_KEY = 'll_token', USER_KEY = 'll_user'
export const auth = {
  token: () => localStorage.getItem(TOKEN_KEY),
  user: () => { try { return JSON.parse(localStorage.getItem(USER_KEY)) } catch { return null } },
  save: (token, user) => { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(USER_KEY, JSON.stringify(user)) },
  clear: () => { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY) },
}

api.interceptors.request.use((cfg) => {
  const t = auth.token()
  if (t) cfg.headers.Authorization = `Bearer ${t}`
  return cfg
})
// A 401 *from the server* means the session is invalid. A network error (offline) must NOT log the volunteer out.
api.interceptors.response.use((r) => r, (err) => {
  if (err.response?.status === 401 && !err.config.url.includes('/auth/login')) {
    auth.clear()
    window.dispatchEvent(new Event('ll-logout'))
  }
  return Promise.reject(err)
})

export const isNetworkError = (e) => !e.response
export function errMsg(e) {
  if (!e) return 'Unknown error'
  if (isNetworkError(e)) return 'Cannot reach the server (offline?). Your data on this device is safe.'
  const d = e.response.data?.detail
  if (typeof d === 'string') return d
  if (d?.message) return d.message
  if (Array.isArray(d)) return d.map((x) => `${(x.loc || []).slice(-1)[0]}: ${x.msg}`).join('; ')
  return `Request failed (${e.response.status})`
}
export const get = (u, params) => api.get(u, { params }).then((r) => r.data)
export const post = (u, body) => api.post(u, body ?? {}).then((r) => r.data)
export const put = (u, body) => api.put(u, body).then((r) => r.data)
export const getBlob = (u) => api.get(u, { responseType: 'blob' }).then((r) => r.data)
export default api
