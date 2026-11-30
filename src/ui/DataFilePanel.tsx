import { useState } from 'react';
import { Callout } from './components';
import { applySnapshot, dataFile, DataFileState, keyLabel, parseSnapshot, snapshot, supported, useDataFile } from './datafile';
import { downloadJSON } from './store';

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'medium' }) : '—');

const STATUS: Record<DataFileState['status'], { label: string; tone: 'good' | 'warn' | 'bad' | 'off' }> = {
  bagli: { label: 'Veri dosyası bağlı', tone: 'good' },
  izin: { label: 'Veri dosyası: izin gerekli', tone: 'warn' },
  cakisma: { label: 'Veri dosyası: seçim gerekli', tone: 'warn' },
  hata: { label: 'Veri dosyası: hata', tone: 'bad' },
  yok: { label: 'Veri dosyası yok', tone: 'off' },
  desteklenmiyor: { label: 'Veriler yalnız tarayıcıda', tone: 'off' },
};

/** Üst çubuktaki durum göstergesi */
export function DataFileChip({ onClick }: { onClick: () => void }) {
  const s = useDataFile();
  const st = STATUS[s.status];
  const title = s.status === 'bagli'
    ? `${s.fileName} · son kayıt ${time(s.lastWrite)}${s.pending ? ' · kaydediliyor…' : ''}`
    : st.label;
  return (
    <button className={`df-chip ${st.tone}`} onClick={onClick} title={title}>
      <span className="df-dot" />{s.status === 'bagli' ? (s.pending ? 'Kaydediliyor…' : 'Kaydedildi') : 'Veri dosyası'}
    </button>
  );
}

/** Dikkat gerektiren durumlarda sayfanın üstünde görünen şerit */
export function DataFileBanner() {
  const s = useDataFile();
  if (s.status === 'izin') {
    return (
      <div className="df-banner no-print">
        <span>Verileriniz <b>{s.fileName}</b> dosyasına kaydediliyor. Tarayıcı güvenliği gereği bu oturum için izin verin.</span>
        <button className="btn primary sm" onClick={() => dataFile.grant()}>Veri dosyasına bağlan</button>
      </div>
    );
  }
  if (s.status === 'cakisma' && s.fileSnapshot) {
    const f = s.fileSnapshot;
    const local = snapshot();
    return (
      <div className="df-banner warn no-print">
        <span>
          <b>{s.fileName}</b> dosyasındaki veriler (kayıt: {time(f.savedAt)}) bu tarayıcıdakilerden farklı. Hangisi geçerli olsun?
          <span className="muted small"> Dosya: {fmtSummary(f.summary)} · Tarayıcı: {fmtSummary(local.summary)}</span>
        </span>
        <button className="btn sm" onClick={() => { if (confirm('Tarayıcıdaki veriler dosyadakilerle değiştirilecek. Devam edilsin mi?')) dataFile.useFile(); }}>Dosyadakini kullan</button>
        <button className="btn sm" onClick={() => { if (confirm('Dosyanın içeriği tarayıcıdaki verilerle değiştirilecek. Devam edilsin mi?')) dataFile.useBrowser(); }}>Tarayıcıdakini dosyaya yaz</button>
      </div>
    );
  }
  if (s.status === 'hata') {
    return (
      <div className="df-banner bad no-print">
        <span>{s.error} Veriler tarayıcıda korunuyor.</span>
        <button className="btn sm" onClick={() => dataFile.grant()}>Yeniden dene</button>
      </div>
    );
  }
  return null;
}

const fmtSummary = (s: Record<string, number>) => Object.entries(s).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(', ') || 'boş';

/** Ayarlar sayfasındaki veri dosyası bölümü */
export function DataFileSettings() {
  const s = useDataFile();
  const [msg, setMsg] = useState('');
  const snap = snapshot();
  const importFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        const data = parseSnapshot(await f.text());
        if (confirm(`"${f.name}" yüklensin mi? (${fmtSummary(data.summary)})\nTarayıcıdaki mevcut veriler bu dosyadakilerle değiştirilecek.`)) applySnapshot(data);
      } catch (e) {
        setMsg((e as Error).message);
      }
    };
    input.click();
  };

  return (
    <section className="panel">
      <h2>Veri dosyası</h2>
      <p className="muted small">
        Tüm kayıtlarınız (projeler, benzetim modelleri, bulanık sistemler, karar problemleri, arşiv, hisse defteri, ayarlar) tek bir
        okunabilir <code>.json</code> dosyasında tutulabilir. Dosya bağlıyken her değişiklik birkaç saniye içinde otomatik kaydedilir;
        dosyayı kopyalayarak yedekleyebilir, başka bilgisayara taşıyabilirsiniz.
      </p>

      {supported ? (
        <>
          <div className="df-status">
            <span className={`df-chip static ${STATUS[s.status].tone}`}><span className="df-dot" />{STATUS[s.status].label}</span>
            {s.fileName && <span>Dosya: <b>{s.fileName}</b></span>}
            {s.status === 'bagli' && <span className="muted small">Son kayıt: {time(s.lastWrite)}{s.pending ? ' · kaydediliyor…' : ''}</span>}
          </div>
          <div className="row gap wrap">
            {(s.status === 'yok' || s.status === 'hata') && (
              <>
                <button className="btn primary" onClick={() => dataFile.createNew()}>Yeni veri dosyası oluştur</button>
                <button className="btn" onClick={() => dataFile.openExisting()}>Var olan veri dosyasını aç</button>
              </>
            )}
            {s.status === 'izin' && <button className="btn primary" onClick={() => dataFile.grant()}>Veri dosyasına bağlan</button>}
            {s.status === 'bagli' && (
              <>
                <button className="btn" onClick={() => dataFile.saveNow()}>Şimdi kaydet</button>
                <button className="btn ghost" onClick={() => dataFile.openExisting()}>Başka dosya seç</button>
              </>
            )}
            {s.fileName && <button className="btn ghost danger" onClick={() => { if (confirm('Dosya bağlantısı kaldırılsın mı? (Dosya silinmez; veriler tarayıcıda kalır.)')) dataFile.disconnect(); }}>Bağlantıyı kaldır</button>}
          </div>
          <Callout title="Önerilen yer">
            Dosyayı programın yanındaki <code>veri</code> klasörüne kaydedin (ör. <code>…\MUHENDISLIK EKONOMISI\veri\muhendislik-verileri.json</code>)
            veya yedeklenen bir klasöre (OneDrive, Google Drive). Program dosyanın yerini hatırlar; tarayıcı güvenliği gereği
            her açılışta "Veri dosyasına bağlan" ile tek tıklık izin istenir.
          </Callout>
        </>
      ) : (
        <Callout tone="warn">
          Bu tarayıcı dosyaya doğrudan yazmayı desteklemiyor (Chrome veya Edge destekler). Verileriniz tarayıcıda tutuluyor;
          aşağıdaki düğmelerle dosyaya aktarıp yedekleyebilirsiniz.
        </Callout>
      )}

      <h3>Elle dışa / içe aktarma</h3>
      <div className="row gap wrap">
        <button className="btn ghost" onClick={() => downloadJSON(`muhendislik-verileri-${new Date().toISOString().slice(0, 10)}.json`, snapshot())}>Tüm verileri dosyaya indir</button>
        <button className="btn ghost" onClick={importFile}>Dosyadan yükle</button>
      </div>
      {msg && <p className="expr-err">{msg}</p>}

      <h3>Şu anki veriler</h3>
      <table className="data compact">
        <tbody>
          {Object.entries(snap.data).sort(([a], [b]) => keyLabel(a).localeCompare(keyLabel(b), 'tr')).map(([k]) => (
            <tr key={k}><td>{keyLabel(k)}</td><td>{snap.summary[keyLabel(k)]}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
