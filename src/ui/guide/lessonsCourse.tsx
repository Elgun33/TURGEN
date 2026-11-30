/**
 * Ders örnekleri (Lojistik Modelleme ve Simülasyon, 5. hafta — elle benzetim): süpermarket, benzin istasyonu,
 * gazete satıcısı. Beklenen değerler, slayttaki rassal sayılarla kurulan modeller çalıştırılarak o anda hesaplanır.
 */
import { useMemo } from 'react';
import { gasStation, GAS_ARRIVAL_RN, GAS_FILL_RN, newsvendor, runReplication, supermarket } from '../../engine/des';
import { fmtNum, fmtPct } from '../format';
import { B, Concept, Exercise, Expect, Steps } from './parts';
import { GasBuild, MarketBuild, NewsBuild } from './lessonsBuild';

export function MarketLesson() {
  const r = useMemo(() => runReplication(supermarket(true), 0).result, []);
  return (
    <>
      <p>
        Slayttaki problem: 15 müşteri; %60 bayan/aile N(35, 7), %40 bay N(25, 4) dakika alışveriş yapar; ödemeyi U(3, 7) dakikada
        iki kasadan birinde yapar; kasa seçerken sırası en kısa olanı, eşitse rastgele birini seçer.
      </p>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Slayttaki çözüm adımı</th><th>Programdaki modül</th></tr></thead>
          <tbody>
            <tr><td>Müşteri gelişleri</td><td>Create "Müşteri gelişi" (en fazla 15 varış)</td></tr>
            <tr><td>Müşteri tipi %60 / %40</td><td>Assign: <code>Tip = DISC(0.6,1, 1.0,2)</code></td></tr>
            <tr><td>Alışveriş süresi</td><td>Assign: <code>(Tip==1)*NORM(35,7) + (Tip==2)*NORM(25,4)</code></td></tr>
            <tr><td>Alışveriş sahası (kuyruk yok, sıra değişebilir)</td><td>Process "Alışveriş", eylem <b>Delay</b> — kaynak yok</td></tr>
            <tr><td>En kısa sıradaki kasa</td><td>Decide: <code>NQ(Kasa 1.Queue)+NR(Kasa 1)</code> ile Kasa 2'yi karşılaştır</td></tr>
            <tr><td>Eşitse rastgele</td><td>Assign <code>U = UNIF(0,1)</code> + Decide <code>U &lt; 0.5</code> → Kasa 1</td></tr>
            <tr><td>Kasada ödeme U(3, 7)</td><td>İki Process (Seize–Delay–Release), kaynak Kasa 1 / Kasa 2</td></tr>
          </tbody>
        </table>
      </div>
      <Steps>
        <li><B>▶ Süpermarket (ders örneği)</B> modeli açılır. Akış şemasında yukarıdaki modülleri tek tek seçip ayarlarını inceleyin.</li>
        <li>Bu sürümde rastgele sayı üretmek yerine slayttaki rassal sayılar kullanılır: Assign'larda <code>(N==1)*2.62 + (N==2)*1.41 + …</code> gibi ifadeler N. müşterinin slayttaki değerini seçer.</li>
        <li><B>▶ Çalıştır</B>; raporda <B>Kasa 1.Queue</B>, <B>Kasa 2.Queue</B> ve kaynak kullanım oranlarını slayttaki 19–20. tablolarla karşılaştırın.</li>
        <li>Sonra <B>Süpermarket (iki kasa)</B> modelini açın: aynı sistem gerçek dağılımlarla, 30 tekrarla çalışır.</li>
      </Steps>
      <Expect>
        <ul>
          <li>Kasa 1 {r.resources['Kasa 1'].numberSeized}, Kasa 2 {r.resources['Kasa 2'].numberSeized} müşteriye hizmet verir; son müşteri <b>{fmtNum(r.endTime, 2)}</b>. dakikada çıkar (slayt: 104,86).</li>
          <li>Yalnız 1 numaralı müşteri Kasa 1'de bekler: en uzun bekleme <b>{fmtNum(r.queues['Kasa 1.Queue'].waitMax, 2)} dk</b> (38,07 − 34,90).</li>
          <li>Kasa kullanım oranları: Kasa 1 {fmtPct(r.resources['Kasa 1'].utilization)}, Kasa 2 {fmtPct(r.resources['Kasa 2'].utilization)}; markette ortalama {fmtNum(r.tallies['Markette geçen süre'].mean, 2)} dk.</li>
        </ul>
        <p className="muted small">Slayt değerleri iki ondalığa yuvarlar (ör. ödeme 3 + 4 × 0,101 = 3,404 → 3,4); bu yüzden son ondalıkta fark olabilir.</p>
      </Expect>
      <MarketBuild />
      <Concept title="Elle benzetimden programa">
        Elle benzetimde her müşteri için tabloda bir satır açılır; programda her müşteri bir <i>varlıktır</i> ve tablo yerine olay takvimi tutulur.
        Aynı rassal sayılar verilirse sonuç da aynıdır — bu, modelin doğru kurulduğunu göstermenin (doğrulama, <i>verification</i>) en basit yoludur.
      </Concept>
      <Exercise q="Kasa seçimini 'kuyrukta bekleyen sayısı' (NR olmadan) olarak değiştirirseniz ne olur?">
        2 numaralı müşteri geldiğinde iki kasanın kuyruğu da boştur (Kasa 1'de 4 numaralı hizmet alıyor) → eşitlik sayılır ve rastgele sayı kullanılır;
        seçimler ve sonraki rassal sayılar kayar, sonuç slayttan ayrılır. Slayttaki seçimler, hizmet alanların da sayıldığını gösterir.
      </Exercise>
    </>
  );
}

export function GasLesson() {
  const r = useMemo(() => runReplication(gasStation(true), 0).result, []);
  const two = useMemo(() => {
    const m = gasStation(true);
    return runReplication({ ...m, resources: m.resources.map((x) => ({ ...x, capacity: 2 })) }, 0).result;
  }, []);
  const gap = (u: number) => 1 + Number(u > 0.3) + Number(u > 0.7) + Number(u > 0.9);
  const fill = (u: number) => 2 + Number(u > 0.4) + Number(u > 0.7) + Number(u > 0.9);
  return (
    <>
      <p>
        Slayttaki problem: tek pompalı istasyon; gelişler arası süre 1, 2, 3, 4 dk (olasılık 0,30 / 0,40 / 0,20 / 0,10), dolum 2, 3, 4, 5 dk
        (0,40 / 0,30 / 0,20 / 0,10). Benzetim 11:00'de başlar; 10 müşteri için verilen rassal sayılarla elle benzetim.
      </p>
      <Steps>
        <li><B>▶ Benzin istasyonu (ders örneği)</B> modelini açın: Create → Assign (dolum süresi) → Process (Pompa) → Dispose.</li>
        <li>Rassal sayı → değer dönüşümü (ters dönüşüm) ifadelerle yapılır: geliş aralığı <code>1 + (R&gt;0.30) + (R&gt;0.70) + (R&gt;0.90)</code>, dolum <code>2 + (R&gt;0.40) + (R&gt;0.70) + (R&gt;0.90)</code>.
          Dağılımlı sürümde aynı şey <code>DISC(0.30,1, 0.70,2, 0.90,3, 1.0,4)</code> ile yazılır.</li>
        <li><B>▶ Çalıştır</B>; raporda <B>Pompa.Queue</B> bekleme süresi, bekleyen sayısı ve <B>Pompa</B> kullanım oranını okuyun.</li>
        <li><B>Akış şeması</B> → <B>▶ Animasyon</B> ile pompa önündeki kuyruğu izleyin.</li>
      </Steps>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Müşteri</th>{GAS_ARRIVAL_RN.map((_, k) => <th key={k}>{k + 1}</th>)}</tr></thead>
          <tbody>
            <tr><td>Geliş RS → aralık (dk)</td>{GAS_ARRIVAL_RN.map((u, k) => <td key={k}>{fmtNum(u, 2)} → {gap(u)}</td>)}</tr>
            <tr><td>Dolum RS → süre (dk)</td>{GAS_FILL_RN.map((u, k) => <td key={k}>{fmtNum(u, 2)} → {fill(u)}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <Expect>
        <ul>
          <li>Bir müşterinin kuyrukta ortalama bekleme süresi: <b>{fmtNum(r.queues['Pompa.Queue'].waitTime, 2)} dk</b> (toplam 12 dk / 10 müşteri).</li>
          <li>Ortalama dolum süresi: <b>{fmtNum(r.entities['Araç'].times.VA, 2)} dk</b>; sistemde ortalama {fmtNum(r.entities['Araç'].totalTime, 2)} dk.</li>
          <li>Kuyrukta ortalama araç sayısı: <b>{fmtNum(r.queues['Pompa.Queue'].numberWaiting, 3)}</b> (12 / 29); pompa kullanımı <b>{fmtPct(r.resources['Pompa'].utilization)}</b> (27 / 29). Son araç 11:{String(Math.round(r.endTime)).padStart(2, '0')}'da çıkar.</li>
        </ul>
        <p className="muted small">
          Varsayım: ilk rassal sayı (0,25) ilk müşterinin 11:00'den sonraki geliş aralığıdır (ilk araç 11:01'de gelir). Dersinizde ilk müşteri 11:00'de
          kabul ediliyorsa tüm geliş zamanları 1 dk öne kayar ve kuyruk değerleri biraz değişir.
        </p>
      </Expect>
      <GasBuild />
      <Concept title="Ters dönüşüm yöntemi">
        Kesikli bir dağılımdan değer üretmek için birikimli olasılıklar (0,30 / 0,70 / 0,90 / 1,00) aralıklara bölünür; rassal sayı hangi aralığa düşerse
        o değer seçilir. Programdaki <code>DISC</code> fonksiyonu tam olarak bunu yapar.
      </Concept>
      <Exercise q="İstasyon sahibinin sorusu: ikinci pompa açılmalı mı? Aynı rassal sayılarla pompa kapasitesini 2 yaparsanız ne olur?">
        Kaynaklar sekmesinde Pompa kapasitesini 2 yapın: ortalama bekleme {fmtNum(two.queues['Pompa.Queue'].waitTime, 2)} dk'ya iner, pompa başına kullanım
        {' '}{fmtPct(two.resources['Pompa'].utilization)} olur. 10 müşterilik tek bir elle benzetimle karar verilmez: dağılımlı modeli <b>Senaryo karşılaştırma</b>'da
        kapasite 1 ve 2 ile, çok tekrarla karşılaştırın ve bekleme kazancını pompa maliyetiyle tartın.
      </Exercise>
    </>
  );
}

export function NewsLesson() {
  const r = useMemo(() => runReplication(newsvendor(true), 0).result, []);
  // Analitik beklenen günlük kâr (Q = 40…100)
  const exp = useMemo(() => {
    const pTip = [0.35, 0.45, 0.2];
    const pD = [[0.03, 0.05, 0.15, 0.2, 0.35, 0.15, 0.07], [0.1, 0.18, 0.4, 0.2, 0.08, 0.04, 0], [0.44, 0.22, 0.16, 0.12, 0.06, 0, 0]];
    const kar = (d: number, q: number) => 0.5 * Math.min(d, q) - 0.33 * q - 0.17 * Math.max(d - q, 0) + 0.05 * Math.max(q - d, 0);
    return [40, 50, 60, 70, 80, 90, 100].map((q) => ({ q, v: pTip.reduce((s, pt, t) => s + pt * pD[t].reduce((a, p, k) => a + p * kar(40 + 10 * k, q), 0), 0) }));
  }, []);
  const best = exp.reduce((a, b) => (b.v > a.v ? b : a));
  return (
    <>
      <p>
        Slayttaki problem: gazete 33 Kr'a alınır, 50 Kr'a satılır, artan ıskartaya 5 Kr'a gider; karşılanamayan talep için kayıp kâr 17 Kr. Haber günü iyi / orta / kötü
        (0,35 / 0,45 / 0,20), talep dağılımı güne göre değişir. 70 gazete alma politikası 20 gün için benzetilir.
      </p>
      <Steps>
        <li><B>▶ Gazete satıcısı (ders örneği)</B> modelini açın. Bu bir kuyruk sistemi değil, <i>Monte Carlo</i> benzetimidir: her gün tek bir varlık olarak gelir, Assign'da hesaplanır, Record'larda kaydedilir.</li>
        <li><B>Haber günü, talep ve kâr</B> (Assign) modülüne bakın: tip <code>1 + (TipRD&gt;35) + (TipRD&gt;80)</code>, talep birikimli olasılık tablosuyla, kâr
          <code> 0.50·Satış − 0.33·Q − 0.17·(Talep − Q)⁺ + 0.05·(Q − Talep)⁺</code>.</li>
        <li><B>Değişkenler ve iş sıraları</B> sekmesinde <B>Q</B> = 70 alınan gazete sayısıdır.</li>
        <li><B>▶ Çalıştır</B>; raporun <B>Kullanıcı tanımlı</B> bölümünde toplam kâr, kayıp kâr ve ıskarta gelirini slayttaki 25. tabloyla karşılaştırın.</li>
      </Steps>
      <Expect>
        <ul>
          <li>20 günlük toplam kâr <b>{fmtNum(r.counters['Toplam kâr (TL)'], 2)} TL</b> (slayt: 174,90 TL); günlük ortalama {fmtNum(r.tallies['Günlük kâr (TL)'].mean, 3)} TL.</li>
          <li>Aşırı talepten kayıp kâr {fmtNum(r.counters['Aşırı talepten kayıp kâr (TL)'], 2)} TL, ıskartadan gelir {fmtNum(r.counters['Iskartadan gelir (TL)'], 2)} TL.</li>
          <li>En kötü gün {fmtNum(r.tallies['Günlük kâr (TL)'].min, 2)} TL, en iyi gün {fmtNum(r.tallies['Günlük kâr (TL)'].max, 2)} TL.</li>
        </ul>
      </Expect>
      <NewsBuild />
      <Concept title="Asıl soru: kaç gazete?">
        20 günlük tek bir benzetim yalnız 70 gazete politikasını ve tek bir rastlantı dizisini gösterir. Kararı vermek için farklı Q değerleri çok sayıda günle
        karşılaştırılmalıdır. <B>Gazete satıcısı (kaç gazete?)</B> modelini açıp <B>Optimizasyon</B> sekmesinde Q değişkenini 40–100, adım 10 seçin; amaç
        "Günlük kâr (TL) · Ortalama"yı en büyüklemek.
      </Concept>
      <Exercise q="Hangi Q en yüksek beklenen günlük kârı verir?">
        Dağılımlardan doğrudan hesaplanan beklenen günlük kâr: {exp.map((x) => `Q = ${x.q}: ${fmtNum(x.v, 3)} TL`).join(' · ')}. En iyisi <b>Q = {best.q}</b>
        {' '}({fmtNum(best.v, 3)} TL/gün). Optimizasyon sonucu benzetim gürültüsü içinde bununla uyuşmalıdır; yakın Q değerleri için "fark anlamlı değil" çıkabilir.
      </Exercise>
    </>
  );
}
