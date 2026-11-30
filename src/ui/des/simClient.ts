/**
 * Benzetimi arka planda (Web Worker) çalıştırır; arayüz donmaz, ilerleme bildirilir, iptal edilebilir.
 * Worker kullanılamayan ortamlarda (eski tarayıcı, test) aynı işi doğrudan çalıştırır.
 */
import { runReplication, runSimulation, SimModel, SimRunResult, Trace } from '../../engine/des';
import type { SimJob, SimMessage } from '../../engine/des/sim.worker';
import SimWorker from '../../engine/des/sim.worker?worker&inline';

export interface SimHandle<T> {
  promise: Promise<T>;
  cancel: () => void;
}

export class SimCancelled extends Error {
  constructor() {
    super('Benzetim iptal edildi.');
  }
}

function start<T>(job: SimJob, onProgress?: (done: number, total: number) => void, fallback?: () => T): SimHandle<T> {
  let worker: Worker | null = null;
  try {
    worker = new SimWorker();
  } catch {
    worker = null;
  }
  if (!worker) {
    // Yedek yol: doğrudan çalıştır (arayüz bu süre boyunca bekler)
    return { promise: new Promise<T>((res, rej) => setTimeout(() => { try { res(fallback!()); } catch (e) { rej(e); } }, 30)), cancel: () => {} };
  }
  const w = worker;
  let reject: (e: Error) => void = () => {};
  const promise = new Promise<T>((resolve, rej) => {
    reject = rej;
    w.onmessage = (ev: MessageEvent<SimMessage>) => {
      const m = ev.data;
      if (m.type === 'progress') onProgress?.(m.done, m.total);
      else {
        w.terminate();
        if (m.type === 'done') resolve(m.result as T);
        else rej(new Error(m.message));
      }
    };
    w.onerror = (ev) => {
      w.terminate();
      rej(new Error(ev.message || 'Benzetim çalıştırıcısı beklenmedik biçimde durdu.'));
    };
    w.postMessage(job);
  });
  return {
    promise,
    cancel: () => {
      w.terminate();
      reject(new SimCancelled());
    },
  };
}

/** Tüm tekrarları arka planda çalıştırır */
export function runSimulationAsync(model: SimModel, onProgress?: (done: number, total: number) => void): SimHandle<SimRunResult> {
  return start<SimRunResult>({ kind: 'run', model }, onProgress, () => runSimulation(model));
}

/** Animasyon için ilk tekrarı ayrıntılı izle çalıştırır */
export function runAnimationAsync(model: SimModel, tracePoints = 400000): SimHandle<{ trace: Trace; end: number }> {
  return start({ kind: 'anim', model, tracePoints }, undefined, () => {
    const out = runReplication(model, 0, { trace: tracePoints });
    return { trace: out.trace!, end: out.result.endTime };
  });
}
