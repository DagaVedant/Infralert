import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Skeleton } from '../components/Skeleton';
import { isEmpty, isError, isLoading, useDemoState } from '../lib/demoState';
import { strings } from '../strings';
import './OnboardingScreen.css';

const STEPS = strings.onboarding.steps;

function OnboardingArt({ step }: { step: number }) {
  if (step === 0) {
    return (
      <svg
        className="onboarding-art"
        viewBox="0 0 320 180"
        role="img"
        aria-label="Yellow warning diamond over a highway green sign panel"
      >
        <rect x="24" y="48" width="180" height="84" rx="10" fill="var(--sign)" />
        <rect
          x="30"
          y="54"
          width="168"
          height="72"
          rx="7"
          fill="none"
          stroke="var(--on-sign)"
          strokeWidth="2"
        />
        <text
          x="48"
          y="92"
          fill="var(--on-sign)"
          fontFamily="Overpass, system-ui, sans-serif"
          fontSize="18"
          fontWeight="800"
        >
          RoadWatch
        </text>
        <text
          x="48"
          y="114"
          fill="rgba(255,255,255,0.92)"
          fontFamily="Overpass, system-ui, sans-serif"
          fontSize="13"
        >
          watches the road
        </text>
        <polygon
          points="236,28 292,84 236,140 180,84"
          fill="var(--warn)"
          stroke="var(--ink)"
          strokeWidth="3"
        />
        <path
          d="M220 92 C228 78, 244 78, 252 92 C244 106, 228 106, 220 92 Z"
          fill="var(--ink)"
        />
      </svg>
    );
  }

  if (step === 1) {
    return (
      <svg
        className="onboarding-art"
        viewBox="0 0 320 180"
        role="img"
        aria-label="Warning diamond beside a motion trace that dips and rebounds"
      >
        <polygon
          points="70,24 126,80 70,136 14,80"
          fill="var(--warn)"
          stroke="var(--ink)"
          strokeWidth="3"
        />
        <path
          d="M54 88 C62 74, 78 74, 86 88 C78 102, 62 102, 54 88 Z"
          fill="var(--ink)"
        />
        <rect
          x="148"
          y="36"
          width="148"
          height="108"
          rx="12"
          fill="var(--surface)"
          stroke="color-mix(in srgb, var(--ink) 20%, transparent)"
        />
        <line
          x1="164"
          y1="90"
          x2="280"
          y2="90"
          stroke="color-mix(in srgb, var(--ink) 28%, transparent)"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
        <polyline
          points="164,78 188,76 208,74 228,110 248,70 268,74 280,72"
          fill="none"
          stroke="var(--ink)"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <text
          x="164"
          y="128"
          fill="var(--muted)"
          fontFamily="Overpass, system-ui, sans-serif"
          fontSize="12"
          fontWeight="600"
        >
          same shape, several trips
        </text>
      </svg>
    );
  }

  return (
    <svg
      className="onboarding-art"
      viewBox="0 0 320 180"
      role="img"
      aria-label="Sign panel listing what leaves the phone, with a short trace snippet"
    >
      <rect x="28" y="28" width="200" height="124" rx="10" fill="var(--sign)" />
      <rect
        x="34"
        y="34"
        width="188"
        height="112"
        rx="7"
        fill="none"
        stroke="var(--on-sign)"
        strokeWidth="2"
      />
      <text
        x="48"
        y="64"
        fill="var(--on-sign)"
        fontFamily="Overpass, system-ui, sans-serif"
        fontSize="15"
        fontWeight="800"
      >
        Leaves the phone
      </text>
      <text
        x="48"
        y="88"
        fill="rgba(255,255,255,0.92)"
        fontFamily="Overpass, system-ui, sans-serif"
        fontSize="13"
      >
        event snippets
      </text>
      <text
        x="48"
        y="108"
        fill="rgba(255,255,255,0.92)"
        fontFamily="Overpass, system-ui, sans-serif"
        fontSize="13"
      >
        optional blurred photo
      </text>
      <text
        x="48"
        y="128"
        fill="rgba(255,255,255,0.92)"
        fontFamily="Overpass, system-ui, sans-serif"
        fontSize="13"
      >
        passes and votes
      </text>
      <polyline
        points="248,48 268,52 280,90 292,46 308,50"
        fill="none"
        stroke="var(--ink)"
        strokeWidth="2.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function OnboardingScreen() {
  const state = useDemoState();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state);
  const total = STEPS.length;
  const current = STEPS[step] ?? STEPS[0];
  const last = step >= total - 1;

  if (loading) {
    return (
      <div className="screen onboarding-screen">
        <div className="screen-scroll">
          <Skeleton rows={6} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen onboarding-screen">
        <div className="screen-scroll">
          <Banner variant="error">
            <strong>{strings.onboarding.errorTitle}</strong>
            <div>{strings.onboarding.errorBody}</div>
          </Banner>
          <EmptyState
            icon="error"
            title={strings.onboarding.errorTitle}
            body={strings.onboarding.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty) {
    return (
      <div className="screen onboarding-screen">
        <div className="screen-scroll">
          <EmptyState
            icon="map"
            title={strings.onboarding.emptyTitle}
            body={strings.onboarding.emptyBody}
            actionLabel={strings.common.emptyAction}
            onAction={() => navigate('/map')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="screen onboarding-screen">
      <div className="screen-scroll">
        <OnboardingArt step={step} />
        <div className="onboarding-copy">
          <p className="onboarding-brand">{strings.onboarding.brand}</p>
          <h1 className="onboarding-title">{current.title}</h1>
          <p className="onboarding-body">{current.body}</p>
        </div>

        <div
          className="onboarding-dots"
          role="tablist"
          aria-label={strings.onboarding.stepProgress(step + 1, total)}
        >
          {STEPS.map((_, i) => (
            <span
              key={i}
              className="onboarding-dot"
              aria-current={i === step ? 'true' : undefined}
            />
          ))}
        </div>

        <div className="onboarding-actions">
          {step === 0 ? (
            <>
              <Button variant="primary" onClick={() => setStep(1)}>
                {strings.onboarding.next}
              </Button>
              <Button variant="plain" onClick={() => navigate('/map')}>
                {strings.onboarding.skip}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="primary"
                onClick={() => {
                  if (last) navigate('/map');
                  else setStep((s) => s + 1);
                }}
              >
                {last ? strings.onboarding.start : strings.onboarding.next}
              </Button>
              <div className="onboarding-actions__row">
                <Button variant="secondary" onClick={() => setStep((s) => Math.max(0, s - 1))}>
                  {strings.onboarding.back}
                </Button>
                <Button variant="plain" onClick={() => navigate('/map')}>
                  {strings.onboarding.skip}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
