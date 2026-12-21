import { Group } from '../../components/Group';
import type { PotholeSizeBand } from '../../data/types';
import { explainDetection } from '../../lib/vision/detectionExplain';
import { strings } from '../../strings';
import './DetectionExplain.css';

type Props = {
  modelClass: string | null;
  modelConf: number | null;
  box?: { x: number; y: number; w: number; h: number };
  sizeBand?: PotholeSizeBand;
};

/** Shows the saved camera box and why the detection was or was not counted. */
export function DetectionExplain({ modelClass, modelConf, box, sizeBand }: Props) {
  const s = strings.tripReview;
  const verdict = explainDetection(modelClass, modelConf);

  if (modelClass === null) {
    return (
      <Group heading={s.explainHeading}>
        <p className="detection-explain__text">{s.explainMotionOnly}</p>
      </Group>
    );
  }
  if (!verdict) {
    return (
      <Group heading={s.explainHeading}>
        <p className="detection-explain__text">{s.explainNoConfidence}</p>
      </Group>
    );
  }

  const confidence = verdict.confidence.toFixed(2);
  const threshold = verdict.threshold.toFixed(2);
  const tagBelow = box !== undefined && box.y < 0.12;

  return (
    <Group heading={s.explainHeading}>
      <div className="detection-explain">
        {box ? (
          <figure className="det-photo detection-explain__frame" role="img" aria-label={s.explainBoxLabel}>
            <div
              className="det-photo__box"
              style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
            >
              <span className={`det-photo__tag ${tagBelow ? 'det-photo__tag--below' : ''}`}>
                {`${strings.category[verdict.category]} ${confidence}`}
              </span>
            </div>
          </figure>
        ) : (
          <p className="detection-explain__text">{s.explainNoBox}</p>
        )}
        <p className="detection-explain__text">{s.explainConfidence(confidence)}</p>
        <p className="detection-explain__text">
          {verdict.counted
            ? s.explainCounted(strings.category[verdict.category].toLowerCase(), threshold)
            : s.explainNotCounted(strings.category[verdict.category].toLowerCase(), threshold)}
        </p>
        {modelClass === 'pothole' ? (
          <p className="detection-explain__text">
            {sizeBand && sizeBand !== 'unknown'
              ? s.sizeKnown(s.sizeBands[sizeBand])
              : s.sizeUnknown}
          </p>
        ) : null}
      </div>
    </Group>
  );
}
