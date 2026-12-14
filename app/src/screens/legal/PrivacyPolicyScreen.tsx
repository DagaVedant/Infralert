import { AppBar } from '../../components/AppBar';
import { strings } from '../../strings';

export function PrivacyPolicyScreen() {
  return (
    <div className="screen">
      <AppBar showBack />
      <div
        className="screen-scroll"
        style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s3)' }}
      >
        <h1>{strings.legal.privacyTitle}</h1>
        {strings.legal.privacySections.map(({ heading, body }) => (
          <section key={heading} aria-labelledby={`privacy-${heading.toLowerCase().replaceAll(' ', '-')}`}>
            <h2 id={`privacy-${heading.toLowerCase().replaceAll(' ', '-')}`}>{heading}</h2>
            <p>{body}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
