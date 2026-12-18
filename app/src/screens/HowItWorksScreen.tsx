import { AppBar } from '../components/AppBar';
import { modelEvaluation as m } from '../data/modelEvaluation';
import { strings } from '../strings';

export function HowItWorksScreen() {
  const t = strings.howItWorks;
  return (
    <div className="screen">
      <AppBar showBack />
      <div className="screen-scroll" style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s3)' }}>
        <h1>{t.title}</h1>
        {t.sections.map((section) => (
          <section key={section.heading} style={{ display: 'grid', gap: 'var(--s2)' }}>
            <h2>{section.heading}</h2>
            {section.paragraphs.map((p) => (
              <p key={p}>{p}</p>
            ))}
            {section.heading === t.sections[1].heading ? (
              <>
                <p>{t.modelThreshold(m.confidenceThreshold.toFixed(2))}</p>
                <p>{t.precision(m.overallPrecision, m.heldOutImages, m.countryCount)}</p>
                <p>{t.recall(m.overallRecall)}</p>
                <p>{t.us(m.usTestImages, m.usCrackPrecision, m.czechPrecision, m.czechRecall)}</p>
              </>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}
