/**
 * Benzetim çalıştırıcısı (Web Worker): uzun benzetimler arayüzü dondurmasın diye ayrı iş parçacığında çalışır.
 * İptal, ana iş parçacığının worker'ı sonlandırmasıyla yapılır (worker.terminate()).
 */
import type { SimModel } from './model';
import { runReplication, runSimulation } from './sim';

export type SimJob =
  | { kind: 'run'; model: SimModel }
  | { kind: 'anim'; model: SimModel; tracePoints: number };

export type SimMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; result: unknown }
  | { type: 'error'; message: string };

const post = (m: SimMessage) => (self as unknown as { postMessage: (m: SimMessage) => void }).postMessage(m);

self.onmessage = (ev: MessageEvent<SimJob>) => {
  const job = ev.data;
  try {
    if (job.kind === 'run') {
      const result = runSimulation(job.model, (done, total) => post({ type: 'progress', done, total }));
      post({ type: 'done', result });
    } else {
      const out = runReplication(job.model, 0, { trace: job.tracePoints });
      post({ type: 'done', result: { trace: out.trace, end: out.result.endTime } });
    }
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
