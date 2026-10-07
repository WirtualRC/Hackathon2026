import { useEffect } from 'react';
import { connectLive, setWsTokenProvider } from '../api/ws';
import { useAuthStore } from '../store/auth';

setWsTokenProvider(() => useAuthStore.getState().token);

/**
 * Keeps one /ws/live connection while logged in (also in the background during replay).
 * A new token reconnects; a rejected token logs out.
 */
export function LiveConnection() {
  const token = useAuthStore((s) => s.token);
  useEffect(() => {
    if (!token) return;
    return connectLive(() => useAuthStore.getState().logout());
  }, [token]);
  return null;
}
