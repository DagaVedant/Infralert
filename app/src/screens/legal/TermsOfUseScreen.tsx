import { AppBar } from '../../components/AppBar';
import { strings } from '../../strings';

export function TermsOfUseScreen() {
  return (
    <div className="screen">
      <AppBar showBack />
      <div className="screen-scroll" style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s3)' }}>
        <h1>{strings.legal.termsTitle}</h1>
        {strings.legal.termsParagraphs.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
    </div>
  );
}
