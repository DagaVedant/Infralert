import { strings } from '../strings';
import { Banner } from './Banner';

// shortcut: the hosted database is seeded with sample hazards, so every hazard screen says so.
// Remove this once the seed rows are deleted and only driver reports remain.
export function SampleNote() {
  return (
    <Banner variant="info">
      <strong>{strings.priority.simulatedLabel}</strong> {strings.priority.simulatedNote}
    </Banner>
  );
}
