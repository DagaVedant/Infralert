import { useEffect, useRef, useState } from 'react';
import { strings } from '../strings';
import './PhoneFrame.css';

const W = 390;
const H = 844;
const BEZEL = 12;
const STATUS_H = 48;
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

function clock(): string {
  return new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/ [AP]M$/, '');
}

export function PhoneFrame() {
  const [scale, setScale] = useState(fitScale);
  useEffect(() => {
    const onResize = () => setScale(fitScale());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // the bar belongs to the phone, so it has to follow the screen under it: clock, and dark while driving
  const frame = useRef<HTMLIFrameElement>(null);
  const [time, setTime] = useState(clock);
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const tick = window.setInterval(() => {
      setTime(clock());
      setDark(Boolean(frame.current?.contentDocument?.querySelector('.drive-screen')));
    }, 300);
    return () => window.clearInterval(tick);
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
        <div className={dark ? 'phone-screen phone-screen--dark' : 'phone-screen'} style={{ width: W, height: H }}>
          <div className="phone-status" aria-hidden="true">
            <span className="phone-status__time">{time}</span>
            <svg width="66" height="12" viewBox="0 0 66 12" fill="currentColor">
              <path d="M0 8h3v4H0zM5 6h3v6H5zM10 3h3v9h-3zM15 0h3v12h-3z" />
              <path d="M31 12l-2.600-3.100a4 4 0 015.2 0zM26.500 6.6a7 7 0 019 0l-1.4 1.700a4.800 4.800 0 00-6.200 0zM23.800 3.400a11.200 11.200 0 0114.400 0l-1.400 1.700a9 9 0 00-11.600 0z" />
              <rect x="42.5" y="0.5" width="20" height="11" rx="3" fill="none" stroke="currentColor" opacity="0.4" />
              <rect x="44" y="2" width="15" height="8" rx="1.5" />
              <path d="M64 4v4c1-.3 1.600-1.100 1.600-2S65 4.3 64 4z" opacity="0.4" />
            </svg>
          </div>
          <iframe
            ref={frame}
            className="phone-app"
            title={strings.app.phoneFrameTitle}
            src={src}
            allow="camera; geolocation"
            style={{ width: W, height: H - STATUS_H }}
          />
        </div>
        <span className="phone-island" aria-hidden="true" />
      </div>
    </div>
  );
}
