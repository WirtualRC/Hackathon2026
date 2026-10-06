import { useEffect } from 'react';
import { connectLive } from '../api/ws';

/** Keeps one /ws/live connection for the app lifetime (also in the background during replay). */
export function LiveConnection() {
  useEffect(() => connectLive(), []);
  return null;
}
