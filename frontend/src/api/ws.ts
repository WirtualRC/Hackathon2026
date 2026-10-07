import { useLiveStore } from '../store/live';
import type { WsMessage } from './wsTypes';

/** Minimal socket surface shared by WebSocket and the dev mock. */
export interface LiveSocket {
  onopen: (() => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  /** `code` is the WebSocket close code when known (4401 = token rejected). */
  onclose: ((code?: number) => void) | null;
  close(): void;
}

/** Server close code for a missing or invalid token (backend app/api/ws.py). */
export const WS_UNAUTHORIZED = 4401;

const BACKOFF_MS = [1000, 2000, 5000, 10000];

let tokenProvider: () => string | null = () => null;

/** Hook for auth (A-10): the WS URL gets `?token=` from this provider. */
export function setWsTokenProvider(provider: () => string | null): void {
  tokenProvider = provider;
}

function liveUrl(): string {
  const base = `${location.origin.replace(/^http/, 'ws')}/ws/live`;
  const token = tokenProvider();
  return token ? `${base}?token=${encodeURIComponent(token)}` : base;
}

async function openSocket(): Promise<LiveSocket> {
  // Inline MODE check: lets the bundler drop the mock from production builds.
  if (import.meta.env.MODE === 'mock') {
    const { MockSocket } = await import('../mock/mockLive');
    return new MockSocket();
  }
  const ws = new WebSocket(liveUrl());
  const adapter: LiveSocket = {
    onopen: null,
    onmessage: null,
    onclose: null,
    close: () => ws.close(),
  };
  ws.onopen = () => adapter.onopen?.();
  ws.onmessage = (e: MessageEvent) => adapter.onmessage?.({ data: String(e.data) });
  ws.onclose = (e: CloseEvent) => adapter.onclose?.(e.code);
  return adapter;
}

/**
 * Connects to /ws/live with reconnect backoff 1 → 2 → 5 → 10 s. Returns a disconnect fn.
 * A 4401 close (token rejected) calls `onUnauthorized` instead of reconnecting.
 */
export function connectLive(onUnauthorized?: () => void): () => void {
  const store = useLiveStore.getState;
  let socket: LiveSocket | null = null;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const scheduleReconnect = () => {
    if (stopped) return;
    const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
    attempt++;
    timer = setTimeout(() => void connect(), delay);
  };

  const connect = async () => {
    if (stopped) return;
    store().setConnection('connecting');
    let s: LiveSocket;
    try {
      s = await openSocket();
    } catch {
      store().setConnection('closed');
      scheduleReconnect();
      return;
    }
    if (stopped) {
      s.close();
      return;
    }
    socket = s;
    s.onopen = () => {
      attempt = 0;
      store().setConnection('open');
    };
    s.onmessage = (ev) => {
      let msg: WsMessage;
      try {
        msg = JSON.parse(ev.data) as WsMessage;
      } catch {
        return;
      }
      store().handleMessage(msg);
    };
    s.onclose = (code) => {
      socket = null;
      store().setConnection('closed');
      if (code === WS_UNAUTHORIZED) {
        stopped = true;
        onUnauthorized?.();
        return;
      }
      scheduleReconnect();
    };
  };

  void connect();

  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
    if (socket) {
      socket.onclose = null;
      socket.close();
      socket = null;
    }
    store().setConnection('closed');
  };
}
