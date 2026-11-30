/** Veri dosyası biçimi: anlık görüntü, okuma ve doğrulama */
import { DATA_FORMAT, parseSnapshot, snapshot } from './datafile';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  get length() { return mem.size; },
  key: (i: number) => [...mem.keys()][i] ?? null,
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

describe('Veri dosyası', () => {
  beforeEach(() => {
    mem.clear();
    mem.set('me.projeler.v1', JSON.stringify([{ id: 'a' }, { id: 'b' }]));
    mem.set('me.hisse.v1', JSON.stringify({ txs: [{ id: 1 }, { id: 2 }, { id: 3 }] }));
    mem.set('baska.uygulama', '"dokunma"');
  });
  it('yalnız "me." anahtarlarını alır, kayıt sayılarını özetler', () => {
    const s = snapshot();
    expect(s.format).toBe(DATA_FORMAT);
    expect(Object.keys(s.data).sort()).toEqual(['me.hisse.v1', 'me.projeler.v1']);
    expect(s.summary['Yatırım projeleri']).toBe(2);
    expect(s.summary['Hisse işlemleri']).toBe(3);
  });
  it('yazılan dosya geri okunur; başka JSON reddedilir', () => {
    const s = snapshot();
    expect(parseSnapshot(JSON.stringify(s, null, 2)).data['me.projeler.v1']).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(() => parseSnapshot('{"a":1}')).toThrow(/veri dosyası değil/);
    expect(() => parseSnapshot('bozuk')).toThrow(/JSON/);
  });
});
