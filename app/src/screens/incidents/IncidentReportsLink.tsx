import { useEffect, useState } from 'react';
import { Group } from '../../components/Group';
import { Icon } from '../../components/Icon';
import { Row } from '../../components/Row';
import { INCIDENTS_CHANGED, listIncidents } from '../../lib/incidentReports';
import { strings } from '../../strings';

/** Link to the incident reports kept on this phone. Hidden when there are none. */
export function IncidentReportsLink() {
  const [count, setCount] = useState(() => listIncidents().length);

  useEffect(() => {
    const refresh = () => setCount(listIncidents().length);
    window.addEventListener(INCIDENTS_CHANGED, refresh);
    return () => window.removeEventListener(INCIDENTS_CHANGED, refresh);
  }, []);

  if (count === 0) return null;
  return (
    <Group>
      <Row
        to="/reports/incidents"
        leading={<Icon name="car_crash" />}
        title={strings.incident.listRow(count)}
        chevron
      />
    </Group>
  );
}
