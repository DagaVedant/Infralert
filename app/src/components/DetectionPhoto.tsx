import type { RoadPhoto } from '../data/photos';

type Props = {
  photo: RoadPhoto;
  /** Text on the box tag, e.g. "pothole 0.82". Omit for no box. */
  label?: string;
  className?: string;
};

/** A real road photo with a YOLO-style bounding box around the labeled pothole. */
export function DetectionPhoto({ photo, label, className }: Props) {
  const { x, y, w, h } = photo.box;
  return (
    <figure className={`det-photo ${className ?? ''}`}>
      <img src={photo.src} alt={photo.alt} loading="lazy" decoding="async" />
      {label ? (
        <div
          className="det-photo__box"
          style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}
          aria-hidden="true"
        >
          <span className={`det-photo__tag ${y < 0.12 ? 'det-photo__tag--below' : ''}`}>{label}</span>
        </div>
      ) : null}
    </figure>
  );
}
