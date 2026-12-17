import { AppBar } from '../components/AppBar';
import { modelEvaluation as m } from '../data/modelEvaluation';
import { howItWorksStrings as t } from './HowItWorksScreen.strings';

export function HowItWorksScreen() {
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
                <p>
                  Results are from photo tests at a confidence threshold of {m.confidenceThreshold.toFixed(2)}. The app counts a pothole from 0.30 and a crack from 0.40.
                </p>
                <p>
                  Precision is {m.overallPrecision} on {m.heldOutImages} held-out test images from {m.countryCount} countries.
                  When it flags damage, it is right about that often.
                </p>
                <p>
                  Recall is only {m.overallRecall}. It misses many instances of damage in a single frame.
                </p>
                <p>
                  On {m.usTestImages} US test images, crack precision is {m.usCrackPrecision}. On the separate Czech split,
                  precision is {m.czechPrecision} and recall is {m.czechRecall}, so it works worse on roads that look unlike its training data.
                </p>
              </>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}
