import { generateIsland, type IslandData } from './island-generator.ts';
export class IslandGenerator {
  private worker?: Worker; private nextId = 0; private failed?: Error;
  private pending = new Map<number, { resolve(value: IslandData): void; reject(reason: Error): void }>();
  constructor() {
    if (typeof Worker !== 'undefined') {
      this.worker = new Worker(new URL('./island.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => { const p = this.pending.get(data.id); if (!p) return; this.pending.delete(data.id); if (data.error) p.reject(new Error(data.error)); else p.resolve(data.island); };
      this.worker.onerror = event => { this.failed = new Error(event.message || 'Island generator worker failed'); for (const p of this.pending.values()) p.reject(this.failed); this.pending.clear(); };
    }
  }
  generate(cx: number, cz: number, seed: number): Promise<IslandData> {
    if (this.failed) return Promise.reject(this.failed);
    if (!this.worker) return Promise.resolve(generateIsland(cx, cz, seed));
    const id = this.nextId++; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.worker!.postMessage({ id, cx, cz, seed }); });
  }
  get inWorker() { return !!this.worker; }
  dispose() { this.worker?.terminate(); for (const p of this.pending.values()) p.reject(new Error('Generator disposed')); this.pending.clear(); }
}
