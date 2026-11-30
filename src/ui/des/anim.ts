import type { Trace } from '../../engine/des';
import type { AnimOverlay } from './FlowCanvas';

/** [zaman, değer] serisinde t anındaki değer (t'ye kadar olan son kayıt; ikili arama). */
export function valueAt(series: [number, number][] | undefined, t: number): number {
  if (!series || series.length === 0) return 0;
  let lo = 0;
  let hi = series.length - 1;
  if (series[0][0] > t) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (series[mid][0] <= t) lo = mid;
    else hi = mid - 1;
  }
  return series[lo][1];
}

export function overlayAt(trace: Trace, t: number, timeLabel: string): AnimOverlay {
  const module: Record<string, number> = {};
  Object.entries(trace.modules).forEach(([id, s]) => (module[id] = valueAt(s, t)));
  const queue: Record<string, number> = {};
  Object.entries(trace.queueByModule).forEach(([id, s]) => (queue[id] = valueAt(s, t)));
  const resource: Record<string, number> = {};
  Object.entries(trace.resources).forEach(([name, s]) => (resource[name] = valueAt(s, t)));
  const capacity: Record<string, number> = {};
  Object.entries(trace.capacity ?? {}).forEach(([name, s]) => (capacity[name] = valueAt(s, t)));
  return { t, timeLabel, module, queue, resource, capacity };
}

export const SPEEDS = [0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1800, 3600];

/** Tüm tekrarın yaklaşık 60 saniyede oynatılacağı hız */
export function defaultSpeed(end: number) {
  const target = end / 60;
  return SPEEDS.reduce((best, s) => (Math.abs(Math.log(s / target)) < Math.abs(Math.log(best / target)) ? s : best), SPEEDS[0]);
}
