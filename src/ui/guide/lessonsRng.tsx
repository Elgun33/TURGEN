/** Ders: rassal sayı ve rassal değer üretimi (Lojistik Modelleme ve Simülasyon, 5. hafta; Banks vd. 7–8. bölüm). Değerler motor hesaplar. */
import { useMemo } from 'react';
import { inverseTransform, ksUniform, lcg, normInv, normalCdf, programRandoms, runsUpDown, chiSquareUniform } from '../../engine/des';
import { fmtNum } from '../format';
import { B, Concept, Exercise, Expect, Steps } from './parts';

/** Hafta 5, süpermarket çözüm tablosunun ilk üç satırı (slayt 16): müşteri cinsi RS ve standart normal değer Z */
const SLIDE_ROWS = [
  { rs: 0.985, z: 1.82 },
  { rs: 0.276, z: -1.37 },
  { rs: 0.377, z: -1.64 },
];

export function RngLesson() {
  const ex1 = useMemo(() => lcg(17, 43, 100, 27, 5), []);
  const ex2 = useMemo(() => [1, 2, 3, 4].map((x0) => lcg(13, 0, 64, x0, 0).period), []);
  const ks = useMemo(() => ksUniform([0.44, 0.81, 0.14, 0.05, 0.93]), []);
  const prog = useMemo(() => {
    const R = programRandoms(2026, 1000);
    return { ks: ksUniform(R), chi: chiSquareUniform(R, 10), runs: runsUpDown(R) };
  }, []);
  const bad = useMemo(() => chiSquareUniform(lcg(13, 0, 64, 1, 100).R, 10), []);
  return (
    <>
      <p>
        Benzetimdeki her rastlantı iki adımda üretilir: (1) <b>rassal sayı</b> R — 0 ile 1 arasında düzgün dağılmış ve birbirinden bağımsız;
        (2) <b>rassal değer</b> X — R'nin istenen dağılıma dönüştürülmesi (ör. üstel geliş aralığı, normal alışveriş süresi). Elle benzetimde R'yi tablodan
        ya da Excel'in <code>S_SAYI_ÜRET()</code> fonksiyonundan alırsınız; program bunu bir üreteçle kendisi yapar.
      </p>
      <Steps>
        <li><B>Simülasyon ve Risk → Rassal sayı üretimi</B> sayfasını açın. <B>Doğrusal eşlik üreteci (LCG)</B> sekmesinde <B>Hazır örnek</B> listesinden
          "Banks Örnek 7.1"i seçin: X<sub>i+1</sub> = (17·X<sub>i</sub> + 43) mod 100, X<sub>0</sub> = 27.</li>
        <li>Tabloyu elle doğrulayın: 17·27 + 43 = 502 → 502 mod 100 = 2 → R<sub>1</sub> = 0,02; 17·2 + 43 = 77 → R<sub>2</sub> = 0,77; …</li>
        <li>"Banks Örnek 7.2"yi seçin (çarpımsal, a = 13, m = 64) ve X0'ı 1, 2, 3, 4 yapın; <B>Periyot</B> kutucuğunun nasıl değiştiğine bakın.</li>
        <li><B>Programın üreteci</B> sekmesinde 1.000 sayı üretin; <B>2. Testler</B> bölümünde KS, ki-kare ve dizi testlerinin kararlarını okuyun.</li>
        <li><B>Elle / slayttan gir</B> sekmesine slayttaki rassal sayıları yapıştırın; <B>3. Rassal değer üretimi</B>'nde dağılımı seçip her R'nin hangi X'e
          dönüştüğünü görün; <B>4. Modelde kullan</B> ile bu değerleri bir modele aktarın.</li>
      </Steps>
      <Expect>
        <ul>
          <li>Örnek 7.1: X = {ex1.X.join(', ')} → R = {ex1.R.map((r) => fmtNum(r, 2)).join(', ')}; periyot yalnız <b>{ex1.period}</b> (X<sub>4</sub> = 27 = X<sub>0</sub>, dizi başa döner) — ders kitabındaki bu örnek, kötü seçilmiş parametrelerin sonucudur.</li>
          <li>Örnek 7.2 periyotları (X0 = 1, 2, 3, 4): {ex2.join(', ')} — tek tohum en büyük periyodu (m/4 = 16) verir; 64 sayının yalnız 16'sı kullanılır.</li>
          <li>R = 0,44 0,81 0,14 0,05 0,93 için KS: D⁺ = {fmtNum(ks.dPlus, 2)}, D⁻ = {fmtNum(ks.dMinus, 2)}, D = {fmtNum(ks.d, 2)} &lt; D<sub>0,05</sub> = {fmtNum(ks.critical, 3)} → düzgünlük reddedilmez.</li>
          <li>Programın üreteci (tohum 2026, 1.000 sayı): KS D = {fmtNum(prog.ks.d, 4)} (kritik {fmtNum(prog.ks.critical, 4)}), χ² = {fmtNum(prog.chi.chi2, 2)} (kritik {fmtNum(prog.chi.critical, 2)}),
            dizi Z = {fmtNum(prog.runs.z, 2)} (±{fmtNum(prog.runs.critical, 2)}) → üç test de geçer.</li>
          <li>Kötü üreteç (a = 13, m = 64, 100 sayı): χ² = {fmtNum(bad.chi2, 1)} &gt; {fmtNum(bad.critical, 2)} → düzgünlük reddedilir (dizi 16 sayıda bir tekrar ediyor).</li>
        </ul>
      </Expect>
      <Concept title="Ters dönüşüm: slayttaki süpermarket tablosu">
        Birikimli dağılım F için X = F⁻¹(R). Süpermarket çözümünde (slayt 16) iki dönüşüm yan yana görülür:
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Müşteri</th><th>Cins RS</th><th>Cins (RS ≤ 0,60 → bayan/aile)</th><th>Normal Z</th><th>Alışveriş süresi X = μ + σ·Z</th></tr></thead>
            <tbody>
              {SLIDE_ROWS.map((r, i) => {
                const woman = r.rs <= 0.6;
                const [mu, sd] = woman ? [35, 7] : [25, 4];
                // Z → R → X: programın ters dönüşümüyle aynı sonucu verdiği gösterilir
                const x = inverseTransform({ kind: 'norm', params: [mu, sd] }, normalCdf(r.z));
                return (
                  <tr key={i}>
                    <td>{i + 1}</td><td>{fmtNum(r.rs, 3)}</td><td>{woman ? 'Bayan/aile N(35, 7)' : 'Bay N(25, 4)'}</td><td>{fmtNum(r.z, 2)}</td>
                    <td>{mu} + {sd}·({fmtNum(r.z, 2)}) = <b>{fmtNum(x, 2)}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        Slayttaki "Normal RS" sütunu aslında standart normal değer Z'dir: R = Φ(Z). Excel'de Z = <code>NORM.S.TERS(S_SAYI_ÜRET())</code>; üstel için
        <code> −ortalama·LN(1 − S_SAYI_ÜRET())</code>; kesikli tablo için <code>DÜŞEYARA</code> ile aralık araması; tamsayı düzgün için <code>RASTGELEARADA(a; b)</code>.
      </Concept>
      <Concept title="İyi bir üreteç">
        Düzgün ve bağımsız sayılar üretir, periyodu çok uzundur, hızlıdır ve <i>tekrarlanabilir</i>dir: aynı tohum aynı diziyi verir. Bu yüzden modeldeki
        <B> Çalıştırma ayarları → Rastgele sayı tohumu</B> değişmedikçe sonuçlar değişmez; farklı tekrarlar ise farklı (bağımsız) diziler kullanır.
      </Concept>
      <Exercise q="Üstel dağılım (ortalama 1) için R = 0,1306 hangi değeri verir? Normal dağılımda R = 0,975 hangi Z'ye karşılık gelir?">
        X = −1·ln(1 − 0,1306) = <b>{fmtNum(inverseTransform({ kind: 'expo', params: [1] }, 0.1306), 4)}</b>. Z = Φ⁻¹(0,975) = <b>{fmtNum(normInv(0.975), 4)}</b> —
        güven aralıklarındaki 1,96 bu sayıdır.
      </Exercise>
      <Exercise q="a = 5, c = 3, m = 16 üreteci neden tam periyotludur?">
        c = 3 ile m = 16 aralarında asaldır; m'nin tek asal böleni 2, a − 1 = 4'ü böler; m 4'e bölünür ve a − 1 = 4 de 4'e bölünür (Hull–Dobell koşulları) →
        periyot {lcg(5, 3, 16, 7, 0).period} = m.
      </Exercise>
    </>
  );
}
