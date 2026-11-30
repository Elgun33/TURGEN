/**
 * Eğitim: modüllerin örnekler üzerinden adım adım kullanımı.
 * "Ne görmelisiniz" değerleri elle yazılmaz; hesap motoru o anda hesaplar (programla kılavuz çelişmez).
 */
import { ReactNode, useMemo, useState } from 'react';
import { analyzeProject, defaultIncentives, Project } from '../../engine';
import { mmc, runSimulation, SIM_TEMPLATES } from '../../engine/des';
import { evaluateFis, tipper } from '../../engine/fuzzy';
import { computeStocks, parseTransactions } from '../../engine/portfolio';
import { Callout, PageHead } from '../components';
import { fmtNum, fmtPct, fmtTL } from '../format';
import { Defaults, newProject, TemplateKey } from '../store';
import { AttractivenessLesson, BondLesson, BuildFisLesson, CompareLesson, DepositLesson, MamdaniSugenoLesson, RiskLesson, SetsLesson } from './lessonsMore';
import { B, Concept, Exercise, Expect, Steps } from './parts';
import { GasLesson, MarketLesson, NewsLesson } from './lessonsCourse';
import { RngLesson } from './lessonsRng';

export type GuideAction =
  | { kind: 'proje'; tpl: TemplateKey; patch?: Partial<Project> }
  | { kind: 'sim'; key: string }
  | { kind: 'git'; module: 'ekonomi' | 'simulasyon' | 'portfoy' | 'bulanik' | 'arsiv' | 'ayarlar' | 'dogrulama'; page?: string };

interface Lesson {
  id: string;
  module: string;
  title: string;
  level: 'Başlangıç' | 'Orta' | 'İleri';
  minutes: number;
  goal: string;
  open?: { label: string; action: GuideAction }[];
  body: (ctx: Ctx) => ReactNode;
}

interface Ctx { defaults: Defaults; act: (a: GuideAction) => void }

/* ───────── Canlı hesaplanan örnek değerler ───────── */

function useCnc(d: Defaults, patch?: (p: Project) => Project) {
  return useMemo(() => {
    const p0 = newProject(d, 'makine');
    const p = patch ? patch(p0) : p0;
    return { p, a: analyzeProject(p) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);
}

const SAMPLE_CSV = `Tarih;Hisse;Tür;Adet;Fiyat;Masraf;USD
15.01.2025;THYAO;Alış;100;300;60;35,5
10.03.2025;THYAO;Alış;50;280;28;36,5
01.04.2025;ASELS;Alış;200;70;28;37
02.06.2025;THYAO;Temettü;0;850;0
15.07.2025;ASELS;Satış;100;120;24;40`;

/* ───────── Dersler ───────── */

const LESSONS: Lesson[] = [
  /* ── 1. Mühendislik ekonomisi ── */
  {
    id: 'eko-ilk', module: 'Mühendislik Ekonomisi', title: 'İlk yatırım analizi: CNC tezgâhı', level: 'Başlangıç', minutes: 15,
    goal: 'Bir makine yatırımının fizibl olup olmadığına NPV, IRR ve geri ödeme süresiyle karar vermek; reel ve nominal değerleri ayırt etmek.',
    open: [{ label: 'CNC örneğini aç', action: { kind: 'proje', tpl: 'makine' } }],
    body: ({ defaults }) => <CncLesson d={defaults} />,
  },
  {
    id: 'eko-vergi', module: 'Mühendislik Ekonomisi', title: 'Vergi, amortisman ve enflasyonun vergi kalkanına etkisi', level: 'Orta', minutes: 15,
    goal: 'Vergi sonrası analizi yapmak; amortisman yönteminin ve endekslemenin NPV\'ye etkisini görmek.',
    open: [{ label: 'CNC örneğini aç', action: { kind: 'proje', tpl: 'makine' } }],
    body: ({ defaults }) => <TaxLesson d={defaults} />,
  },
  {
    id: 'eko-kredi', module: 'Mühendislik Ekonomisi', title: 'Kredili yatırım ve özkaynak bakışı (TL ve dövizli kredi)', level: 'Orta', minutes: 20,
    goal: 'Krediyle finansmanın özkaynak getirisine etkisini ölçmek; dövizli kredinin TL maliyetini ve kur riskini görmek.',
    open: [{ label: 'CNC örneğini aç', action: { kind: 'proje', tpl: 'makine' } }],
    body: () => (
      <>
        <Steps>
          <li>CNC projesinde <B>6 Finansman</B> adımına gidin. Örnekte 3.000.000 ₺ kredi zaten tanımlıdır; <B>Bu yatırımda kredi kullanılacak</B> kutusunu işaretleyin.</li>
          <li>Sağdaki <B>Anlık sonuç</B> panelinde <B>Özkaynak NPV</B> belirir. <B>7 Sonuç ve rapor</B> adımında üstteki <B>Özkaynak (kredili)</B> düğmesine basın.</li>
          <li>Tabloda <B>Kredi akışı</B>, <B>Faiz + masraf gideri</B> sütunlarını inceleyin: faiz vergi matrahından düşülür (faizin vergi kalkanı).</li>
          <li>Şimdi <B>Kredinin para birimi</B> alanını <B>ABD doları (USD)</B> yapın, kredi tutarını 70.000, faizi <B>yıllık efektif %8</B> girin.</li>
          <li>Sonuç sayfasında <B>Kredinin TL efektif maliyeti</B> kutusunu ve tablodaki <B>Kur farkı gideri</B> sütununu bulun.</li>
        </Steps>
        <Expect>
          <ul>
            <li>Kredi faizi projenin getirisinden düşükse özkaynak NPV'si proje NPV'sinden yüksektir (finansal kaldıraç); tersi de mümkündür.</li>
            <li>Dövizli kredide TL maliyeti ≈ (1 + döviz faizi) × (1 + kur artışı) − 1'dir; kur farkı her yıl sonu gider yazılır.</li>
          </ul>
        </Expect>
        <Concept title="Proje bakışı ve özkaynak bakışı">
          Proje bakışı yatırımın kendisinin iyi olup olmadığını, özkaynak bakışı kredi ödendikten sonra ortağın cebine ne kaldığını gösterir.
          Kötü bir proje ucuz krediyle iyi görünebilir; karar önce proje bakışıyla verilmelidir.
        </Concept>
        <Exercise q="Ekonomik ortam → Döviz bölümünde USD kur artışını her yıl %10 artırırsanız özkaynak NPV'si ne yöne değişir?">
          Kur farkı ve TL taksitler büyür; vergi kalkanı bir kısmını telafi etse de özkaynak NPV'si düşer. Bu, dövizli borcun kur riskidir.
          Riski ölçmek için Simülasyon ve Risk → Duyarlılık analizini kullanın.
        </Exercise>
      </>
    ),
  },
  {
    id: 'eko-tesvik', module: 'Mühendislik Ekonomisi', title: 'Yatırım teşvikleri ve aylık nakit akışı', level: 'Orta', minutes: 15,
    goal: 'Teşvik belgesindeki desteklerin değerini NPV ile ölçmek; yıl içi zamanlamanın ve finansman ihtiyacının etkisini görmek.',
    open: [{ label: 'CNC örneğini aç', action: { kind: 'proje', tpl: 'makine' } }],
    body: ({ defaults }) => <IncentiveLesson d={defaults} />,
  },
  {
    id: 'eko-karar', module: 'Mühendislik Ekonomisi', title: 'Karşılaştırma, kirala-al, değiştirme, başabaş', level: 'Orta', minutes: 25,
    goal: 'Birden fazla seçenek arasında doğru karar araçlarını seçmek.',
    open: [
      { label: 'Karşılaştırma', action: { kind: 'git', module: 'ekonomi', page: 'karsilastirma' } },
      { label: 'Kirala mı, al mı?', action: { kind: 'git', module: 'ekonomi', page: 'kirala-al' } },
      { label: 'Değiştirme', action: { kind: 'git', module: 'ekonomi', page: 'degistirme' } },
      { label: 'Başabaş', action: { kind: 'git', module: 'ekonomi', page: 'basabas' } },
    ],
    body: () => (
      <>
        <Steps>
          <li><B>Karşılaştırma</B>: önce Yatırım analizi'nde iki proje oluşturun (ör. "Makine / ekipman alımı" ve kopyası; kopyada yatırımı ve geliri değiştirin). Karşılaştırma sekmesinde ikisini seçin; ömürler farklıysa program yıllık eşdeğer (EAW) ve EKOK ufku ile artımsal analiz yapar.</li>
          <li><B>Kirala mı, al mı?</B>: satın alma bedeli, kira, vergi ve kredi bilgilerini girin; iki seçeneğin vergi sonrası bugünkü maliyetleri ve başabaş kira gösterilir.</li>
          <li><B>Değiştirme</B>: mevcut makinenin piyasa değeri ve artan işletme giderleri ile yeni makinenin ekonomik ömrünü karşılaştırır; "şimdi mi, kaç yıl sonra mı değiştirelim" sorusunu yanıtlar.</li>
          <li><B>Başabaş</B>: fiyat, değişken maliyet ve sabit maliyetle başabaş miktarını, güvenlik payını; alt bölümde "yap mı, satın al mı" kesişimini hesaplar.</li>
        </Steps>
        <Concept title="Hangi araç ne zaman?">
          <ul>
            <li>Tek proje, kabul/ret → Yatırım analizi (NPV ≥ 0).</li>
            <li>Birbirini dışlayan seçenekler → Karşılaştırma (en yüksek NPV / EAW; IRR ile değil, artımsal IRR ile).</li>
            <li>Bağımsız projeler, sınırlı bütçe → Bütçe kısıtlı seçim.</li>
            <li>Kamu projesi → Kamu projeleri (artımsal B/C).</li>
          </ul>
        </Concept>
        <Exercise q="İki seçenekten birinin IRR'si yüksek, diğerinin NPV'si yüksek. Hangisini seçersiniz?">
          NPV'si yüksek olanı (aynı MARR'da). IRR ölçek ve zamanlama farkını göstermez; doğru karar artımsal IRR ≥ MARR ile de aynı sonuca varır.
        </Exercise>
      </>
    ),
  },
  {
    id: 'eko-butce', module: 'Mühendislik Ekonomisi', title: 'Bütçe kısıtlı proje seçimi ve kamu projeleri', level: 'İleri', minutes: 20,
    goal: 'Sınırlı bütçede en yüksek toplam NPV\'yi veren proje kombinasyonunu bulmak; kamu projelerinde artımsal B/C uygulamak.',
    open: [
      { label: 'Bütçe kısıtlı seçim', action: { kind: 'git', module: 'ekonomi', page: 'butce' } },
      { label: 'Kamu projeleri', action: { kind: 'git', module: 'ekonomi', page: 'kamu' } },
    ],
    body: () => (
      <>
        <Steps>
          <li><B>Bütçe kısıtlı seçim</B> sayfası örnek 6 projeyle açılır. 10 Mn ₺ bütçede seçilen projeleri ve <B>Karlılık endeksi sıralamasıyla</B> kutusunu karşılaştırın.</li>
          <li><B>Bütçe dönemi sayısı</B>nı 2 yapın; CNC hattına 1. yıl harcaması 3.000.000, depo otomasyonuna 2.000.000 girin; <B>Bütçe: 1. yıl</B> = 3.000.000.</li>
          <li><B>Kamu projeleri</B> sayfasında örnek üç kavşak seçeneğini inceleyin: <B>Seçeneklerin değerlendirmesi</B> ve <B>Artımsal fayda–maliyet analizi</B> tablolarını okuyun.</li>
        </Steps>
        <Expect>
          <ul>
            <li>Tek dönemde seçim: CNC hattı + depo otomasyonu. İki dönemli bütçede ikinci yıl 5 Mn ₺ gerekeceği için seçim CNC + GES'e döner (toplam NPV 4.050.000 ₺).</li>
            <li>Kamu örneğinde B/C'si en yüksek seçenek (kavşak düzenlemesi) değil, artımsal analizle köprülü kavşak seçilir; bu, net bugünkü değeri en yüksek seçenektir.</li>
          </ul>
        </Expect>
        <Concept title="Neden karlılık endeksi sıralaması yetmez?">
          Endekse göre sırayla almak bütçeyi tam kullanamayabilir; dal-sınır yöntemi tüm kombinasyonları (sınırla budayarak) inceler ve kesin en iyiyi bulur.
        </Concept>
        <Exercise q="Kamu projelerinde 'Hiçbir şey yapmama' seçeneğini kapatırsanız ne değişir?">
          Artımsal analiz en ucuz seçenekten başlar; B/C &lt; 1 olsa bile bir seçenek yapılmak zorundadır (ör. yasal zorunluluk). Seçilen proje değişebilir.
        </Exercise>
      </>
    ),
  },

  /* ── 2. Simülasyon ── */
  {
    id: 'sim-ilk', module: 'Simülasyon ve Risk', title: 'İlk benzetim modeli: tek tezgâhlı atölye', level: 'Başlangıç', minutes: 20,
    goal: 'Arena mantığıyla Create → Process → Dispose modeli kurmak, çalıştırmak ve raporu (Category Overview) okumak.',
    open: [{ label: 'Tek tezgâhlı atölye modelini aç', action: { kind: 'sim', key: 'atolye' } }],
    body: () => (
      <>
        <Steps>
          <li>Açılan modelde akış şemasını inceleyin: <B>Parça gelişi</B> (Create, EXPO(5)) → <B>Delme tezgâhı</B> (Process, TRIA(1,3,6)) → <B>Parça çıkışı</B> (Dispose).</li>
          <li>Bir modüle tıklayın; sağdaki panelde özellikleri görünür. Create'te <B>Varışlar arası süre</B>nin yanındaki <B>ƒx</B> ile dağılım seçebilirsiniz.</li>
          <li><B>Çalıştırma ayarları</B> sekmesinde 10 tekrar × 480 dk olduğunu görün. <B>▶ Çalıştır</B>'a basın.</li>
          <li>Raporda <B>Kuyruk (Queue)</B> → Bekleme süresi ve <B>Kaynak</B> → Anlık kullanım oranı satırlarını bulun; her değerin yanındaki <B>yarı genişlik</B> %95 güven aralığıdır.</li>
          <li><B>Akış şeması</B> sekmesine dönüp <B>▶ Animasyon</B>'a basın; kuyruğun nasıl dalgalandığını izleyin.</li>
        </Steps>
        <Expect>
          <ul>
            <li>Tezgâh kullanım oranı yaklaşık ortalama işlem süresi / ortalama varış aralığı = (1+3+6)/3 / 5 ≈ %67 civarındadır.</li>
            <li>Tekrar sayısı arttıkça yarı genişlik küçülür (≈ 1/√n).</li>
          </ul>
        </Expect>
        <Concept title="Neden tekrar (replication)?">
          Benzetim çıktısı rastgeledir; tek bir çalıştırma tesadüfi olabilir. Bağımsız tekrarların ortalaması ve güven aralığı, sonucun ne kadar güvenilir olduğunu gösterir.
        </Concept>
        <Exercise q="Tekrar sayısını 10'dan 40'a çıkarın. Bekleme süresinin yarı genişliği yaklaşık ne olur?">
          Yaklaşık yarıya iner (√(40/10) = 2). Kesinliği iki katına çıkarmak için dört kat tekrar gerekir.
        </Exercise>
      </>
    ),
  },
  {
    id: 'sim-teori', module: 'Simülasyon ve Risk', title: 'Benzetimi kuyruk teorisiyle doğrulamak: banka (M/M/2)', level: 'Başlangıç', minutes: 15,
    goal: 'Kararlı durum benzetimini (ısınma süresiyle) analitik M/M/c sonucuyla karşılaştırmak.',
    open: [
      { label: 'Banka (M/M/2) modelini aç', action: { kind: 'sim', key: 'banka' } },
      { label: 'Kuyruk teorisi hesaplayıcısı', action: { kind: 'git', module: 'simulasyon', page: 'kuyruk' } },
    ],
    body: () => <BankLesson />,
  },
  {
    id: 'sim-akis', module: 'Simülasyon ve Risk', title: 'Karar, döngü ve istatistik toplama: kalite kontrol', level: 'Orta', minutes: 20,
    goal: 'Decide (olasılıkla dallanma), Assign (öznitelik), Record (çevrim süresi, sayaç) modüllerini kullanmak.',
    open: [{ label: 'Kalite kontrol modelini aç', action: { kind: 'sim', key: 'kalite' } }],
    body: () => (
      <>
        <Steps>
          <li><B>Varış zamanını kaydet</B> (Assign) modülünde <code>VarisZamani = TNOW</code> atamasını görün: her parça doğduğu anı taşır.</li>
          <li><B>Sağlam mı?</B> (Decide) %90 ile sevkiyata, %10 ile yeniden işlemeye gider; yeniden işlenen parça tekrar muayeneye döner (döngü).</li>
          <li><B>Sağlam parça çevrim süresi</B> (Record, zaman aralığı) <code>TNOW − VarisZamani</code> değerini kaydeder. Çalıştırın; raporun <B>Kullanıcı tanımlı</B> bölümünde <B>Çevrim süresi</B> ve <B>Yeniden işlenen</B> sayacını bulun.</li>
        </Steps>
        <Expect>Yeniden işlenen sayısı, sevk edilenlerin yaklaşık %11'i kadardır (1/0,9 − 1: bir parça birden çok kez dönebilir).</Expect>
        <Exercise q="Muayene hatası %10'dan %20'ye çıkarsa (Decide %80) hangi kaynak darboğaz olur?">
          Muayene hem yeni hem dönen parçaları işler; kullanım oranı belirgin artar. Rapordaki Anlık kullanım oranı ve kuyruk beklemesinden görülür.
        </Exercise>
      </>
    ),
  },
  {
    id: 'ders-rassal', module: 'Simülasyon ve Risk', title: 'Rassal sayı ve rassal değer üretimi', level: 'Başlangıç', minutes: 20,
    goal: 'Doğrusal eşlik üreteciyle rassal sayı üretmek, düzgünlük ve bağımsızlık testlerini yorumlamak, ters dönüşümle dağılımdan değer elde etmek ve bunları modelde kullanmak.',
    open: [{ label: 'Rassal sayı üretimi', action: { kind: 'git', module: 'simulasyon', page: 'rassal' } }],
    body: () => <RngLesson />,
  },
  {
    id: 'ders-market', module: 'Simülasyon ve Risk', title: 'Ders örneği: süpermarket (iki kasa, elle benzetim)', level: 'Orta', minutes: 20,
    goal: 'Lojistik Modelleme ve Simülasyon 5. hafta süpermarket örneğini programda kurmak ve slayttaki rassal sayılarla elle çözümün aynısını elde etmek.',
    open: [
      { label: 'Süpermarket (ders örneği)', action: { kind: 'sim', key: 'market-ders' } },
      { label: 'Süpermarket (dağılımlarla)', action: { kind: 'sim', key: 'market' } },
    ],
    body: () => <MarketLesson />,
  },
  {
    id: 'ders-benzin', module: 'Simülasyon ve Risk', title: 'Ders örneği: benzin istasyonu (tek pompa)', level: 'Başlangıç', minutes: 15,
    goal: 'Kesikli dağılımlardan ters dönüşümle değer üretmek; 10 müşterilik elle benzetimi programla yapıp ikinci pompa kararına zemin hazırlamak.',
    open: [
      { label: 'Benzin istasyonu (ders örneği)', action: { kind: 'sim', key: 'benzin-ders' } },
      { label: 'Benzin istasyonu (dağılımlarla)', action: { kind: 'sim', key: 'benzin' } },
    ],
    body: () => <GasLesson />,
  },
  {
    id: 'ders-gazete', module: 'Simülasyon ve Risk', title: 'Ders örneği: gazete satıcısı (Monte Carlo)', level: 'Orta', minutes: 20,
    goal: 'Gazete satıcısı problemini benzetim modeli olarak kurmak, slayttaki 20 günlük sonucu (174,90 TL) elde etmek ve en iyi sipariş miktarını bulmak.',
    open: [
      { label: 'Gazete satıcısı (ders örneği)', action: { kind: 'sim', key: 'gazete-ders' } },
      { label: 'Gazete satıcısı (kaç gazete?)', action: { kind: 'sim', key: 'gazete' } },
      { label: 'Optimizasyon', action: { kind: 'git', module: 'simulasyon', page: 'optimizasyon' } },
    ],
    body: () => <NewsLesson />,
  },  {
    id: 'sim-ileri', module: 'Simülasyon ve Risk', title: 'Vardiya, arıza, gruplama, iş sırası ve sinyal', level: 'İleri', minutes: 30,
    goal: 'Gerçekçi üretim sistemlerinde kullanılan Arena yapılarını tanımak.',
    open: [
      { label: 'Paketleme hattı', action: { kind: 'sim', key: 'paketleme' } },
      { label: 'İş sıralı atölye', action: { kind: 'sim', key: 'is-sirasi' } },
      { label: 'Eşleştirme ve sinyal', action: { kind: 'sim', key: 'sinyal' } },
      { label: 'Banka şubesi (gün içi)', action: { kind: 'sim', key: 'banka-gun' } },
    ],
    body: () => (
      <>
        <Steps>
          <li><B>Paketleme hattı</B>: <B>Kaynaklar ve çizelgeler</B> sekmesinde operatörün vardiya çizelgesini (240 dk çalış, 60 dk mola…) ve dolum makinesinin arıza tanımını görün. Batch 6 ürünü koliye toplar, Separate yeniden ayırır.</li>
          <li><B>İş sıralı atölye</B>: Station ve Route modülleri; <B>Değişkenler ve iş sıraları</B> sekmesinde her parça tipinin hücre sırası ve adım başına işlem süresi. Raporda <B>Taşıma süresi</B> ayrıca görünür.</li>
          <li><B>Eşleştirme ve sinyal</B>: Match gövde ile kapağı eşleştirir; her 5 üründe Signal, Hold'da bekleyen forklifti çağırır.</li>
          <li><B>Banka şubesi</B>: Create'te <B>Zamana bağlı varış hızı</B>; çizelgede saatlik müşteri sayıları. Kuyruk uzunluğu grafiğinde öğle yoğunluğunu görün.</li>
        </Steps>
        <Concept title="Anlık ve planlı kullanım">
          Vardiyalı kaynakta <i>anlık kullanım</i> yalnız kaynağın açık olduğu süreye, <i>planlı kullanım</i> ortalama kapasiteye göre hesaplanır (Arena ile aynı).
        </Concept>
        <Exercise q="Banka şubesinde öğle saatindeki varış hızını 60'tan 80'e çıkarırsanız 4 veznedar yeter mi?">
          Saatte 80 müşteri × 5 dk = 400 dk iş/saat &gt; 4 × 60 = 240 dk kapasite: o saatte kuyruk hızla büyür. Optimizasyon dersinde veznedar sayısını otomatik bulun.
        </Exercise>
      </>
    ),
  },
  {
    id: 'sim-analiz', module: 'Simülasyon ve Risk', title: 'Girdi analizi, senaryo karşılaştırma ve optimizasyon', level: 'İleri', minutes: 30,
    goal: 'Veriden dağılım uydurmak, senaryoları istatistiksel olarak karşılaştırmak ve en iyi kapasiteyi otomatik bulmak.',
    open: [
      { label: 'Girdi analizi', action: { kind: 'git', module: 'simulasyon', page: 'girdi-analizi' } },
      { label: 'Senaryo karşılaştırma', action: { kind: 'git', module: 'simulasyon', page: 'surec-analizi' } },
      { label: 'Optimizasyon', action: { kind: 'git', module: 'simulasyon', page: 'optimizasyon' } },
    ],
    body: () => <OptLesson />,
  },
  {
    id: 'sim-risk', module: 'Simülasyon ve Risk', title: 'Yatırım riski: duyarlılık, senaryo, Monte Carlo', level: 'Orta', minutes: 20,
    goal: 'Bir yatırımın NPV\'sinin belirsiz girdilere ne kadar duyarlı olduğunu ve zarar etme olasılığını ölçmek.',
    open: [
      { label: 'Duyarlılık', action: { kind: 'git', module: 'simulasyon', page: 'duyarlilik' } },
      { label: 'Monte Carlo', action: { kind: 'git', module: 'simulasyon', page: 'montecarlo' } },
    ],
    body: () => (
      <>
        <Steps>
          <li>Önce Yatırım analizi'nde CNC projesini oluşturun (1. derse bakın).</li>
          <li><B>Duyarlılık</B>: projeyi seçin; tornado grafiği NPV'yi en çok etkileyen değişkenleri sıralar; örümcek grafiği değişimin yönünü gösterir; başabaş değerleri tabloda.</li>
          <li><B>Senaryo</B>: kötümser / beklenen / iyimser senaryoları tanımlayıp karşılaştırın.</li>
          <li><B>Monte Carlo</B>: değişkenlere dağılım verin (ör. gelir üçgen), 5.000 deneme çalıştırın; NPV histogramı ve <B>P(NPV &lt; 0)</B> zarar olasılığını okuyun.</li>
        </Steps>
        <Concept title="Duyarlılık ve risk farkı">
          Duyarlılık "bu değişken %10 değişirse ne olur?" sorusunu, Monte Carlo "bu belirsizliklerle zarar etme olasılığım nedir?" sorusunu yanıtlar.
        </Concept>
        <Exercise q="Tornado grafiğinde en uzun çubuk hangi kalem? Neden?">
          Genellikle gelir (tasarruf) kalemidir: tutarı büyük ve her yıl tekrarlanır. Yatırım tutarı tek seferliktir; etkisi daha sınırlıdır.
        </Exercise>
      </>
    ),
  },

  /* ── 3. Portföy ── */
  {
    id: 'por-hisse', module: 'Portföy Yatırımları', title: 'Hisse senedi takibi: ortalama maliyet ve reel kâr', level: 'Başlangıç', minutes: 15,
    goal: 'İşlem geçmişinden ortalama maliyet, gerçekleşen/gerçekleşmemiş K/Z, enflasyondan arındırılmış K/Z ve XIRR\'ı okumak.',
    open: [{ label: 'Hisse takibi', action: { kind: 'git', module: 'portfoy', page: 'hisse' } }],
    body: () => <StockLesson />,
  },
  {
    id: 'por-mevduat', module: 'Portföy Yatırımları', title: 'Mevduat: brüt, net, efektif ve reel getiri', level: 'Başlangıç', minutes: 10,
    goal: 'Bankanın ilan ettiği faizden stopaj sonrası, bileşik ve enflasyondan arındırılmış getiriye ulaşmak.',
    open: [{ label: 'Mevduat', action: { kind: 'git', module: 'portfoy', page: 'mevduat' } }],
    body: ({ defaults }) => <DepositLesson d={defaults} />,
  },
  {
    id: 'por-tahvil', module: 'Portföy Yatırımları', title: 'Tahvil ve bono: fiyat, getiri, süre ve konveksite', level: 'Orta', minutes: 15,
    goal: 'Tahvil fiyatı ile faiz arasındaki ters ilişkiyi ve faiz riskini (süre) ölçmek.',
    open: [{ label: 'Tahvil / bono', action: { kind: 'git', module: 'portfoy', page: 'tahvil' } }],
    body: ({ defaults }) => <BondLesson d={defaults} />,
  },
  {
    id: 'por-karsilastir', module: 'Portföy Yatırımları', title: 'Yatırım araçlarını karşılaştırma', level: 'Başlangıç', minutes: 10,
    goal: 'Aynı paranın farklı araçlardaki vergi sonrası nominal ve reel sonucunu karşılaştırmak.',
    open: [{ label: 'Yatırım karşılaştırma', action: { kind: 'git', module: 'portfoy', page: 'yatirim-karsilastir' } }],
    body: ({ defaults }) => <CompareLesson d={defaults} />,
  },
  {
    id: 'por-risk', module: 'Portföy Yatırımları', title: 'Portföy riski: geçmiş veri, korelasyon ve etkin sınır', level: 'İleri', minutes: 20,
    goal: 'Geçmiş fiyatlardan getiri–risk–korelasyon tahmin etmek; en düşük riskli ve en yüksek Sharpe oranlı dağılımı bulmak.',
    open: [{ label: 'Portföy riski', action: { kind: 'git', module: 'portfoy', page: 'portfoy-risk' } }],
    body: ({ defaults }) => <RiskLesson d={defaults} />,
  },
  /* ── 4. Bulanık mantık ── */
  {
    id: 'fuz-kume', module: 'Bulanık Mantık', title: 'Bulanık kümeler: üyelik fonksiyonları ve küme işlemleri', level: 'Başlangıç', minutes: 15,
    goal: 'Üyelik derecesi, α-kesim, kesişim, birleşim ve tümleyen kavramlarını grafik üzerinde öğrenmek.',
    open: [{ label: 'Küme işlemleri', action: { kind: 'git', module: 'bulanik', page: 'kumeler' } }],
    body: () => <SetsLesson />,
  },
  {
    id: 'fuz-bahsis', module: 'Bulanık Mantık', title: 'İlk bulanık çıkarım sistemi: bahşiş problemi', level: 'Başlangıç', minutes: 20,
    goal: 'Dilsel değişken, üyelik fonksiyonu, kural ve durulaştırma kavramlarını MATLAB\'ın klasik örneğiyle öğrenmek.',
    open: [{ label: 'Bulanık sistemler', action: { kind: 'git', module: 'bulanik', page: 'sistemler' } }],
    body: () => <TipperLesson />,
  },
  {
    id: 'fuz-ms', module: 'Bulanık Mantık', title: 'Mamdani ve Sugeno; durulaştırma yöntemleri', level: 'Orta', minutes: 15,
    goal: 'Aynı problemi iki çıkarım yöntemiyle çözmek ve durulaştırma seçiminin sonuca etkisini görmek.',
    open: [{ label: 'Bulanık sistemler', action: { kind: 'git', module: 'bulanik', page: 'sistemler' } }],
    body: () => <MamdaniSugenoLesson />,
  },
  {
    id: 'fuz-kur', module: 'Bulanık Mantık', title: 'Kendi sisteminizi kurmak: klima kontrolü ve kontrol yüzeyi', level: 'Orta', minutes: 20,
    goal: 'İki girişli bir kontrolcünün terimlerini ve kural tablosunu kurmak; eksik kuralı kontrol yüzeyinden bulmak.',
    open: [{ label: 'Bulanık sistemler', action: { kind: 'git', module: 'bulanik', page: 'sistemler' } }],
    body: () => <BuildFisLesson />,
  },
  {
    id: 'fuz-karar', module: 'Bulanık Mantık', title: 'Çok ölçütlü karar: AHP ve TOPSIS ile tedarikçi seçimi', level: 'Orta', minutes: 20,
    goal: 'Ölçüt ağırlıklarını ikili karşılaştırmayla (AHP) bulmak, tutarlılığı denetlemek ve alternatifleri TOPSIS ile sıralamak.',
    open: [{ label: 'Karar verme', action: { kind: 'git', module: 'bulanik', page: 'karar' } }],
    body: () => (
      <>
        <Steps>
          <li>Karar verme sayfasında <B>Tedarikçi seçimi</B> kartına tıklayın.</li>
          <li><B>1 Ölçütler ve alternatifler</B>: fiyat ve teslim süresi <i>maliyet</i> (küçük iyi), kalite ve servis <i>fayda</i> türündedir.</li>
          <li><B>2 Ölçüt ağırlıkları</B>: ikili karşılaştırma matrisinde Saaty ölçeği (1–9); <B>Tutarlılık oranı (CR)</B> 0,10'dan küçük olmalıdır.</li>
          <li><B>3 Değerlendirme</B> ve <B>4 Sonuç</B>: TOPSIS yakınlık katsayısına göre sıralama; bulanık yöntem seçilirse sözel ifadeler (Çok iyi, İyi…) üçgen sayılara dönüşür.</li>
        </Steps>
        <Concept title="Tutarlılık oranı">
          "Fiyat kaliteden 3 kat, kalite teslimden 4 kat önemli" diyorsanız fiyat teslimden ≈ 12 kat önemli olmalıdır; CR bu tutarsızlığı ölçer.
        </Concept>
        <Exercise q="Bir karşılaştırmayı tersine çevirip CR'yi 0,10'un üstüne çıkarın. Program ne söyler?">
          Ağırlıkların güvenilmez olduğunu uyarır; karşılaştırmaları gözden geçirmeniz gerekir. Bulanık AHP bu belirsizliği aralıklarla yansıtır ama tutarsızlığı düzeltmez.
        </Exercise>
      </>
    ),
  },

  {
    id: 'fuz-cekicilik', module: 'Bulanık Mantık', title: 'Ekonomik analizi bulanık mantıkla yorumlamak: yatırım çekiciliği', level: 'İleri', minutes: 15,
    goal: 'NPV/IRR, geri ödeme ve risk çıktılarını uzman kurallarıyla tek bir çekicilik puanına dönüştürmek.',
    open: [
      { label: 'CNC örneğini aç', action: { kind: 'proje', tpl: 'makine' } },
      { label: 'Bulanık sistemler', action: { kind: 'git', module: 'bulanik', page: 'sistemler' } },
    ],
    body: ({ defaults }) => <AttractivenessLesson d={defaults} />,
  },
  /* ── Ortak ── */
  {
    id: 'ortak', module: 'Ortak araçlar', title: 'Arşiv, veri dosyası, doğrulama merkezi ve raporlar', level: 'Başlangıç', minutes: 10,
    goal: 'Çalışmaları saklamak, yedeklemek, başka bilgisayara taşımak ve sonuçların doğruluğunu denetlemek.',
    open: [
      { label: 'Ayarlar → Veri dosyası', action: { kind: 'git', module: 'ayarlar' } },
      { label: 'Doğrulama merkezi', action: { kind: 'git', module: 'dogrulama' } },
      { label: 'Arşiv', action: { kind: 'git', module: 'arsiv' } },
    ],
    body: () => (
      <>
        <Steps>
          <li><B>Veri dosyası</B>: Ayarlar → <B>Yeni veri dosyası oluştur</B> ile tüm kayıtlarınızı tek bir .json dosyasına bağlayın; üst çubukta "Kaydedildi" görünür. Her açılışta <B>Veri dosyasına bağlan</B> ile izin verin.</li>
          <li><B>Arşiv</B>: her sayfadaki <B>Arşive kaydet</B> düğmesi o anki girdileri dondurarak saklar; arşivden açılan kayıt çalışma alanına kopyalanır.</li>
          <li><B>Raporlar</B>: <B>PDF rapor</B> tarayıcının yazdırma penceresini açar ("PDF olarak kaydet"); <B>Excel</B> tüm tabloları ayrı sayfalarda indirir.</li>
          <li><B>Doğrulama merkezi</B>: <B>Tümünü çalıştır</B> ile Excel belgeleri, ders kitapları, MATLAB ve kuyruk teorisinden alınan bilinen sonuçların programla aynı çıktığını görün.</li>
        </Steps>
        <Callout>Başka bir bilgisayarda kullanmak için <code>dist\index.html</code> ile veri dosyanızı birlikte kopyalayın; orada <B>Var olan veri dosyasını aç</B>.</Callout>
      </>
    ),
  },
];

/* ───────── Canlı değerli dersler ───────── */

function CncLesson({ d }: { d: Defaults }) {
  const { p, a } = useCnc(d);
  const hi = useCnc(d, (q) => ({ ...q, economy: { ...q.economy, marr: q.economy.marr + 0.04 } }));
  const m = a.projectMetrics;
  const irr = p.economy.marrBasis === 'reel' ? m.irrReal.value : m.irrNominal.value;
  return (
    <>
      <Steps>
        <li><B>Örneği aç</B> düğmesi "CNC tezgâhı alımı" projesini oluşturup açar. Üstteki 7 adımlı şeridi kullanacağız.</li>
        <li><B>1 Genel bilgiler</B>: analiz süresi {p.life} yıl. <B>2 Ekonomik ortam</B>: enflasyon patikası ve MARR ({fmtPct(p.economy.marr)} {p.economy.marrBasis}). Ekranın altındaki tabloda her yılın nominal ve reel iskonto oranları Fisher denklemiyle hesaplanır.</li>
        <li><B>3 Nakit akışı kalemleri</B>: makine bedeli (0. yıl), yıllık tasarruf, bakım/enerji (enflasyon + %2 reel artış) ve hurda değeri. Tutarlar <i>bugünkü fiyatlarla</i> girilir.</li>
        <li><B>7 Sonuç ve rapor</B>'a geçin. Üstteki yeşil/kırmızı kutu kararı ve gerekçeleri verir. <B>Bugünkü fiyatlarla (reel)</B> / <B>Cari fiyatlarla (nominal)</B> düğmeleriyle tabloyu değiştirin.</li>
      </Steps>
      <Expect>
        <ul>
          <li>{a.tax ? 'Vergi sonrası NPV' : 'NPV'}: <b>{fmtTL(m.npv)}</b> → {a.decision.feasible ? 'fizibl' : 'fizibl değil'}</li>
          <li>{p.economy.marrBasis === 'reel' ? 'Reel' : 'Nominal'} IRR: <b>{fmtPct(irr)}</b> (MARR {fmtPct(p.economy.marr)})</li>
          <li>İskontolu geri ödeme: <b>{m.paybackDiscounted === null ? '—' : `${fmtNum(m.paybackDiscounted, 1)} yıl`}</b></li>
        </ul>
        <p className="muted small">Değerler Ayarlar'daki varsayılan enflasyon ve vergiyle hesaplandı; ayarları değiştirdiyseniz programda da aynı sonucu görürsünüz.</p>
      </Expect>
      <Concept title="Reel ve nominal">
        Nominal tutarlar enflasyonla şişer; reel tutarlar bugünkü satın alma gücüdür. Reel akış reel MARR ile, nominal akış nominal MARR ile
        iskontolanınca aynı NPV çıkar — program bunu her hesapta denetler ("Hesaplama yöntemi ve formüller" bölümü).
      </Concept>
      <Exercise q={`MARR'ı ${fmtPct(p.economy.marr)} yerine ${fmtPct(p.economy.marr + 0.04)} yaparsanız NPV ne olur?`}>
        NPV {fmtTL(hi.a.projectMetrics.npv)} olur ({hi.a.decision.feasible ? 'hâlâ fizibl' : 'artık fizibl değil'}). IRR değişmez ({fmtPct(irr)}); yalnız karşılaştırıldığı eşik yükselir.
        {irr !== null && ` IRR'den yüksek bir MARR'da NPV negatife döner.`}
      </Exercise>
    </>
  );
}

function TaxLesson({ d }: { d: Defaults }) {
  const { p, a } = useCnc(d);
  const idx = useCnc(d, (q) => ({ ...q, tax: { ...q.tax!, indexDepreciation: true } }));
  const fast = useCnc(d, (q) => ({ ...q, items: q.items.map((x) => (x.category === 'yatirim' ? { ...x, depreciation: { method: 'azalan' as const, life: x.depreciation?.life ?? 10 } } : x)) }));
  return (
    <>
      <Steps>
        <li>CNC projesinde <B>4 Vergi ve amortisman</B> adımında kurumlar vergisi ({fmtPct(p.tax?.rate ?? 0)}) ve zarar politikası görünür.</li>
        <li>Makine kalemi normal (doğrusal) amortismanla {p.items.find((x) => x.category === 'yatirim')?.depreciation?.life} yılda amorti edilir.</li>
        <li>Sonuç tablosunda <B>Amortisman</B>, <B>Vergi matrahı</B>, <B>Vergi</B> sütunlarını inceleyin.</li>
      </Steps>
      <Expect>
        <ul>
          <li>Vergi öncesi NPV {fmtTL(a.preTaxNpv)} → vergi sonrası {fmtTL(a.projectMetrics.npv)}.</li>
          {a.inflationShieldLoss !== undefined && <li>Amortisman tarihî maliyetle ayrıldığı için enflasyon vergi kalkanını eritir: kayıp ≈ <b>{fmtTL(a.inflationShieldLoss)}</b>.</li>}
        </ul>
      </Expect>
      <Concept title="Amortismanın vergi kalkanı">
        Amortisman nakit çıkışı değildir ama vergi matrahını düşürür; tasarruf = amortisman × vergi oranı. Enflasyonda tarihî maliyetli amortismanın
        reel değeri azalır; bu yüzden yüksek enflasyonda vergi yükü gerçekte artar.
      </Concept>
      <Exercise q="'Amortisman ve defter değeri enflasyona endekslensin' kutusunu işaretlerseniz veya makineyi azalan bakiyeler yöntemine geçirirseniz NPV ne olur?">
        Endekslemeyle vergi sonrası NPV {fmtTL(idx.a.projectMetrics.npv)}; azalan bakiyelerle {fmtTL(fast.a.projectMetrics.npv)} (mevcut {fmtTL(a.projectMetrics.npv)}).
        İkisi de vergi tasarrufunu öne çeker veya büyütür.
      </Exercise>
    </>
  );
}

function IncentiveLesson({ d }: { d: Defaults }) {
  const withInc = useCnc(d, (q) => ({ ...q, incentives: { ...defaultIncentives(), enabled: true } }));
  const monthly = useCnc(d, (q) => ({ ...q, economy: { ...q.economy, timing: 'aylik' } }));
  const base = useCnc(d);
  const ia = withInc.a.incentiveAnalysis;
  return (
    <>
      <Steps>
        <li>CNC projesinde <B>5 Teşvikler</B> adımında <B>Bu projede teşvik / KDV etkisi hesaba katılsın</B> kutusunu işaretleyin. Varsayılan olarak indirimli kurumlar vergisi (katkı %30, indirim %60) ve KDV istisnası açılır.</li>
        <li>Sonuç sayfasında <B>Teşviklerin etkisi</B> bölümünü bulun: teşviksiz NPV, teşvikli NPV ve her teşvikin tek başına katkısı.</li>
        <li><B>2 Ekonomik ortam</B>'da <B>Yıl içi zamanlama</B>yı <B>Aylara eşit dağılmış</B> yapın; sonuçta <B>Aylık nakit akışı ve finansman ihtiyacı</B> bölümüne bakın.</li>
      </Steps>
      <Expect>
        <ul>
          {ia && <li>Teşviksiz NPV {fmtTL(ia.npvWithout)} → teşvikli {fmtTL(ia.npvWith)}; teşviklerin değeri <b>{fmtTL(ia.npvWith - ia.npvWithout)}</b>.</li>}
          <li>Aylık zamanlamada NPV {fmtTL(base.a.projectMetrics.npv)} → <b>{fmtTL(monthly.a.projectMetrics.npv)}</b>: gelirler yıl sonunu beklemeden geldiği için değer artar.</li>
          <li>En yüksek finansman ihtiyacı: {fmtTL(-Math.min(0, monthly.a.monthly.minCumulative))}.</li>
        </ul>
      </Expect>
      <Callout tone="warn">Teşvik oranları belgeye, bölgeye ve sektöre göre değişir; kendi belgenizdeki değerleri girin.</Callout>
      <Exercise q="Proje teşviksiz fizibl değil ama teşvikle fizibl olursa ne yapmalı?">
        Program bunu ayrıca uyarır. Karar teşvikin kesinliğine bağlıdır: belge alınmadan yatırıma başlamak risklidir; duyarlılık analiziyle teşvik oranlarının değişimini deneyin.
      </Exercise>
    </>
  );
}


function BankLesson() {
  const th = mmc(1 / 3, 1 / 5, 2);
  const sim = useMemo(() => {
    try {
      const t = SIM_TEMPLATES.find((x) => x.key === 'banka')!.build();
      const r = runSimulation(t);
      const wq = r.rows.find((x) => x.stat === 'Bekleme süresi' && x.group === 'Kuyruk');
      return wq ? { mean: wq.mean, hw: wq.halfWidth } : null;
    } catch {
      return null;
    }
  }, []);
  return (
    <>
      <Steps>
        <li>Modelde müşteriler EXPO(3) ile gelir, 2 veznedardan birinde EXPO(5) hizmet alır: λ = 1/3, μ = 1/5, c = 2.</li>
        <li><B>Çalıştırma ayarları</B>: 10 tekrar × 10.000 dk, <B>ısınma 1.000 dk</B> (boş başlangıcın etkisini silmek için). <B>▶ Çalıştır</B>.</li>
        <li>Rapordaki <B>Kuyruk teorisiyle karşılaştırma</B> kutusu teorik ve benzetim değerlerini yan yana gösterir.</li>
      </Steps>
      <Expect>
        <ul>
          <li>Teori (Erlang C): Wq = <b>{fmtNum(th.Wq, 3)} dk</b>, ρ = {fmtPct(th.rho, 1)}, L = {fmtNum(th.L, 3)}</li>
          {sim && <li>Benzetim: Wq = <b>{fmtNum(sim.mean, 3)} ± {fmtNum(sim.hw ?? 0, 3)} dk</b> — güven aralığı teorik değeri içermelidir.</li>}
        </ul>
      </Expect>
      <Concept title="Isınma süresi">
        Sistem boş başladığından ilk dakikalarda kuyruk olması gerekenden kısadır; bu dönem silinmezse ortalama aşağı kayar (başlangıç yanlılığı).
      </Concept>
      <Exercise q="Kuyruk teorisi sekmesinde veznedar sayısını 3 yapın. Bekleme ne kadar azalır?">
        Wq = {fmtNum(mmc(1 / 3, 1 / 5, 3).Wq, 3)} dk'ya iner ({fmtNum(th.Wq, 3)} dk'dan). Kullanım {fmtPct(th.rho, 1)}'den {fmtPct(mmc(1 / 3, 1 / 5, 3).rho, 1)}'e düşer.
      </Exercise>
    </>
  );
}

function OptLesson() {
  // Banka şablonu: λ = 1/3, μ = 1/5; kısıt Wq ≤ 0,5 dk için en az veznedar (kuyruk teorisi)
  const wq = (c: number) => mmc(1 / 3, 1 / 5, c).Wq;
  let best = 2;
  while (!(wq(best) <= 0.5) && best < 20) best++;
  return (
    <>
      <Steps>
        <li><B>Girdi analizi</B>: ölçtüğünüz süreleri (ör. 50 hizmet süresi) yapıştırın; program 10 dağılımı uydurur, kare hata ve ki-kare / K-S testleriyle sıralar. En iyi ifadeyi (ör. <code>GAMM(…)</code>) kopyalayıp modelde kullanın. Model formlarındaki 📊 düğmesi aynı aracı açar.</li>
        <li><B>Senaryo karşılaştırma</B>: Banka modelini seçin; "Mevcut durum" ve "Veznedar +1" senaryolarını çalıştırın. <B>İki senaryoyu karşılaştır</B> tablosunda farkın güven aralığı sıfırı içermiyorsa fark anlamlıdır.</li>
        <li><B>Optimizasyon</B>: Banka modelinde veznedar 1–6, birim maliyet 10; <B>Yanıtın ağırlığı</B> 0; kısıt <B>Bekleme süresi · Vezne.Queue ≤ 0,5</B>. <B>▶ Optimizasyonu başlat</B>.</li>
      </Steps>
      <Expect>
        Kuyruk teorisine göre (λ = 1/3, μ = 1/5): {best - 1} veznedarda Wq = {fmtNum(wq(best - 1), 2)} dk (kısıtı ihlal eder), {best} veznedarda {fmtNum(wq(best), 2)} dk →
        en iyi çözüm <b>{best} veznedar</b>, amaç = {best} × 10 = {best * 10}. Optimizasyon tablosunda kırmızı değerler kısıtı ihlal eden çözümlerdir.
      </Expect>
      <Concept title="Ortak rastgele sayılar">
        Senaryolar ve optimizasyon çözümleri aynı rastgele sayılarla çalışır; böylece farklar gürültüden değil, gerçekten kapasiteden kaynaklanır ve daha az tekrarla ayırt edilir.
      </Concept>
      <Exercise q="Optimizasyonda iki çözüm için 'fark anlamlı değil' yazıyorsa hangisini seçersiniz?">
        Benzetim gürültüsü içinde ayırt edilemiyorlar; daha ucuz/basit olanı seçin veya tekrar sayısını artırıp yeniden çalıştırın.
      </Exercise>
    </>
  );
}

function StockLesson() {
  const r = useMemo(() => {
    const txs = parseTransactions(SAMPLE_CSV, () => Math.random().toString(36)).txs;
    return computeStocks(txs, { method: 'ortalama', cpi: { 2025: 0.3089, 2026: 0.25 }, today: '2026-01-01', prices: { THYAO: 320, ASELS: 60 }, usdNow: 42, depositRate: 0.33 });
  }, []);
  const th = r.holdings.find((h) => h.symbol === 'THYAO')!;
  const as = r.holdings.find((h) => h.symbol === 'ASELS')!;
  const [copied, setCopied] = useState(false);
  return (
    <>
      <Steps>
        <li>Hisse takibi sayfasında <B>İçe aktar (CSV)</B>'a basın ve aşağıdaki örneği yapıştırın, <B>İçe aktar</B>.</li>
        <li>Açık pozisyonlar tablosunda <B>Güncel fiyat</B> sütununa THYAO 320, ASELS 60 yazın.</li>
        <li><B>Ayarlar ve varsayımlar</B>'da değerleme tarihini 01.01.2026 yapın (aşağıdaki değerlerle aynı olması için).</li>
      </Steps>
      <pre className="guide-code">{SAMPLE_CSV}</pre>
      <button className="btn ghost sm" onClick={() => { navigator.clipboard?.writeText(SAMPLE_CSV).then(() => setCopied(true)).catch(() => setCopied(false)); }}>{copied ? 'Kopyalandı ✓' : 'Örneği kopyala'}</button>
      <Expect>
        <ul>
          <li>THYAO ortalama maliyet = (100 × 300 + 60 + 50 × 280 + 28) / 150 = <b>{fmtNum(th.avgCost, 2)} ₺</b>; gerçekleşmemiş K/Z {fmtTL(th.unrealized)}, temettü {fmtTL(th.dividends)}.</li>
          <li>ASELS: 200 adet 70,14 ₺'den, 100 adedi 120 ₺'den satış → gerçekleşen K/Z <b>{fmtTL(as.realized)}</b>.</li>
          <li>Toplam K/Z {fmtTL(r.totals.totalPnl)}; reel (TÜFE'den arındırılmış) K/Z {fmtTL(r.totals.realTotalPnl)}.</li>
        </ul>
        <p className="muted small">TÜFE tablosunda 2025 için %30,89 ve 2026 için %25 kullanıldı; programdaki tablo farklıysa reel değerler değişir.</p>
      </Expect>
      <Concept title="Reel kâr">
        Hissenin fiyatı enflasyon kadar artmışsa nominal kâr görünür ama satın alma gücü artmamıştır; reel K/Z, her alışın maliyetini TÜFE ile bugüne taşıyarak hesaplanır.
      </Concept>
      <Exercise q="Maliyet yöntemini FIFO'ya çevirin. ASELS'in gerçekleşen kârı değişir mi?">
        Hayır: ASELS'te tek alış partisi var; iki yöntem aynı sonucu verir. Birden çok alış partisi olan bir hissede sattığınızda fark ortaya çıkar.
      </Exercise>
    </>
  );
}

function TipperLesson() {
  const r = evaluateFis(tipper(), [1, 2]).outputs[0].crisp;
  const r2 = evaluateFis(tipper(), [5, 5]).outputs[0].crisp;
  const r3 = evaluateFis(tipper(), [9, 9]).outputs[0].crisp;
  return (
    <>
      <Steps>
        <li>Bulanık sistemler sayfasında <B>Bahşiş problemi</B> kartına tıklayın.</li>
        <li><B>Değişkenler ve üyelik fonksiyonları</B>: girişler <i>servis</i> (kötü / iyi / mükemmel, Gauss) ve <i>yemek</i> (bayat / lezzetli, yamuk); çıkış <i>bahşiş</i> (az / orta / cömert, üçgen).</li>
        <li><B>Kural tabanı</B>: "EĞER servis kötü VEYA yemek bayat İSE bahşiş az" gibi 3 kural.</li>
        <li><B>Çıkarım ve sonuç</B>: servis = 1, yemek = 2 girin. Kural görüntüleyicide her kuralın ateşleme gücünü ve birleşik çıkış kümesini görün; ağırlık merkezi yöntemiyle tek sayı elde edilir.</li>
        <li>Kontrol yüzeyi: iki girişe göre bahşiş yüzeyi.</li>
      </Steps>
      <Expect>Servis 1, yemek 2 → bahşiş <b>%{fmtNum(r, 4)}</b> (MATLAB <code>evalfis([1 2])</code> = 5,5586). Servis 5, yemek 5 → %{fmtNum(r2, 2)}.</Expect>
      <Concept title="Bulanık çıkarımın 4 adımı">
        Bulanıklaştırma (girişin her kümeye üyeliği) → kural değerlendirme (VE = min, VEYA = max) → birleştirme (kural çıkışlarının birleşimi) →
        durulaştırma (ağırlık merkezi ile tek değer).
      </Concept>
      <Exercise q="Servis 9, yemek 9 için bahşiş kaç olur? Neden %30'a ulaşmaz?">
        %{fmtNum(r3, 2)}. Ağırlık merkezi, "cömert" üçgeninin ortasına doğru çekilir; çıkış kümesinin uç noktasına (%30) ulaşmaz. Bu, ağırlık merkezi yönteminin bilinen özelliğidir.
      </Exercise>
    </>
  );
}

/* ───────── Sayfa ───────── */

export function GuidePage({ defaults, onAction, startModule }: { defaults: Defaults; onAction: (a: GuideAction) => void; startModule?: string }) {
  const modules = [...new Set(LESSONS.map((l) => l.module))];
  const [mod, setMod] = useState(() => (startModule && modules.includes(startModule) ? startModule : modules[0]));
  const [sel, setSel] = useState(() => (LESSONS.find((l) => l.module === mod) ?? LESSONS[0]).id);
  const [printAll, setPrintAll] = useState(false);
  const printBook = () => {
    setPrintAll(true);
    // Kitapçıkta alıştırma cevapları da açık basılır
    setTimeout(() => {
      document.querySelectorAll<HTMLDetailsElement>('.guide-book details').forEach((d) => (d.open = true));
      window.print();
      setPrintAll(false);
    }, 600);
  };
  const lesson = LESSONS.find((l) => l.id === sel)!;
  const idx = LESSONS.indexOf(lesson);
  const pick = (id: string) => { const l = LESSONS.find((x) => x.id === id)!; setSel(id); setMod(l.module); window.scrollTo(0, 0); };
  return (
    <div className="page guide">
      <PageHead
        title="Eğitim: örneklerle kullanım"
        sub="Her ders bir örnek üzerinden adım adım ilerler. 'Örneği aç' ilgili örneği programda açar; 'Ne görmelisiniz' değerleri hesap motoru tarafından o anda hesaplanır."
        actions={<>
          <button className="btn ghost" onClick={() => window.print()}>Bu dersi yazdır</button>
          <button className="btn" onClick={printBook}>Tüm dersleri yazdır (kitapçık)</button>
        </>}
      />
      {printAll && (
        <div className="guide-book">
          {LESSONS.map((l, k) => (
            <article key={l.id} className="panel guide-lesson">
              <div className="muted small">Ders {k + 1} · {l.module} · {l.level} · yaklaşık {l.minutes} dakika</div>
              <h2>{l.title}</h2>
              <p className="guide-goal"><b>Amaç:</b> {l.goal}</p>
              {l.body({ defaults, act: onAction })}
            </article>
          ))}
        </div>
      )}
      <div className="seg guide-mods no-print">
        {modules.map((m) => (
          <button key={m} className={m === mod ? 'on' : ''} onClick={() => { setMod(m); setSel(LESSONS.find((l) => l.module === m)!.id); }}>
            {m} <span className="count">{LESSONS.filter((l) => l.module === m).length}</span>
          </button>
        ))}
      </div>
      <div className={'guide-layout' + (printAll ? ' hide-print' : '')}>
        <nav className="guide-nav no-print">
          {[mod].map((m) => (
            <div key={m}>
              <div className="guide-mod">{m}</div>
              {LESSONS.filter((l) => l.module === m).map((l, k) => (
                <button key={l.id} className={l.id === sel ? 'on' : ''} onClick={() => pick(l.id)}>
                  <span className="guide-no">{k + 1}</span>
                  {l.title}<span className="muted small"> · {l.level} · {l.minutes} dk</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <article className="panel guide-lesson">
          <div className="muted small">{lesson.module} · {lesson.level} · yaklaşık {lesson.minutes} dakika</div>
          <h2>{lesson.title}</h2>
          <p className="guide-goal"><b>Amaç:</b> {lesson.goal}</p>
          {lesson.open && (
            <div className="row gap wrap no-print">
              {lesson.open.map((o) => <button key={o.label} className="btn primary sm" onClick={() => onAction(o.action)}>▶ {o.label}</button>)}
            </div>
          )}
          {lesson.body({ defaults, act: onAction })}
          <div className="step-nav no-print">
            {idx > 0 && <button className="btn ghost" onClick={() => pick(LESSONS[idx - 1].id)}>← {LESSONS[idx - 1].title}</button>}
            <span className="spacer" />
            {idx < LESSONS.length - 1 && <button className="btn" onClick={() => pick(LESSONS[idx + 1].id)}>{LESSONS[idx + 1].title} →</button>}
          </div>
        </article>
      </div>
    </div>
  );
}

export const LESSON_COUNT = LESSONS.length;
