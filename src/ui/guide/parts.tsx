/** Eğitim derslerinin ortak yapı taşları */
import type { ReactNode } from 'react';

export function Steps({ children }: { children: ReactNode }) {
  return <ol className="guide-steps">{children}</ol>;
}
export function Expect({ children }: { children: ReactNode }) {
  return <div className="guide-expect"><div className="guide-tag">Ne görmelisiniz</div>{children}</div>;
}
export function Concept({ title, children }: { title: string; children: ReactNode }) {
  return <div className="guide-concept"><div className="guide-tag">Kavram · {title}</div>{children}</div>;
}
export function Exercise({ q, children }: { q: ReactNode; children: ReactNode }) {
  return (
    <details className="guide-ex">
      <summary><span className="guide-tag">Alıştırma</span> {q}</summary>
      <div className="guide-answer">{children}</div>
    </details>
  );
}
/** Programdaki düğme / alan adı */
export const B = ({ children }: { children: ReactNode }) => <b className="ui-label">{children}</b>;

/** "Sıfırdan kendin kur" bölümü: modeli boş iskeletten adım adım kurdurur */
export function Build({ title, time, children }: { title: string; time?: string; children: ReactNode }) {
  return (
    <details className="guide-ex guide-build">
      <summary><span className="guide-tag">Uygulama</span> {title}{time && <span className="muted small"> · {time}</span>}</summary>
      <div className="guide-answer">{children}</div>
    </details>
  );
}

/** Modül ayar tablosu: [alan, değer] satırları */
export function Fields({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <div className="table-wrap">
      <table className="data guide-fields"><tbody>{rows.map(([a, b], k) => <tr key={k}><td>{a}</td><td>{b}</td></tr>)}</tbody></table>
    </div>
  );
}
