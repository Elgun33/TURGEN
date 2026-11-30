/**
 * Ek dersler: Portföy (mevduat, tahvil, karşılaştırma, portföy riski) ve Bulanık mantık
 * (küme işlemleri, Mamdani–Sugeno, kendi sistemini kurma, yatırım çekiciliği).
 * Beklenen değerler hesap motoruyla, sayfaların kullandığı aynı girdilerle o anda hesaplanır.
 */
import { useMemo } from 'react';
import { analyzeProject } from '../../engine';
import { airConditioner, evalMf, evaluateFis, Fis, investmentAttractiveness, linspace, tipper, tipperSugeno } from '../../engine/fuzzy';
import {
  bondAnalytics, bondPrice, compareInvestments, covariance, depositReturn, historyStats, maxSharpe, minVariance, parsePriceTable, portfolioStats,
} from '../../engine/portfolio';
import { fmtNum, fmtPct, fmtTL } from '../format';
import { Defaults, newProject } from '../store';
import { B, Concept, Exercise, Expect, Steps } from './parts';

/* ───────── Portföy ───────── */

export function DepositLesson({ d }: { d: Defaults }) {
  const p = d.portfoy;
  const inp = { principal: 100000, rate: p.mevduatBrutFaiz, termDays: 32, withholding: p.mevduatStopaj, horizonDays: 365, compound: true };
  const r = depositReturn(inp, d.enflasyonPatikasi);
  const r92 = depositReturn({ ...inp, termDays: 92 }, d.enflasyonPatikasi);
  const simple = depositReturn({ ...inp, compound: false }, d.enflasyonPatikasi);
  const g = (100000 * p.mevduatBrutFaiz * 32) / 365;
  return (
    <>
      <Steps>
        <li>Portföy → <B>Mevduat</B> sayfası varsayılan değerlerle açılır: 100.000 ₺, yıllık brüt {fmtPct(p.mevduatBrutFaiz)}, 32 gün vade, stopaj {fmtPct(p.mevduatStopaj)}, toplam süre 365 gün.</li>
        <li>Sağdaki kutularda <B>İlk vade net faiz</B>, <B>Efektif yıllık net getiri</B> ve <B>Reel yıllık getiri</B>'yi okuyun.</li>
        <li><B>Vade sonunda net faiz anaparaya eklensin</B> kutusunu kaldırıp tekrar işaretleyin: bileşik yenilemenin etkisini görün.</li>
        <li>Grafikte nominal bakiye ile <i>bugünkü fiyatlarla</i> bakiyeyi karşılaştırın.</li>
      </Steps>
      <Expect>
        <ul>
          <li>İlk vade brüt faiz = 100.000 × {fmtPct(p.mevduatBrutFaiz)} × 32 / 365 = <b>{fmtTL(g, true)}</b>; stopaj {fmtTL(g * p.mevduatStopaj, true)}; net <b>{fmtTL(r.rows[0].net, true)}</b>.</li>
          <li>{r.rows.length} vade sonunda <b>{fmtTL(r.finalValue)}</b>; efektif yıllık net getiri <b>{fmtPct(r.effectiveAnnual)}</b>, reel <b>{fmtPct(r.realAnnual)}</b>.</li>
          <li>Faiz çekilip anapara sabit kalırsa (basit) dönem sonu {fmtTL(simple.finalValue)} — bileşik yenilemenin farkı {fmtTL(r.finalValue - simple.finalValue)}.</li>
        </ul>
      </Expect>
      <Concept title="Net ve reel getiri">
        Bankanın ilan ettiği oran brüt ve basittir. Stopaj düşülünce net, vadelerde yenilenince bileşik (efektif), enflasyondan arındırılınca reel
        getiri elde edilir: (1 + reel) = (1 + net efektif) / (1 + enflasyon).
      </Concept>
      <Exercise q="Aynı faizle 32 gün yerine 92 gün vade seçerseniz efektif getiri nasıl değişir?">
        92 günde efektif net getiri {fmtPct(r92.effectiveAnnual)} olur ({fmtPct(r.effectiveAnnual)} yerine): vade uzayınca faiz daha seyrek anaparaya eklenir,
        bileşik etki azalır. Uzun vadeye ancak daha yüksek faiz verilirse geçmek mantıklıdır (stopaj oranı vadeye göre farklıysa onu da girin).
      </Exercise>
    </>
  );
}

export function BondLesson({ d }: { d: Defaults }) {
  const bond = { face: 100, couponRate: 0.3, freq: 2 as const, years: 3 };
  const y = d.portfoy.tahvilGetirisi;
  const a = bondAnalytics(bond, y);
  const up = bondPrice(bond, y + 0.01);
  const zero = bondAnalytics({ ...bond, couponRate: 0 }, y);
  const par = bondPrice(bond, 0.3);
  return (
    <>
      <Steps>
        <li>Portföy → <B>Tahvil / bono</B>: nominal 100, yıllık kupon %30, 6 ayda bir ödeme, vadeye 3 yıl, yıllık getiri {fmtPct(y)} (varsayılan).</li>
        <li><B>Fiyat</B>, <B>Macaulay süresi</B> ve <B>Düzeltilmiş süre</B> kutularını okuyun.</li>
        <li><B>Fiyat–getiri eğrisi</B>nde kırmızı noktayı bulun; <B>Getiri değişimine duyarlılık</B> tablosunda "+1 puan" satırını inceleyin.</li>
        <li><B>Hesap yönü</B>nü <B>Fiyattan getiri</B> yapıp piyasa fiyatı girerek vadeye kadar getiriyi bulun.</li>
      </Steps>
      <Expect>
        <ul>
          <li>Fiyat <b>{fmtNum(a.price, 4)}</b> ({a.price < 100 ? 'kupon getiriden düşük → iskontolu' : a.price > 100 ? 'kupon getiriden yüksek → primli' : 'par'}); getiri %30 olsaydı fiyat {fmtNum(par, 4)} (par) olurdu.</li>
          <li>Macaulay süresi <b>{fmtNum(a.macaulay, 4)} yıl</b>, düzeltilmiş süre <b>{fmtNum(a.modified, 4)}</b>.</li>
          <li>Getiri 1 puan artarsa gerçek fiyat {fmtNum(up, 3)} ({fmtPct(up / a.price - 1)}); süre yaklaşımı ≈ −{fmtNum(a.modified, 2)} × %1 = {fmtPct(-a.modified * 0.01)}.</li>
        </ul>
      </Expect>
      <Concept title="Süre (duration)">
        Nakit akışlarının bugünkü değerleriyle ağırlıklı ortalama zamanıdır; faiz riskinin ölçüsüdür. Düzeltilmiş süre, getiri 1 puan değiştiğinde fiyatın
        yaklaşık yüzde değişimini verir. Konveksite bu yaklaşımı ikinci dereceden düzeltir.
      </Concept>
      <Exercise q="Kupon oranını 0 yaparsanız (kuponsuz bono) süre ne olur? Neden?">
        Süre vadeye eşit olur: {fmtNum(zero.macaulay, 4)} yıl (kuponsuz bonoda tek nakit akışı vadede). Fiyat {fmtNum(zero.price, 4)} — aynı getiride kuponlu
        tahvilden daha düşük fiyatlı ve faize daha duyarlıdır (düzeltilmiş süre {fmtNum(zero.modified, 3)}).
      </Exercise>
    </>
  );
}

export function CompareLesson({ d }: { d: Defaults }) {
  const p = d.portfoy;
  const avg = d.enflasyonPatikasi[0] ?? 0.25;
  // Yatırım karşılaştırma sayfasının varsayılan girdileriyle aynı
  const rows = compareInvestments({
    amount: 100000, years: 2, inflation: [...d.enflasyonPatikasi],
    deposit: { rate: p.mevduatBrutFaiz, termDays: 32, withholding: p.mevduatStopaj, enabled: true },
    bond: { couponRate: p.tahvilGetirisi, freq: 2, yield: p.tahvilGetirisi, couponTax: p.tahvilKuponStopaj, enabled: true },
    gold: { annualChange: avg + 0.06, spread: p.altinMakas, sigma: 0.2, enabled: true },
    fx: { name: 'ABD doları', annualChange: avg, spread: p.dovizMakas, sigma: 0.12, enabled: true },
    equity: { name: 'Hisse senedi fonu', annualReturn: avg + 0.09, dividendYield: 0.03, dividendTax: p.temettuStopaj, sigma: 0.35, cost: 0.005, enabled: true },
  });
  return (
    <>
      <Steps>
        <li>Portföy → <B>Yatırım karşılaştırma</B>: 100.000 ₺, 2 yıl; mevduat, tahvil, altın, döviz ve hisse fonu için varsayılan beklentiler.</li>
        <li><B>Sonuç</B> tablosunda <B>Yıllık nominal</B> ve <B>Yıllık reel</B> sütunlarını karşılaştırın; en üstteki satır reel getirisi en yüksek araçtır.</li>
        <li>Altın satırındaki <B>Makas</B>ı %1'den %3'e çıkarın: alış–satış farkının kısa sürede getiriyi nasıl düşürdüğünü görün.</li>
      </Steps>
      <Expect>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Araç</th><th>Dönem sonu</th><th>Yıllık nominal</th><th>Yıllık reel</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.key}><td>{r.name}</td><td>{fmtTL(r.finalValue)}</td><td>{fmtPct(r.nominalAnnual)}</td><td className={r.realAnnual < 0 ? 'neg' : 'pos'}>{fmtPct(r.realAnnual)}</td></tr>)}</tbody>
          </table>
        </div>
      </Expect>
      <Concept title="Beklenti ve risk birlikte">
        Bu tablo, girdiğiniz beklentiler gerçekleşirse ne olacağını gösterir. Altın, döviz ve hissede oynaklık (σ) yüksektir; reel getirisi yüksek
        görünen araç, kötü bir yılda en çok kaybettiren olabilir. Riski birlikte görmek için "Portföy riski" dersine geçin.
      </Concept>
      <Exercise q="Enflasyon beklentisini 5 puan artırırsanız hangi araçların reel getirisi düşer?">
        Mevduat ve tahvil gibi sabit nominal getirili araçların reel getirisi düşer. Altın, döviz ve hisse beklentilerini enflasyona bağlı girdiyseniz (örnekteki gibi)
        onlar da aynı oranda artmaz — sayfada beklentileri ayrıca güncellemeniz gerekir.
      </Exercise>
    </>
  );
}

export const SAMPLE_PRICES = `Tarih;BIST;Altın;USD
31.01.2024;8950;2040;30,4
29.02.2024;9180;2075;31,2
29.03.2024;9300;2240;32,3
30.04.2024;9850;2330;32,4
31.05.2024;10350;2360;32,2
28.06.2024;10650;2340;32,8
31.07.2024;10450;2450;33,1
30.08.2024;9800;2510;34,0
30.09.2024;9550;2650;34,2
31.10.2024;8800;2740;34,3
29.11.2024;9350;2660;34,7
31.12.2024;9850;2620;35,4
31.01.2025;9900;2810;35,8`;

export function RiskLesson({ d }: { d: Defaults }) {
  const rf = d.portfoy.mevduatBrutFaiz * (1 - d.portfoy.mevduatStopaj);
  const res = useMemo(() => {
    const s = historyStats(parsePriceTable(SAMPLE_PRICES).series);
    const assets = s.assets.map((a) => ({ name: a.name, mu: a.annualGeometric, sigma: a.annualVol }));
    const cov = covariance(assets, s.correlation);
    const mv = minVariance(assets, cov);
    const ms = maxSharpe(assets, cov, rf);
    return { s, assets, mv, ms, mvS: portfolioStats(mv, assets, cov, rf), eq: portfolioStats(assets.map(() => 1 / assets.length), assets, cov, rf) };
  }, [rf]);
  const avgSigma = res.assets.reduce((a, x) => a + x.sigma, 0) / res.assets.length;
  return (
    <>
      <Steps>
        <li>Portföy → <B>Portföy riski</B> sayfasında <B>Geçmiş fiyatlardan hesapla</B>'ya basın, aşağıdaki aylık fiyatları yapıştırın.</li>
        <li>Pencerede her varlığın yıllık getirisini, oynaklığını ve en büyük düşüşünü görün; <B>Bileşik getiriyle aktar</B>.</li>
        <li>Varlık tablosu ve <B>Korelasyon matrisi</B> dolar, ağırlıklar eşit olur. <B>Etkin sınır</B> grafiğinde "En düşük risk" (üçgen) ve "En yüksek Sharpe" (yıldız) noktalarını bulun.</li>
        <li><B>Önerilen dağılımlar</B> tablosunda ağırlıkları okuyun; <B>Portföyüme "en düşük risk"i uygula</B> ile kendi portföyünüze aktarın.</li>
      </Steps>
      <pre className="guide-code">{SAMPLE_PRICES}</pre>
      <Expect>
        <ul>
          {res.s.assets.map((a) => <li key={a.name}>{a.name}: yıllık bileşik getiri {fmtPct(a.annualGeometric)}, oynaklık {fmtPct(a.annualVol)}, en büyük düşüş {fmtPct(-a.maxDrawdown)}</li>)}
          <li>Korelasyon BIST–Altın {fmtNum(res.s.correlation[0][1], 2)}, BIST–USD {fmtNum(res.s.correlation[0][2], 2)}, Altın–USD {fmtNum(res.s.correlation[1][2], 2)}</li>
          <li>Eşit ağırlıklı portföyün riski <b>{fmtPct(res.eq.sigma)}</b> — varlık risklerinin ortalaması {fmtPct(avgSigma)}'den düşük (çeşitlendirme).</li>
          <li>En düşük risk dağılımı: {res.assets.map((a, k) => `${a.name} ${fmtPct(res.mv[k], 1)}`).join(', ')} → risk {fmtPct(res.mvS.sigma)}.</li>
        </ul>
        <p className="muted small">Sharpe için risksiz getiri, sayfadaki varsayılan (net mevduat getirisi {fmtPct(rf)}) alınmıştır. Veri 1 yıllık olduğu için program kısa dönem uyarısı verir.</p>
      </Expect>
      <Concept title="Etkin sınır">
        Her risk düzeyinde en yüksek getiriyi veren portföylerin oluşturduğu eğridir. Eğrinin altındaki portföyler "verimsizdir": aynı riskle daha fazla getiri
        mümkündür. En yüksek Sharpe portföyü, risksiz getiriden çizilen doğrunun eğriye teğet olduğu noktadır.
      </Concept>
      <Exercise q="Altın–USD korelasyonunu tabloda 0,9'a çıkarırsanız en düşük risk dağılımı ne yönde değişir?">
        İki varlık birbirine çok benzediği için çeşitlendirme faydası azalır; dağılım daha düşük oynaklıklı olana (genelde USD) kayar ve portföy riski artar.
      </Exercise>
    </>
  );
}

/* ───────── Bulanık mantık ───────── */

export function SetsLesson() {
  // Küme işlemleri sayfasının varsayılanı: A = üçgen(1,4,7), B = Gauss(σ 1,5; c 6), evren 0–10, 201 nokta, α = 0,5
  const r = useMemo(() => {
    const xs = linspace(0, 10, 201);
    const A = xs.map((x) => evalMf({ type: 'trimf', params: [1, 4, 7] }, x));
    const Bm = xs.map((x) => evalMf({ type: 'gaussmf', params: [1.5, 6] }, x));
    const area = (mu: number[]) => mu.reduce((s, m, k) => (k ? s + ((m + mu[k - 1]) / 2) * (xs[k] - xs[k - 1]) : 0), 0);
    const cut = (mu: number[]) => { const c = xs.filter((_, k) => mu[k] >= 0.5 - 1e-12); return [c[0], c[c.length - 1]]; };
    const inter = A.map((a, k) => Math.min(a, Bm[k]));
    const peak = Math.max(...inter);
    return { areaA: area(A), areaB: area(Bm), cutA: cut(A), cutB: cut(Bm), peak, xPeak: xs[inter.indexOf(peak)] };
  }, []);
  return (
    <>
      <Steps>
        <li>Bulanık Mantık → <B>Küme işlemleri</B>: varsayılan A üçgen (1, 4, 7), B Gauss (σ = 1,5; c = 6), evren 0–10.</li>
        <li><B>Özellikler</B> tablosunda yükseklik, normal olup olmadığı, alan ve α-kesimi okuyun; α kaydırıcısını oynatın.</li>
        <li>Grafiğin altındaki düğmelerle <B>A ∩ B (min)</B>, <B>A ∪ B (max)</B>, <B>Aᶜ = 1 − μA</B> ve çarpım / olasılıksal toplam işlemlerini görün.</li>
        <li>A'nın tipini yamuk (trapmf) yapın; parametre sırası MATLAB ile aynıdır (a, b, c, d).</li>
      </Steps>
      <Expect>
        <ul>
          <li>A'nın alanı ≈ <b>{fmtNum(r.areaA, 3)}</b> (üçgen: taban 6 × yükseklik 1 / 2 = 3); B'nin alanı ≈ {fmtNum(r.areaB, 3)} (σ√(2π) ≈ 3,760'a yakın; evren sınırında kırpılır).</li>
          <li>α = 0,5 kesimleri: A [{fmtNum(r.cutA[0], 2)} ; {fmtNum(r.cutA[1], 2)}] (kesin değer [2,5 ; 5,5]), B [{fmtNum(r.cutB[0], 2)} ; {fmtNum(r.cutB[1], 2)}] (6 ± 1,5·√(2 ln 2) = 6 ± 1,766).</li>
          <li>A ∩ B'nin en yüksek değeri <b>{fmtNum(r.peak, 3)}</b>, x ≈ {fmtNum(r.xPeak, 2)}'de: kesişim normal bir küme değildir.</li>
        </ul>
        <p className="muted small">Sayfa evreni 201 noktayla (0,05 aralıkla) taradığı için değerler kesin değerden birkaç binde bir sapabilir.</p>
      </Expect>
      <Concept title="Klasik kümeden farkı">
        Klasik kümede bir eleman ya vardır (1) ya yoktur (0). Bulanık kümede üyelik 0–1 arasıdır; "orta sıcak" gibi sözel kavramlar sınır keskinliği olmadan
        temsil edilir. α-kesim bulanık kümeyi klasik kümeye geri çevirmenin yoludur.
      </Concept>
      <Exercise q="A ∪ Aᶜ evrenin tamamını (her yerde 1) verir mi?">
        Hayır. max(μ, 1 − μ) en az 0,5'tir ama 1 olmak zorunda değildir; bulanık mantıkta "üçüncü halin olmazlığı" ilkesi geçerli değildir. Sayfada birleşimi
        seçip B'yi A ile aynı yaparak deneyebilirsiniz.
      </Exercise>
    </>
  );
}

export function MamdaniSugenoLesson() {
  const pts: [number, number][] = [[1, 2], [5, 5], [8, 3], [9, 9]];
  const m = pts.map((x) => evaluateFis(tipper(), x).outputs[0].crisp);
  const s = pts.map((x) => evaluateFis(tipperSugeno(), x).outputs[0].crisp);
  const methods = ['centroid', 'bisector', 'mom', 'som', 'lom'] as const;
  const dz = methods.map((k) => {
    const f: Fis = { ...tipper(), defuzz: k };
    return { k, v: evaluateFis(f, [1, 2]).outputs[0].crisp };
  });
  const label = { centroid: 'Ağırlık merkezi', bisector: 'Açıortay', mom: 'Maksimumların ortalaması', som: 'En küçük maksimum', lom: 'En büyük maksimum' };
  return (
    <>
      <Steps>
        <li>Bulanık sistemler sayfasında <B>Bahşiş problemi</B> ve <B>Bahşiş (Sugeno)</B> kartlarıyla iki sistem oluşturun.</li>
        <li>Sugeno sisteminde <B>Değişkenler ve üyelik fonksiyonları</B>: çıkış terimleri birer sabit sayıdır (az = 5, orta = 15, cömert = 25).</li>
        <li>Her iki sistemde <B>Çıkarım ve sonuç</B> sekmesinde aynı girişleri deneyin.</li>
        <li>Mamdani sisteminde <B>Durulaştırma</B> seçeneğini değiştirip sonucu izleyin.</li>
      </Steps>
      <Expect>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Servis, yemek</th><th>Mamdani (ağırlık merkezi)</th><th>Sugeno (ağırlıklı ortalama)</th></tr></thead>
            <tbody>{pts.map((x, k) => <tr key={k}><td>{x[0]}, {x[1]}</td><td>%{fmtNum(m[k], 3)}</td><td>%{fmtNum(s[k], 3)}</td></tr>)}</tbody>
          </table>
        </div>
        <p>Servis 1, yemek 2 için durulaştırma yöntemleri: {dz.map((x) => `${label[x.k]} %${fmtNum(x.v, 2)}`).join(' · ')}.</p>
      </Expect>
      <Concept title="Hangisi ne zaman?">
        Mamdani çıkışı bulanık küme olduğundan yorumlanabilir ve uzman bilgisine yakındır; durulaştırma hesap yükü getirir. Sugeno çıkışı sayı/doğrusal
        fonksiyondur; hızlıdır, kontrol ve optimizasyon için uygundur, ANFIS gibi öğrenen sistemlerin temelidir.
      </Concept>
      <Exercise q="Mamdani'de ağırlık merkezi ile en büyük maksimum (LOM) neden bu kadar farklı?">
        LOM yalnız en yüksek üyelik düzeyinin sağ ucuna bakar; ağırlık merkezi tüm kümenin dengesini alır. Aynı kural tabanı, durulaştırma yöntemine göre farklı
        karar üretebilir; ders/rapor için hangi yöntemin kullanıldığı mutlaka belirtilmelidir.
      </Exercise>
    </>
  );
}

export function BuildFisLesson() {
  const ac = airConditioner();
  const at = (t: number, h: number, f = ac) => evaluateFis(f, [t, h]).outputs[0].crisp;
  const missing: Fis = { ...ac, rules: ac.rules.filter((_, k) => k !== 4) }; // ılık + orta → orta kuralı silinmiş
  // Simetrik olmayan bir nokta: nem "orta" ile "yüksek" arasında (24 °C, %60)
  const probe: [number, number] = [24, 60];
  const fired = (f: Fis) => evaluateFis(f, probe).firing.filter((x) => x.strength > 0.05).length;
  const withRule = at(probe[0], probe[1]);
  const without = at(probe[0], probe[1], missing);
  return (
    <>
      <Steps>
        <li>Bulanık sistemler sayfasında <B>Klima kontrolü</B> kartına tıklayın: girişler sıcaklık (°C) ve nem (%), çıkış fan hızı (%).</li>
        <li><B>Değişkenler ve üyelik fonksiyonları</B>: her girişte 3 terim; nemde z, Gauss ve s eğrileri kullanılmıştır.</li>
        <li><B>Kural tabanı</B>: 3 × 3 = 9 kural tablo gibidir (soğuk–düşük → yavaş … sıcak–yüksek → hızlı).</li>
        <li><B>Çıkarım ve sonuç</B> sekmesinde kontrol yüzeyini (iki giriş → fan hızı) inceleyin.</li>
        <li>Şimdi 5. kuralı (ılık VE orta → orta) silin ve yüzeye tekrar bakın.</li>
      </Steps>
      <Expect>
        <ul>
          <li>Sıcaklık 30 °C, nem %70 → fan <b>%{fmtNum(at(30, 70), 1)}</b>; 18 °C, %30 → %{fmtNum(at(18, 30), 1)}; 24 °C, %50 → %{fmtNum(at(24, 50), 1)}.</li>
          <li>
            24 °C, %60 nemde fan %{fmtNum(withRule, 1)}; 5. kural silinince %{fmtNum(without, 1)} olur ({without >= withRule ? '+' : '−'}{fmtNum(Math.abs(without - withRule), 1)} puan) ve
            belirgin ateşlenen kural sayısı {fired(ac)}'den {fired(missing)}'e iner: "orta" sonucu ortadan kalktığı için çıkış komşu kuralların sonucuna kayar.
            Yüzeyde bu bölge bir basamak gibi görünür. (24 °C, %50'de etki görünmez: kalan "düşük" ve "yüksek" nem kuralları simetrik olarak birbirini dengeler.)
          </li>
        </ul>
      </Expect>
      <Concept title="Kural tabanının tamlığı">
        Giriş uzayının her bölgesinde en az bir kural yeterli güçle ateşlenmelidir. Kontrol yüzeyindeki ani sıçrama ve çukurlar eksik veya çelişkili kuralları
        gösterir; tasarımda önce terimler, sonra tablo şeklinde kurallar, en sonda yüzey kontrolü yapılır.
      </Concept>
      <Exercise q="Kendi sisteminizi kurun: 'Basit sistem' kartıyla başlayıp girişi 'sınav notu' (0–100), çıkışı 'harf notu katsayısı' (0–4) yapın.">
        Terimleri (düşük, orta, yüksek) evrene göre yeniden yerleştirin, 3 kuralı uyarlayın ve giriş–çıkış eğrisinin tekdüze arttığını kontrol edin. Eğri bir yerde
        düşüyorsa terimler arasında boşluk (örtüşmeyen bölge) vardır.
      </Exercise>
    </>
  );
}

export function AttractivenessLesson({ d }: { d: Defaults }) {
  const v = useMemo(() => {
    const p = newProject(d, 'makine');
    const a = analyzeProject(p);
    const irr = (p.economy.marrBasis === 'reel' ? a.projectMetrics.irrReal.value : a.projectMetrics.irrNominal.value) ?? 0;
    const spread = (irr - p.economy.marr) * 100;
    const pb = (a.projectMetrics.paybackDiscounted ?? p.life * 1.2) / p.life;
    const risk = 10;
    const out = evaluateFis(investmentAttractiveness(), [spread, risk, pb]).outputs[0].crisp;
    const out2 = evaluateFis(investmentAttractiveness(), [spread, 30, pb]).outputs[0].crisp;
    return { spread, pb, risk, out, out2 };
  }, [d]);
  return (
    <>
      <Steps>
        <li>Önce Mühendislik Ekonomisi'nde CNC örneğini açın ve sonuçta reel IRR, MARR ve iskontolu geri ödeme süresini not edin (1. ders).</li>
        <li>İsterseniz Simülasyon ve Risk → Monte Carlo ile zarar olasılığını bulun (ör. %10).</li>
        <li>Bulanık sistemler sayfasında <B>Yatırım çekiciliği</B> kartına tıklayın: girişler IRR − MARR (puan), zarar olasılığı (%), geri ödeme / ömür.</li>
        <li><B>Çıkarım ve sonuç</B> sekmesinde bu üç değeri girin; çekicilik puanını (0–10) ve hangi kuralların ateşlendiğini okuyun.</li>
      </Steps>
      <Expect>
        CNC örneği: IRR − MARR ≈ <b>{fmtNum(v.spread, 2)} puan</b>, geri ödeme / ömür ≈ {fmtNum(v.pb, 2)}, zarar olasılığı %{v.risk} → çekicilik <b>{fmtNum(v.out, 2)} / 10</b>.
        Zarar olasılığı %30 olsaydı {fmtNum(v.out2, 2)} / 10.
      </Expect>
      <Concept title="Sayısal analiz + uzman bilgisi">
        NPV/IRR tek bir sayı verir; uzmanlar ise "getiri yüksek ama risk orta ve geri ödeme uzunsa kabul edilebilir" gibi sözel kurallarla karar verir. Bulanık
        sistem bu kuralları ekonomik çıktılara uygulayarak karşılaştırılabilir bir puan üretir. Kurallar kurumun risk tutumuna göre değiştirilmelidir.
      </Concept>
      <Exercise q="Kural tabanına 'EĞER geri ödeme uzun VE zarar olasılığı orta İSE zayıf' kuralını eklerseniz CNC puanı değişir mi?">
        Geri ödeme / ömür {fmtNum(v.pb, 2)} ise "uzun" üyeliği {v.pb >= 0.7 ? 'tam' : v.pb > 0.4 ? 'kısmi' : 'sıfır'}; zarar olasılığı %10'da "orta" üyeliği düşük olduğundan
        kural zayıf ateşlenir ve puan biraz düşer. Sonucu Çıkarım sekmesinde doğrulayın.
      </Exercise>
    </>
  );
}
