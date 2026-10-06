import type { LiveSocket } from '../api/ws';
import { getMockEngine } from './mockEngine';

/** Socket-like adapter over the in-browser mock engine (same JSON path as the real WS). */
export class MockSocket implements LiveSocket {
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  private unsubscribe: (() => void) | null = null;
  private closed = false;

  constructor() {
    // Async like a real socket: handlers are attached right after construction.
    setTimeout(() => {
      if (this.closed) return;
      const engine = getMockEngine();
      this.onopen?.();
      this.onmessage?.({ data: JSON.stringify(engine.snapshot()) });
      this.unsubscribe = engine.subscribe((msg) => this.onmessage?.({ data: JSON.stringify(msg) }));
    }, 0);
  }

  close(): void {
    this.closed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.onclose?.();
  }
}
