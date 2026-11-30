/**
 * Örnek bulanık çıkarım sistemleri.
 * "Bahşiş problemi" MATLAB Fuzzy Logic Toolbox'ın klasik tipper örneğiyle aynı tanımlara sahiptir;
 * sonuçları MATLAB evalfis çıktısıyla karşılaştırılabilir.
 */
import type { Fis, FuzzyRule, FuzzyTerm, FuzzyVar } from './fis';
import type { MfType } from './mf';

const rid = () => Math.random().toString(36).slice(2, 10);

export function term(name: string, type: MfType, params: number[]): FuzzyTerm {
  return { id: rid(), name, mf: { type, params } };
}

export function fvar(name: string, range: [number, number], terms: FuzzyTerm[]): FuzzyVar {
  return { id: rid(), name, range, terms };
}

/** Kural kurucu: girişlerde/çıkışlarda terim adları (null = önemsiz, "~ad" = DEĞİL) */
export function rule(fis: Pick<Fis, 'inputs' | 'outputs'>, ifs: (string | null)[], thens: (string | null)[], connective: 'and' | 'or' = 'and', weight = 1): FuzzyRule {
  const clause = (vars: FuzzyVar[], names: (string | null)[]) =>
    vars.map((v, i) => {
      const raw = names[i] ?? null;
      const not = !!raw && raw.startsWith('~');
      const name = raw ? raw.replace(/^~/, '') : null;
      const t = name ? v.terms.find((x) => x.name === name) : undefined;
      if (name && !t) throw new Error(`"${v.name}" değişkeninde "${name}" terimi yok`);
      return { varId: v.id, termId: t?.id ?? null, not };
    });
  return { id: rid(), antecedents: clause(fis.inputs, ifs), connective, consequents: clause(fis.outputs, thens), weight };
}

function base(name: string, description: string, inputs: FuzzyVar[], outputs: FuzzyVar[], type: Fis['type'] = 'mamdani'): Fis {
  return {
    id: 'f' + rid(), name, description, type, inputs, outputs, rules: [],
    andMethod: type === 'sugeno' ? 'prod' : 'min', orMethod: type === 'sugeno' ? 'probor' : 'max',
    implication: 'min', aggregation: 'max', defuzz: type === 'sugeno' ? 'wtaver' : 'centroid', points: 101,
    updatedAt: new Date().toISOString(),
  };
}

export function tipper(): Fis {
  const service = fvar('servis', [0, 10], [term('kötü', 'gaussmf', [1.5, 0]), term('iyi', 'gaussmf', [1.5, 5]), term('mükemmel', 'gaussmf', [1.5, 10])]);
  const food = fvar('yemek', [0, 10], [term('bayat', 'trapmf', [0, 0, 1, 3]), term('lezzetli', 'trapmf', [7, 9, 10, 10])]);
  const tip = fvar('bahşiş', [0, 30], [term('az', 'trimf', [0, 5, 10]), term('orta', 'trimf', [10, 15, 20]), term('cömert', 'trimf', [20, 25, 30])]);
  const f = base(
    'Bahşiş problemi',
    'Servis ve yemek kalitesine göre bahşiş yüzdesi (MATLAB Fuzzy Logic Toolbox klasik örneği). 1) servis kötü VEYA yemek bayat → az; 2) servis iyi → orta; 3) servis mükemmel VEYA yemek lezzetli → cömert.',
    [service, food], [tip],
  );
  f.rules = [
    rule(f, ['kötü', 'bayat'], ['az'], 'or'),
    rule(f, ['iyi', null], ['orta']),
    rule(f, ['mükemmel', 'lezzetli'], ['cömert'], 'or'),
  ];
  return f;
}

export function tipperSugeno(): Fis {
  const t = tipper();
  const out = fvar('bahşiş', [0, 30], [term('az', 'sabit', [5]), term('orta', 'sabit', [15]), term('cömert', 'sabit', [25])]);
  const f = base('Bahşiş problemi (Sugeno)', 'Aynı problem, sıfırıncı dereceden Sugeno: kural çıkışları sabit değerler, sonuç ağırlıklı ortalama.', t.inputs, [out], 'sugeno');
  f.andMethod = 'min';
  f.orMethod = 'max';
  f.rules = [
    rule(f, ['kötü', 'bayat'], ['az'], 'or'),
    rule(f, ['iyi', null], ['orta']),
    rule(f, ['mükemmel', 'lezzetli'], ['cömert'], 'or'),
  ];
  return f;
}

export function airConditioner(): Fis {
  const temp = fvar('sıcaklık (°C)', [10, 40], [term('soğuk', 'trapmf', [10, 10, 16, 22]), term('ılık', 'trimf', [18, 24, 30]), term('sıcak', 'trapmf', [26, 32, 40, 40])]);
  const hum = fvar('nem (%)', [0, 100], [term('düşük', 'zmf', [20, 50]), term('orta', 'gaussmf', [15, 50]), term('yüksek', 'smf', [50, 80])]);
  const fan = fvar('fan hızı (%)', [0, 100], [term('yavaş', 'trimf', [0, 0, 40]), term('orta', 'trimf', [20, 50, 80]), term('hızlı', 'trimf', [60, 100, 100])]);
  const f = base('Klima kontrolü', 'Oda sıcaklığı ve nemine göre fan hızı. 3×3 = 9 kurallı tipik bulanık kontrolcü.', [temp, hum], [fan]);
  const table: [string, string, string][] = [
    ['soğuk', 'düşük', 'yavaş'], ['soğuk', 'orta', 'yavaş'], ['soğuk', 'yüksek', 'orta'],
    ['ılık', 'düşük', 'yavaş'], ['ılık', 'orta', 'orta'], ['ılık', 'yüksek', 'hızlı'],
    ['sıcak', 'düşük', 'orta'], ['sıcak', 'orta', 'hızlı'], ['sıcak', 'yüksek', 'hızlı'],
  ];
  f.rules = table.map(([a, b, c]) => rule(f, [a, b], [c]));
  return f;
}

export function investmentAttractiveness(): Fis {
  const spread = fvar('IRR − MARR (puan)', [-10, 20], [term('negatif', 'zmf', [-5, 1]), term('düşük', 'trimf', [-1, 4, 9]), term('yüksek', 'smf', [6, 14])]);
  const risk = fvar('zarar olasılığı (%)', [0, 60], [term('düşük', 'trapmf', [0, 0, 5, 15]), term('orta', 'trimf', [8, 20, 32]), term('yüksek', 'trapmf', [25, 40, 60, 60])]);
  const payback = fvar('geri ödeme / ömür', [0, 1.2], [term('kısa', 'trapmf', [0, 0, 0.3, 0.5]), term('uzun', 'trapmf', [0.4, 0.7, 1.2, 1.2])]);
  const attr = fvar('çekicilik (0–10)', [0, 10], [
    term('kaçınılmalı', 'trimf', [0, 0, 3]), term('zayıf', 'trimf', [1.5, 3.5, 5.5]), term('kabul edilebilir', 'trimf', [4, 6, 8]), term('çok çekici', 'trimf', [7, 10, 10]),
  ]);
  const f = base(
    'Yatırım çekiciliği',
    'Mühendislik ekonomisi modülünün çıktılarını (IRR − MARR, Monte Carlo zarar olasılığı, geri ödeme süresi) sözel uzman kurallarıyla tek bir çekicilik puanına dönüştürür.',
    [spread, risk, payback], [attr],
  );
  f.rules = [
    rule(f, ['negatif', null, null], ['kaçınılmalı']),
    rule(f, [null, 'yüksek', null], ['kaçınılmalı']),
    rule(f, ['düşük', 'orta', null], ['zayıf']),
    rule(f, ['düşük', 'düşük', 'kısa'], ['kabul edilebilir']),
    rule(f, ['düşük', 'düşük', 'uzun'], ['zayıf']),
    rule(f, ['yüksek', 'orta', null], ['kabul edilebilir']),
    rule(f, ['yüksek', 'düşük', 'kısa'], ['çok çekici']),
    rule(f, ['yüksek', 'düşük', 'uzun'], ['kabul edilebilir']),
  ];
  return f;
}

export function emptyFis(): Fis {
  const a = fvar('giriş', [0, 10], [term('düşük', 'trimf', [0, 0, 5]), term('orta', 'trimf', [0, 5, 10]), term('yüksek', 'trimf', [5, 10, 10])]);
  const b = fvar('çıkış', [0, 100], [term('az', 'trimf', [0, 0, 50]), term('orta', 'trimf', [0, 50, 100]), term('çok', 'trimf', [50, 100, 100])]);
  const f = base('Yeni bulanık sistem', '', [a], [b]);
  f.rules = [rule(f, ['düşük'], ['az']), rule(f, ['orta'], ['orta']), rule(f, ['yüksek'], ['çok'])];
  return f;
}

export const FIS_TEMPLATES = [
  { key: 'bos', title: 'Basit sistem', desc: 'Tek giriş, tek çıkış, 3 kural.', build: emptyFis },
  { key: 'bahsis', title: 'Bahşiş problemi', desc: 'MATLAB klasik örneği (Mamdani).', build: tipper },
  { key: 'bahsis-sugeno', title: 'Bahşiş (Sugeno)', desc: 'Aynı problem, sabit çıkışlı Sugeno.', build: tipperSugeno },
  { key: 'klima', title: 'Klima kontrolü', desc: '2 giriş, 9 kural, kontrol yüzeyi.', build: airConditioner },
  { key: 'yatirim', title: 'Yatırım çekiciliği', desc: 'Ekonomi çıktılarından sözel karar.', build: investmentAttractiveness },
] as const;
