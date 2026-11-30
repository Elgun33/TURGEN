# TÜRGEN

Türkçe, ücretsiz ve bilgisayarda çalışan kesikli olay benzetimi programı. Arena mantığıyla model kurulur
(Create → Process → Decide → Dispose …), tekrarlı çalıştırılır ve güven aralıklarıyla raporlanır. Mühendislik ekonomisi,
portföy ve bulanık mantık modülleri de aynı programdadır.

## Exe oluşturma (Windows)

1. `build-exe.bat` dosyasına çift tıklayın.
2. İlk çalıştırmada eksik araçlar (Node.js, Rust, Microsoft C++ derleme araçları) otomatik kurulur. Kurulum bitince
   pencereyi kapatıp `build-exe.bat`'ı **bir kez daha** çalıştırın.
3. İkinci çalıştırmada testler geçer ve exe oluşur (ilk seferde 5–10 dakika). Klasör kendiliğinden açılır:
   - `src-tauri\target\release\turgen.exe` — doğrudan çalışan program
   - `src-tauri\target\release\bundle\nsis\TURGEN_0.1.0_x64-setup.exe` — öğrencilere dağıtılacak kurulum dosyası

Elle kurmak isterseniz gerekenler: [Node.js LTS](https://nodejs.org), [Rust](https://rustup.rs) ve
[Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) ("Desktop development with C++").
Ardından: `npm install` → `npm test` → `npx tauri build`.


## Geliştirme

| Komut | İşlev |
|---|---|
| `npm run dev` | Tarayıcıda geliştirme (http://localhost:5173) |
| `npm run masaustu` | Masaüstü penceresinde geliştirme (Tauri) |
| `npm test` | Tüm testler |
| `npm run build` | Tek dosyalık web sürümü (`dist/index.html`) |
| `npm run exe` | Windows exe ve kurulum dosyası |

## Klasörler

| Klasör | İçerik |
|---|---|
| `src/engine/des` | Benzetim motoru, ifade dili, istatistikler, girdi/çıktı analizi, optimizasyon |
| `src/engine/des/sim.worker.ts` | Benzetimi arayüzden ayrı iş parçacığında çalıştıran Web Worker |
| `src/ui/des` | Model düzenleyici, akış şeması, animasyon, rapor |
| `src-tauri` | Masaüstü kabuğu (Tauri 2, Rust) |

## 0.1.0 sürümündeki değişiklikler (Mühendislik Ekonomisi programına göre)

- **Donma yok:** benzetim ve animasyon Web Worker'da çalışır; düğmede ilerleme (ör. 3/10) ve **İptal** düğmesi var.
- **Uzun kuyruklar 50 kat hızlı:** kuyruklar çift uçlu diziye (Deque) geçti. 250.000 varlıklı aşırı yük testi 102 sn → 2 sn.
  Sonuçlar eski motorla birebir aynı (15 örnek modelin tamamında karşılaştırıldı).
- **Tanımsız ad hatası:** ifadede tanımsız bir ad (yazım hatası) artık "tanımlı değil" hatası verir ve en yakın adı önerir;
  önceden sessizce 0 sayılıyordu.
- **Yerleşik adlar:** `Entity.SerialNumber` ve `Entity.CreateTime`.
- **Rapor uyarıları:** negatif çıkıp 0 alınan süreler ve kullanım oranı %98'i aşan (kararlı olmayabilecek) kaynaklar
  raporun başında gösterilir; ısınmasız çalıştırmada teori karşılaştırmasının üstünde açıklama çıkar.
- **Düzeltmeler:** kullanım grafiği ekseni (%100.0018… yazıyordu) ve güven aralığı %0–100'de sınırlandı; "İfade" tipindeki
  Record sonuçları artık zaman birimiyle ("6,83 gün") gösterilmiyor.
- Yeni testler: `src/engine/des/turgen.test.ts`.

---

# Mühendislik Ekonomisi (TÜRGEN'in temeli)

Yıllara yayılan yatırım kararları için Türkçe, enflasyon farkındalıklı karar destek aracı.
Sunucu gerektirmez; tüm hesaplar tarayıcıda yapılır, veriler bilgisayarınızda kalır.

## Kullanım

- **Hazır sürüm:** `dist/index.html` dosyasına çift tıklayın (internet gerekmez).
- **Geliştirme:** `npm install` (bir kez), ardından `npm run dev` → http://localhost:5173
- **Testler:** `npm test`
- **Yeni hazır sürüm üretmek:** `npm run build` → `dist/index.html`

## Program yapısı

Program açıldığında **ana sayfa** gelir; buradan modüllere girilir, üst çubuktaki logo veya "Ana sayfa" ile geri dönülür.

1. **Mühendislik Ekonomisi** — yatırım analizi (vergi, teşvikler, döviz kalemleri, yıl içi/aylık zamanlama ve finansman ihtiyacı), dövizli kredi ve kur farkı, kirala/al, değiştirme, kredi, karşılaştırma, başabaş, bütçe kısıtlı seçim (çok dönemli), kamu projeleri (fayda–maliyet, maliyet etkinlik)
2. **Simülasyon ve Risk** — kesikli olay benzetimi (Arena tarzı: Basic Process modülleri, Batch/Separate, Hold/Signal/Match, Station/Route ve iş sıraları, vardiya ve arıza, zamana bağlı varış hızı; senaryo karşılaştırma ve optimizasyon), kuyruk teorisi, duyarlılık, senaryo, Monte Carlo
3. **Portföy Yatırımları** — hisse senedi takibi (ortalama/FIFO maliyet, nominal ve reel K/Z, XIRR, dolar bazında getiri, mevduat kıyası), yatırım araçları karşılaştırması, mevduat, tahvil/bono, portföy riski (etkin sınır, Sharpe, VaR; geçmiş fiyat verisinden hesaplama)
4. **Bulanık Mantık** — üyelik fonksiyonları, küme işlemleri, Mamdani/Sugeno çıkarım sistemleri, kural görüntüleyici, kontrol yüzeyi
- **Doğrulama merkezi** — 41 bilinen sonuçlu örnek tek tıkla çalışır; beklenen değerler Excel belgeleri, faktör tabloları, elle hesap ve kuyruk teorisinden gelir. Sonuçlar PDF/Excel olarak alınabilir; aynı örnekler `npm test` ile de çalışır (`src/engine/verification.ts`)
- **Eğitim** — 28 ders (ekonomi 6, simülasyon 10 — Lojistik Modelleme ve Simülasyon 5. hafta: rassal sayı üretimi ve "sıfırdan kendin kur" adımlı ders örnekleri dahil, portföy 5, bulanık mantık 6, ortak 1): örnekler üzerinden adım adım kullanım, "Örneği aç" ile tek tıkla örnek, program tarafından hesaplanan beklenen sonuçlar, cevaplı alıştırmalar; PDF kitapçık olarak yazdırılabilir
- **Arşiv** — tüm modüllerden "Arşive kaydet" ile saklanan analizler (kayıt anındaki girdilerle dondurulur), arama, filtre, not, yedekleme/geri yükleme
- **Ayarlar** — veri dosyası, varsayılan enflasyon, MARR, vergi ve kredi değerleri

Çalışma projeleri otomatik kaydedilir; arşiv kayıtları ise kalıcı sürümlerdir. Arşivdeki bir proje açıldığında çalışma alanına kopya olarak gelir, arşiv kaydı değişmez.

## Veriler nerede?

Çalışma kopyası tarayıcıda tutulur. **Ayarlar → Veri dosyası → "Yeni veri dosyası oluştur"** ile tüm kayıtlar tek bir
okunabilir JSON dosyasına da yazılır (önerilen yer: `data/muhendislik-verileri.json`); her değişiklikten birkaç saniye sonra
dosya otomatik güncellenir, üst çubukta "Kaydedildi" görünür. Dosya Not Defteri ile açılabilir, kopyalanarak yedeklenir veya
başka bilgisayara taşınır ("Var olan veri dosyasını aç"). Otomatik kayıt Chrome ve Edge'de çalışır; tarayıcı güvenliği gereği her
açılışta tek tıklık izin ister. Diğer tarayıcılarda "Tüm verileri dosyaya indir / Dosyadan yükle" kullanılır.
`data/*.json` kişisel veri olduğundan depoya gönderilmez.

**Başka bilgisayarda denemek için:** `dist/index.html` dosyasını kopyalayın ve çift tıklayın; kurulum gerekmez.

## Sürüm 1 kapsamı

| Modül | İçerik |
|---|---|
| Yatırım analizi (sihirbaz) | Genel → Ekonomik ortam → Nakit kalemleri → Finansman → Sonuç |
| Ölçütler | NPV, reel/nominal IRR (çoklu kök tespiti), MIRR, EAW, B/C, karlılık endeksi, basit/iskontolu geri ödeme |
| Enflasyon | Yıllara göre değişen enflasyon patikası, reel/nominal MARR (Fisher), kalem bazında artış kuralı |
| Kredi | Eşit taksit, eşit anapara, balon, ödemesiz dönem, KKDF/BSMV, masraf, efektif ve reel maliyet |
| Karşılaştırma | Ortak ekonomik ortam, EAW, EKOK ufkunda artımlı analiz |
| Varsayılanlar | Enflasyon, MARR, kredi vergileri, vergi oranı; içe/dışa aktarma |

## Sürüm 2 kapsamı

| Modül | İçerik |
|---|---|
| Vergi ve amortisman | Kurumlar vergisi, VUK normal / azalan bakiyeler amortismanı, arsa (amortismansız), satış kazancı vergisi, zarar mahsubu (hemen / 5 yıl devir), amortisman endeksleme seçeneği, enflasyonun vergi kalkanını eritme etkisi |
| Kredili analiz | Faiz, KKDF, BSMV ve kredi masrafı vergi matrahından düşülür |
| Kirala mı, al mı? | Firma/birey, peşin veya dönem sonu kira, TÜFE endeksli ya da sabit kira, depozito, bakım, krediyle satın alma, başabaş kira |
| Değiştirme analizi | Savunan/rakip, ekonomik hizmet ömrü (ESL), EUAC eğrileri, marjinal maliyet kararı, yıl yıl tablo girişi |

## Sürüm 3 kapsamı

| Modül | İçerik |
|---|---|
| Duyarlılık | Tornado grafiği, her değişken için başabaş değeri (NPV = 0), örümcek grafiği |
| Senaryo | Kategori bazlı (yatırım/gelir/gider/kalıntı) ve enflasyon değişimli senaryolar, olasılık ağırlıklı beklenen NPV, standart sapma |
| Monte Carlo | Üçgen / normal / düzgün dağılımlar, tohumlu (tekrarlanabilir) örnekleme, histogram, S eğrisi, P5/P50/P95, zarar olasılığı, korelasyonla etki sıralaması, yakınsama |
| Raporlama | PDF (yazdırma düzeni, A4) ve Excel; proje Excel raporunun nakit akışı sayfası formüllüdür (NPV, IRR Excel'de yeniden hesaplanır) |
| Arşiv | Tüm modüller için kaydet / aç / not / ara / yedekle |

## Benzetim (Aşama 1) kapsamı

| Bölüm | İçerik |
|---|---|
| Akış modülleri | Create, Process (Delay / Seize Delay / Seize Delay Release / Delay Release), Decide (olasılık/koşul, 2 ve n yollu), Assign (öznitelik, değişken, varlık tipi), Record (sayaç, zaman aralığı, ifade), Dispose |
| Veri modülleri | Kaynak (kapasite, maliyet), değişken, çalıştırma ayarları (tekrar, uzunluk, ısınma, zaman birimi, tohum) |
| İfade dili | Arena sözdizimi: EXPO, NORM, TRIA, UNIF, ERLA, GAMM, LOGN, WEIB, BETA, POIS, DISC; TNOW, NQ, NR, MR; .AND./.OR./.EQ. …; MN, MX, MOD … |
| Kuyruk | FIFO, LIFO, düşük/yüksek öznitelik değeri önce; Process önceliği |
| Rapor | Arena "Category Overview" düzeni: Varlık / Kuyruk / Kaynak / Kullanıcı tanımlı; ortalama, %95 yarı genişlik, en küçük/en büyük ortalama; tekrar bazında değerler; grafikler; PDF ve Excel |
| Kuyruk teorisi | M/M/c (Erlang C), M/G/1 ve M/D/1 (P-K), M/M/1/K, G/G/c (Allen–Cunneen); uygun modellerde benzetimle otomatik karşılaştırma |
| Doğrulama | M/M/1, M/M/2, M/D/1 ve Little yasası benzetimle test edilir; 11 dağılımın örnek ortalamaları teorik değerlerle sınanır |

## Klasör yapısı

```
src/engine/        Hesap motoru (arayüzden bağımsız, test edilir)
  tvm.ts           Faiz faktörleri, oran dönüşümleri, Fisher, PMT
  cashflow.ts      NPV, IRR (tüm kökler), MIRR, geri ödeme
  inflation.ts     Fiyat endeksi, reel/nominal dönüşüm
  loan.ts          Kredi ödeme planı
  project.ts       Proje modeli, analiz ve karar
  compare.ts       Alternatif karşılaştırma
  tax.ts           Amortisman (VUK) ve vergi / zarar mahsubu
  replacement.ts   Değiştirme analizi (ESL, marjinal maliyet)
  leaseBuy.ts      Kirala mı, al mı?
  engine.test.ts   Ders kitabı ve Excel örnekleriyle doğrulama (Sürüm 1)
  simulation.ts    Duyarlılık, senaryo, Monte Carlo
  des/             Kesikli olay benzetimi: expr.ts (ifade dili), sim.ts (motor), queueing.ts (kuyruk teorisi),
                   model.ts, stats.ts, templates.ts (örnek modeller), mathstat.ts (özel fonksiyonlar),
                   inputAnalyzer.ts (dağılım uydurma), processAnalyzer.ts (senaryo karşılaştırma),
                   des.test.ts, analyzer.test.ts
  v2.test.ts       Vergi, değiştirme ve kirala-al doğrulamaları (Sürüm 2)
  v3.test.ts       Simülasyon doğrulamaları (Sürüm 3)
src/data/defaults.json   Programla gelen varsayılan değerler
src/ui/            Arayüz
  home.tsx         Ana sayfa, arşiv ekranı, kaydetme penceresi
  archive.ts       Arşiv deposu
  report.ts        Excel raporları
  simulation.tsx   Simülasyon modülü ekranları
```

## Varsayılan değerlerin güncellenmesi

`src/data/defaults.json` dosyasındaki değerler örnek amaçlıdır. TÜİK TÜFE ve TCMB Piyasa Katılımcıları
Anketi ile periyodik güncelleyip `npm run build` çalıştırın. Kullanıcılar kendi değerlerini Varsayılanlar
ekranından da değiştirebilir.

> Sonuçlar girilen varsayımlara dayanır; karar destek amaçlıdır, yatırım tavsiyesi değildir.
