/**
 * "Sıfırdan kendin kur" bölümleri: ders örneklerini Basit model iskeletinden adım adım kurdurur.
 * Buradaki ifadeler lessonsBuild.test.ts'te aynen kurulan modellerle doğrulanır — biri değişirse ikisi birlikte güncellenmeli.
 */
import { BUILD_EXPR } from '../../engine/des/buildRecipes';
import { B, Build, Fields, Steps } from './parts';

/** Ortak giriş: Basit model iskeletinden başlamak ve bağlama kuralları */
function BuildIntro() {
  return (
    <>
      <p className="small">
        Hazır örneği açmadan aynı modeli kendiniz kurun. <B>Simülasyon ve Risk → Model (Arena tarzı)</B> → <B>+ Basit model</B> kartıyla
        Create → Process → Dispose iskeleti açılır; üstteki başlık kutusuna model adını yazın.
      </p>
      <p className="small">
        <b>Bağlama kuralı:</b> bir modül seçiliyken <B>+ Assign</B>, <B>+ Process</B> gibi düğmelere basarsanız yeni modül seçili modülün boş çıkışına
        kendiliğinden bağlanır. Elle bağlamak için modülün sağındaki ● noktasından sürükleyip hedef modülün üstüne bırakın ya da sağ paneldeki
        <B> Sonraki modül</B> listesinden seçin.
      </p>
    </>
  );
}

const E = BUILD_EXPR;

export function MarketBuild() {
  const m = E.market;
  return (
    <Build title="Sıfırdan kendin kur: süpermarket (iki kasa)" time="≈ 15 dk">
      <BuildIntro />
      <h4>1. Kaynaklar</h4>
      <p className="small">
        Process modülleri kaynak listesini buradan aldığı için önce kaynakları tanımlayın. <B>Kaynaklar ve çizelgeler</B> sekmesi: "Sunucu" adını
        <b> Kasa 1</b> yapın (kapasite 1); <B>+ Kaynak ekle</B> → <b>Kasa 2</b>, kapasite 1.
      </p>
      <h4>2. Akış şeması</h4>
      <Steps>
        <li>"Hizmet" modülünü seçip <B>Modülü sil</B>. "Çıkış" (Dispose) kalsın; sona bağlanacak.</li>
        <li><b>Create</b> ("Varış" modülünü seçin):
          <Fields rows={[['Ad', 'Müşteri gelişi'], ['Varlık tipi', 'Müşteri'], ['Varışlar arası süre', <code>{m.interarrival}</code>], ['En fazla varış', '15'], ['İlk varış zamanı', '0']]} /></li>
        <li>Create seçiliyken <B>+ Assign</B> → ad "Müşteri tipi". <B>Atamalar</B>'da hazır gelen ilk satırı düzenleyin, diğerleri için <B>+ Atama ekle</B>:
          <Fields rows={[
            ['Öznitelik · Tip', <code>{m.tip}</code>],
            ['Öznitelik · AlisverisSuresi', <code>{m.shop}</code>],
            ['Öznitelik · Varis', <code>TNOW</code>],
          ]} />
          <span className="muted small">
            DISC birikimli olasılık–değer çiftleri alır: 0,6 olasılıkla 1 (bayan/aile), kalanında 2 (bay). <code>(Tip==1)</code> doğruysa 1, değilse 0 olur;
            her müşteri yalnız kendi tipinin dağılımını kullanır. TNOW şu anki benzetim zamanıdır.
          </span></li>
        <li>Assign seçiliyken <B>+ Process</B>:
          <Fields rows={[['Ad', 'Alışveriş'], ['Eylem (Action)', <b>Delay (yalnız bekle)</b>], ['Süre (Delay)', <code>AlisverisSuresi</code>], ['Süre tipi', 'Katma değerli (VA)']]} />
          <span className="muted small">Yeni Process varsayılan olarak kaynak alır; eylemi mutlaka Delay yapın: alışverişte kuyruk yoktur.</span></li>
        <li>Alışveriş seçiliyken <B>+ Decide</B> → ad "Kasa seçimi", <B>Karar tipi</B>: Koşula göre.
          <Fields rows={[['1. dal koşulu', <code>{m.less}</code>], ['2. dal (+ Dal ekle)', <code>{m.more}</code>]]} />
          <span className="muted small">
            NQ kuyrukta bekleyen, NR kasada hizmet alan sayısıdır. Kuyruk adı Process adından türer ("Kasa 1" → <code>Kasa 1.Queue</code>);
            bu yüzden sonraki adımda Process adlarını tam olarak "Kasa 1" ve "Kasa 2" yazın.
          </span></li>
        <li>Kasa seçimi seçiliyken <B>+ Process</B> (1. dala bağlanır): ad <b>Kasa 1</b>, eylem <b>Seize Delay Release</b>, kaynak Kasa 1, süre <code>{m.pay}</code>.</li>
        <li>Kasa seçimi'ni yeniden seçip <B>+ Process</B> (2. dala bağlanır): ad <b>Kasa 2</b>, kaynak listesinden <b>Kasa 2</b>'yi seçin, süre <code>{m.pay}</code>.</li>
        <li>Kasa seçimi'ni yeniden seçip <B>+ Assign</B> ("Diğer (else)" dalına bağlanır): ad "Eşitlikte rastgele", atama Öznitelik <code>U</code> = <code>{m.u}</code>.
          Bu Assign seçiliyken <B>+ Decide</B>: ad "Eşitse hangi kasa?", koşul <code>{m.tie}</code>; <B>Doğru ise →</B> Kasa 1, <B>Yanlış ise →</B> Kasa 2.</li>
        <li>Kasa 1 seçiliyken <B>+ Record</B>:
          <Fields rows={[['Ad', 'Markette geçen süre'], ['Kayıt tipi', 'Zaman aralığı (Time Interval)'], ['Başlangıç zamanını tutan öznitelik', <code>Varis</code>], ['İstatistik adı', 'Markette geçen süre']]} />
          Record'un <B>Sonraki modül</B>'ünü <b>Çıkış</b> yapın; Kasa 2'nin <B>Sonraki modül</B>'ünü <b>Markette geçen süre</b> yapın.</li>
        <li>Şemanın altında <b>✓ Model geçerli, çalıştırılabilir.</b> görmelisiniz. Kırmızı ✕ satırı hangi modülde ne eksik olduğunu söyler
          (genelde "bağlı değil" kalmış bir çıkış ya da yanlış yazılmış bir ad).</li>
      </Steps>
      <h4>3. Çalıştırma ve rapor</h4>
      <Steps>
        <li><B>Çalıştırma ayarları</B>: zaman birimi Dakika, tekrar 30, tekrar uzunluğu 0 (15 müşteri bitince durur), ısınma 0 (sabah boş açılan market: sonlu ufuk).</li>
        <li><B>▶ Çalıştır</B>. Raporda <B>Kasa 1.Queue / Kasa 2.Queue</B> bekleme süreleri, <B>Kasa 1 / Kasa 2</B> kullanım oranları ve
          <B> Markette geçen süre</B>'nin ortalaması ile %95 yarı genişliğini okuyun.</li>
        <li><B>Akış şeması → ▶ Animasyon</B> ile müşterilerin kasalara dağılışını izleyin; <B>Arşive kaydet</B> ile modeli saklayın.</li>
        <li>Sonucu hazır <B>Süpermarket (iki kasa)</B> örneğiyle karşılaştırın: aynı yapıyı kurduysanız ortalamalar güven aralıkları içinde örtüşür.</li>
      </Steps>
      <p className="muted small">
        Slayttaki rassal sayılarla birebir sürümün tek farkı: rastgele üretmek yerine <code>N = N + 1</code> sayacıyla <code>(N==1)*2.62 + (N==2)*1.41 + …</code>
        biçiminde N. müşterinin slayttaki değerini seçmesidir (kasa süreleri için S1/S2, eşitlik için E sayaçları).
      </p>
    </Build>
  );
}

export function GasBuild() {
  const g = E.gas;
  return (
    <Build title="Sıfırdan kendin kur: benzin istasyonu (tek pompa)" time="≈ 5 dk">
      <BuildIntro />
      <Steps>
        <li><B>Kaynaklar ve çizelgeler</B>: "Sunucu" adını <b>Pompa</b> yapın (kapasite 1). Ad değişikliği onu kullanan Process'e de yansır.</li>
        <li><b>Create</b> ("Varış"):
          <Fields rows={[['Ad', 'Araç gelişi'], ['Varlık tipi', 'Araç'], ['Varışlar arası süre', <code>{g.interarrival}</code>], ['En fazla varış', '0 (sınırsız)'], ['İlk varış zamanı', '0']]} />
          <span className="muted small">Birikimli olasılıklar 0,30 / 0,70 / 0,90 / 1,00 → 1, 2, 3, 4 dk: slayttaki ters dönüşüm tablosunun aynısı.</span></li>
        <li>Create seçiliyken <B>+ Assign</B> → ad "Dolum süresi"; atama Öznitelik <code>Dolum</code> = <code>{g.fill}</code>.
          Create'in çıkışı zaten Hizmet'e bağlı olduğu için yeni Assign kendiliğinden araya girmez: Create'in <B>Sonraki modül</B>'ünü "Dolum süresi",
          Assign'ın <B>Sonraki modül</B>'ünü "Hizmet" yapın.</li>
        <li>"Hizmet" modülü: ad <b>Pompa</b>, eylem Seize Delay Release, kaynak Pompa, süre <code>Dolum</code>; sonraki modül "Çıkış".</li>
        <li><B>Çalıştırma ayarları</B>: Dakika, tekrar 30, tekrar uzunluğu 600 (10 saat), ısınma 0. <B>▶ Çalıştır</B>; raporda <B>Pompa.Queue</B> bekleme süresi ve <B>Pompa</B> kullanımını okuyun.</li>
        <li>İkinci pompa sorusu: modeller listesinde <B>Kopyala</B>, kopyada Pompa kapasitesini 2 yapın; ikisini <B>Senaryo karşılaştırma</B>'da yan yana koyun.</li>
      </Steps>
    </Build>
  );
}

export function NewsBuild() {
  const n = E.news;
  return (
    <Build title="Sıfırdan kendin kur: gazete satıcısı" time="≈ 10 dk">
      <BuildIntro />
      <Steps>
        <li>Kuyruk ve kaynak yok: "Hizmet" modülünü <B>Modülü sil</B> ile silin, sonra <B>Kaynaklar ve çizelgeler</B>'de "Sunucu" satırını ✕ ile silin.</li>
        <li><B>Değişkenler ve iş sıraları</B> → <B>+ Değişken ekle</B>: ad <b>Q</b>, başlangıç değeri <b>70</b> (alınan gazete sayısı).</li>
        <li><b>Create</b> ("Varış"): ad "Gün", varlık tipi Gün, varışlar arası süre <code>1</code>, ilk varış zamanı <code>1</code>, en fazla varış 0. Her gün bir varlık gelir.</li>
        <li>Create seçiliyken <B>+ Assign</B> → ad "Haber günü, talep ve kâr"; atamalar (hepsi Öznitelik):
          <Fields rows={[['Tip', <code>{n.tip}</code>], ['Talep', <code>{n.demand}</code>], ['Satis', <code>{n.sales}</code>], ['Kar', <code>{n.profit}</code>]]} />
          <span className="muted small">
            Tip 1 = iyi, 2 = orta, 3 = kötü haber günü. MN en küçüğü, MX en büyüğü verir; <code>MX(Talep - Q, 0)</code> karşılanamayan talep,
            <code> MX(Q - Talep, 0)</code> artan gazetedir.
          </span></li>
        <li>Assign seçiliyken <B>+ Record</B>: kayıt tipi <b>İfade (Expression)</b>, kaydedilecek ifade <code>Kar</code>, istatistik adı "Günlük kâr (TL)".
          İsterseniz ardından <b>Sayaç (Count)</b> tipinde, artış miktarı <code>Kar</code> olan bir Record daha ekleyin ("Toplam kâr (TL)").
          Son Record'un <B>Sonraki modül</B>'ünü "Çıkış" yapın.</li>
        <li><B>Çalıştırma ayarları</B>: zaman birimi Gün, tekrar 20, tekrar uzunluğu 1000, ısınma 0. <B>▶ Çalıştır</B>; raporun <B>Kullanıcı tanımlı</B> bölümünde günlük kâr ortalamasını okuyun.</li>
        <li><B>Optimizasyon</B> sekmesinde Q'yu 40–100, adım 10 seçip "Günlük kâr (TL) · Ortalama"yı en büyükleyin.</li>
      </Steps>
    </Build>
  );
}
