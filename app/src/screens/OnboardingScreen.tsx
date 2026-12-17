import { categoryPaths } from '../components/hazardIcons';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { DetectionPhoto } from '../components/DetectionPhoto';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Row } from '../components/Row';
import { usePermissionStates } from '../lib/permissions';
import { Skeleton } from '../components/Skeleton';
import { Trace } from '../components/Trace';
import { VehiclePicker } from '../components/VehiclePicker';
import { photos } from '../data/photos';
import { isEmpty, isError, isLoading, useDemoState } from '../lib/demoState';
import { markOnboardingFinished } from '../lib/onboarding';
import { getVehicleType, setVehicleType } from '../lib/vehicleProfile';
import type { VehicleType } from '../data/types';
import { strings } from '../strings';
import './OnboardingScreen.css';

function finishAndGo(navigate: (path: string) => void) {
  markOnboardingFinished();
  navigate('/map');
}

const STEPS = strings.onboarding.steps;
const VEHICLE_STEP = STEPS.length - 1;
const PERMISSION_STEP = VEHICLE_STEP - 1;
const VERIFY_TRACE = [0.08, 0.05, 0.02, -0.55, 0.42, 0.1, 0.04];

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
          Infralert
        </text>
        <text
          x="48"
          y="114"
          fill="var(--on-sign)"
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
        <g
          transform="translate(209.6 59.6) scale(2.2)"
          color="var(--ink)"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          dangerouslySetInnerHTML={{ __html: categoryPaths.pothole }}
        />
      </svg>
    );
  }

  if (step === 1) {
    return (
      <div className="onboarding-verify" aria-label="Verified pothole photo beside a motion trace">
        <DetectionPhoto photo={photos.closeup} label="pothole 0.82" />
        <div className="onboarding-verify__trace">
          <Trace samples={VERIFY_TRACE} width={160} height={72} label="Motion trace" />
          <p className="onboarding-verify__caption">same shape, several trips</p>
        </div>
      </div>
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
        fill="var(--on-sign)"
        fontFamily="Overpass, system-ui, sans-serif"
        fontSize="13"
      >
        event snippets
      </text>
      <text
        x="48"
        y="108"
        fill="var(--on-sign)"
        fontFamily="Overpass, system-ui, sans-serif"
        fontSize="13"
      >
        passes and votes
      </text>
      <text
        x="48"
        y="128"
        fill="var(--on-sign)"
        fontFamily="Overpass, system-ui, sans-serif"
        fontSize="13"
      >
        no report photos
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

function PermissionHelp() {
  const states = usePermissionStates(true);
  return (
    <>
      <Group heading={strings.onboarding.permissionsHeading}>
        {strings.onboarding.permissions.map((item) => (
          <Row
            key={item.key}
            title={item.title}
            subtitle={
              <>
                {item.why}
                <br />
                {item.denied}
              </>
            }
            trailing={states?.[item.key] === 'off' ? strings.onboarding.blocked : undefined}
          />
        ))}
      </Group>
      <section>
        <h2 className="group__heading">{strings.onboarding.mountHeading}</h2>
        <ul className="onboarding-mount">
          {strings.onboarding.mount.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
    </>
  );
}

export function OnboardingScreen() {
  const state = useDemoState();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [vehicle, setVehicle] = useState<VehicleType>(getVehicleType);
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
      <div className="screen-scroll onboarding-layout">
        <div className="onboarding-main">
          {step >= PERMISSION_STEP ? null : <OnboardingArt step={step} />}
          <div className="onboarding-copy">
            <h1 className="onboarding-title">{current.title}</h1>
            <p className="onboarding-body">{current.body}</p>
          </div>
          {step === PERMISSION_STEP ? <PermissionHelp /> : null}
          {step === VEHICLE_STEP ? (
            <VehiclePicker
              value={vehicle}
              onChange={(type) => {
                setVehicle(type);
                setVehicleType(type);
              }}
            />
          ) : null}
        </div>

        <div className="onboarding-controls">
          <div
            className="onboarding-dots"
            role="group"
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
                <Button variant="plain" onClick={() => finishAndGo(navigate)}>
                  {strings.onboarding.skip}
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  onClick={() => {
                    if (last) {
                      setVehicleType(vehicle);
                      finishAndGo(navigate);
                    }
                    else setStep((s) => s + 1);
                  }}
                >
                  {last ? strings.onboarding.start : strings.onboarding.next}
                </Button>
                <div className="onboarding-actions__row">
                  <Button variant="secondary" onClick={() => setStep((s) => Math.max(0, s - 1))}>
                    {strings.onboarding.back}
                  </Button>
                  <Button variant="plain" onClick={() => finishAndGo(navigate)}>
                    {strings.onboarding.skip}
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
