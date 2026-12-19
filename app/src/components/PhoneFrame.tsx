import { useEffect, useState } from 'react';
import { strings } from '../strings';
import './PhoneFrame.css';

const W = 390;
const H = 844;
const BEZEL = 12;
const STATUS_H = 44;
const MARGIN = 32;

/** Wide, mouse-driven screens get the app inside a phone, everything else gets the app itself. */
export function shouldFrame(): boolean {
  if (window.self !== window.top) return false;
  if (new URLSearchParams(window.location.search).has('embed')) return false;
  return window.matchMedia('(min-width: 820px) and (pointer: fine)').matches;
}

function fitScale(): number {
  return Math.min(1, (window.innerHeight - MARGIN * 2) / (H + BEZEL * 2));
}

export function PhoneFrame() {
  const [scale, setScale] = useState(fitScale);
  useEffect(() => {
    const onResize = () => setScale(fitScale());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const src = `${window.location.pathname}?embed=1${window.location.hash}`;
  return (
    <div className="phone-stage">
      <div
        className="phone"
        style={{
          width: W + BEZEL * 2,
          height: H + BEZEL * 2,
          transform: `translate(-50%, -50%) scale(${scale})`,
        }}
      >
        <iframe
          className="phone-screen"
          title={strings.app.phoneFrameTitle}
          src={src}
          allow="camera; geolocation"
          style={{ width: W, height: H - STATUS_H }}
        />
        <span className="phone-island" aria-hidden="true" />
      </div>
    </div>
  );
}
