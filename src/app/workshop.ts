import { prepare, type Prepared } from './prepare.ts';
import type { Request } from './worker.ts';
import BoxWorker from './worker.ts?worker&inline';

type Reply = { id: number; prepared?: Prepared; error?: string };

/** Builds boxes off the main thread, or on it where the host page forbids workers. */
export class Workshop {
  private worker: Worker | null = null;
  private latest = 0;
  private pending: { request: Request; resolve: (p: Prepared | null) => void; reject: (e: Error) => void } | null = null;

  constructor() {
    try {
      this.worker = new BoxWorker();
      this.worker.addEventListener('message', (e: MessageEvent<Reply>) => this.settle(e.data));
      this.worker.addEventListener('error', () => this.abandonWorker());
    } catch {
      this.worker = null;
    }
  }

  /** Resolves to null when a newer request has replaced this one. */
  make(name: string, level: string): Promise<Prepared | null> {
    this.pending?.resolve(null);
    const request = { id: ++this.latest, name, level };
    return new Promise((resolve, reject) => {
      this.pending = { request, resolve, reject };
      if (this.worker) this.worker.postMessage(request);
      else this.runHere(request);
    });
  }

  private settle(reply: Reply): void {
    if (reply.id !== this.latest || !this.pending) return;
    const { resolve, reject } = this.pending;
    this.pending = null;
    if (reply.prepared) resolve(reply.prepared);
    else reject(new Error(reply.error ?? 'The box could not be made.'));
  }

  private abandonWorker(): void {
    this.worker?.terminate();
    this.worker = null;
    if (this.pending) this.runHere(this.pending.request);
  }

  private runHere(request: Request): void {
    // Let the page paint its "making" state first.
    setTimeout(() => {
      if (request.id !== this.latest) return;
      try {
        this.settle({ id: request.id, prepared: prepare(request.name, request.level) });
      } catch (error) {
        this.settle({ id: request.id, error: error instanceof Error ? error.message : String(error) });
      }
    }, 30);
  }
}
