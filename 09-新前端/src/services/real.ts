// 与 03-服务端/server.mjs 打交道的薄封装：token、HTTP、WebSocket。
// 没有 token 时整个前端仍可跑（演示数据），一旦登录就走真数据。

export const TOKEN_KEY = 'aistar_token';
export const NAME_KEY = 'aistar_name';

// 安卓壳（04-安卓 的 MainActivity）会注入 window.AIStarNative，把登录态再存一份到原生
// SharedPreferences。WebView 的 localStorage 在进程被杀时偶尔没落盘（实测重启后 token 变空，
// 于是每次开 App 都要重登），所以两份一起写、读的时候互相兜底。
type NativeAuth = {
  getToken(): string;
  getName(): string;
  saveAuth(token: string, name: string): void;
  clearAuth(): void;
};

function nativeAuth(): NativeAuth | null {
  const w = window as unknown as { AIStarNative?: NativeAuth };
  return w && w.AIStarNative ? w.AIStarNative : null;
}

export function getToken(): string {
  try {
    const v = localStorage.getItem(TOKEN_KEY) || '';
    if (v) return v;
  } catch {
    // ignore
  }
  try {
    const b = nativeAuth();
    const v = b ? String(b.getToken() || '') : '';
    if (v) {
      try {
        localStorage.setItem(TOKEN_KEY, v);
      } catch {
        // ignore
      }
      return v;
    }
  } catch {
    // ignore
  }
  return '';
}

export function getName(): string {
  try {
    const v = localStorage.getItem(NAME_KEY) || '';
    if (v) return v;
  } catch {
    // ignore
  }
  try {
    const b = nativeAuth();
    const v = b ? String(b.getName() || '') : '';
    if (v) {
      try {
        localStorage.setItem(NAME_KEY, v);
      } catch {
        // ignore
      }
      return v;
    }
  } catch {
    // ignore
  }
  return '';
}

export function setAuth(token: string, name: string) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // ignore
  }
  try {
    const b = nativeAuth();
    if (b) b.saveAuth(token, name);
  } catch {
    // ignore
  }
}

export function clearAuth() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(NAME_KEY);
  } catch {
    // ignore
  }
  try {
    const b = nativeAuth();
    if (b) b.clearAuth();
  } catch {
    // ignore
  }
}

export function isReal(): boolean {
  return Boolean(getToken());
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.authorization = 'Bearer ' + token;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || '请求失败（' + res.status + '）';
    throw new ApiError(String(msg), res.status);
  }
  return data as T;
}

export async function login(name: string, password: string) {
  const r = await api<{ token: string; userId: string; name: string; mustChange?: boolean }>('/api/login', { name, pwd: password });
  setAuth(r.token, r.name || name);
  return r;
}

export async function register(name: string, password: string, nick?: string) {
  const r = await api<{ token: string; userId: string; name: string }>('/api/register', { name, pwd: password, nick: nick || '' });
  setAuth(r.token, r.name || name);
  return r;
}

export async function changePassword(oldPwd: string, pwd: string) {
  return api<{ ok: boolean }>('/api/pwd', { oldPwd, pwd });
}

export interface WsEvent {
  type: string;
  [k: string]: unknown;
}

// 模块级 socket 引用：sig 帧（通话信令）需要自己往外发。
let activeSock: WebSocket | null = null;
const wsListeners = new Set<(ev: WsEvent) => void>();

export function onWsEvent(fn: (ev: WsEvent) => void): () => void {
  wsListeners.add(fn);
  return () => {
    wsListeners.delete(fn);
  };
}

// 断线自动重连；返回停止函数。服务端只推不认（除了 sig 帧自己发）。
export function connectWs(uid: string, onEvent: (ev: WsEvent) => void): () => void {
  const token = getToken();
  if (!token) return () => {};
  let closed = false;
  let sock: WebSocket | null = null;
  let retry = 0;
  let timer = 0;

  const open = () => {
    if (closed) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    sock = new WebSocket(proto + '://' + location.host + '/ws?token=' + encodeURIComponent(token));
    sock.onopen = () => {
      retry = 0;
    };
    activeSock = sock;
    sock.onmessage = (e) => {
      try {
        const ev = JSON.parse(String(e.data)) as WsEvent;
        if (ev && typeof ev.type === 'string') {
          onEvent(ev);
          for (const fn of wsListeners) fn(ev);
        }
      } catch {
        // ignore
      }
    };
    sock.onclose = () => {
      if (activeSock === sock) activeSock = null;
      sock = null;
      if (closed) return;
      retry += 1;
      timer = window.setTimeout(open, Math.min(15000, 800 * retry));
    };
    sock.onerror = () => {
      try {
        sock?.close();
      } catch {
        // ignore
      }
    };
  };

  open();
  return () => {
    closed = true;
    window.clearTimeout(timer);
    try {
      sock?.close();
    } catch {
      // ignore
    }
  };
}

// 只用于自定义事件（例如 sig 信令）；入参必须带 type。
export function wsRawSend(payload: Record<string, unknown>): boolean {
  if (!activeSock || activeSock.readyState !== WebSocket.OPEN) return false;
  try {
    activeSock.send(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export async function uploadBlob(
  blob: Blob,
  meta: { name?: string; w?: number; h?: number; dur?: number } = {},
): Promise<{ id: string; mime: string; bytes: number }> {
  const data = await new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('读不到这个文件'));
    fr.onload = () => resolve(String(fr.result || ''));
    fr.readAsDataURL(blob);
  });
  return api('/api/upload', { mime: blob.type || '', data, name: meta.name || '', w: meta.w || 0, h: meta.h || 0, dur: meta.dur || 0 });
}

export function fileUrl(id: string): string {
  return id ? '/api/file/' + id + '?token=' + encodeURIComponent(getToken()) : '';
}
