/**
 * Açılış ekranı: program açılınca TÜRGEN kapağı 3 saniye gösterilir, sonra yumuşakça kaybolur.
 * Tıklayınca veya bir tuşa basınca hemen kapanır. Yalnız ilk açılışta görünür (oturum boyunca bir kez).
 */
import { useEffect, useState } from 'react';
import kapak from '../../assets/cover.jpg';

let shown = false;

export function Splash({ ms = 3000 }: { ms?: number }) {
  const [phase, setPhase] = useState<'on' | 'fade' | 'off'>(shown ? 'off' : 'on');
  useEffect(() => {
    if (phase === 'off') return;
    shown = true;
    const close = () => setPhase((p) => (p === 'on' ? 'fade' : p));
    const t1 = setTimeout(close, ms);
    window.addEventListener('keydown', close);
    return () => { clearTimeout(t1); window.removeEventListener('keydown', close); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (phase !== 'fade') return;
    const t = setTimeout(() => setPhase('off'), 450);
    return () => clearTimeout(t);
  }, [phase]);
  if (phase === 'off') return null;
  return (
    <div className={'splash' + (phase === 'fade' ? ' fade' : '')} onClick={() => setPhase('fade')} role="img" aria-label="TÜRGEN Simülasyon Yazılımı — İstanbul Üniversitesi">
      <img src={kapak} alt="" draggable={false} />
    </div>
  );
}

export { kapak };
