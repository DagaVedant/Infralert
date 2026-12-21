import { languageTag } from '../../lib/format';
import { useEffect, useState } from 'react';
import { AppBar } from '../../components/AppBar';
import { EmptyState } from '../../components/EmptyState';
import { Group } from '../../components/Group';
import { Icon } from '../../components/Icon';
import { Row } from '../../components/Row';
import { INCIDENTS_CHANGED, listIncidents } from '../../lib/incidentReports';
import { strings } from '../../strings';
import './IncidentReportsScreen.css';

export function formatIncidentTime(iso: string): string {
  return new Intl.DateTimeFormat(languageTag(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

export function IncidentReportsScreen() {
  const [reports, setReports] = useState(listIncidents);

  useEffect(() => {
    const refresh = () => setReports(listIncidents());
    window.addEventListener(INCIDENTS_CHANGED, refresh);
    return () => window.removeEventListener(INCIDENTS_CHANGED, refresh);
  }, []);

  return (
    <div className="screen">
      <AppBar title={strings.incident.listTitle} showBack />
      <div className="screen-scroll">
        {reports.length === 0 ? (
          <EmptyState icon="car_crash" title={strings.incident.emptyTitle} body={strings.incident.emptyBody} />
        ) : (
          <Group>
            {reports.map((report) => (
              <Row
                key={report.id}
                to={`/reports/incidents/${report.id}`}
                leading={<Icon name="car_crash" />}
                title={strings.incident.rowTitle(formatIncidentTime(report.createdAt))}
                subtitle={`${strings.vehicle.types[report.vehicleType]}, ${strings.incident.forceValue(report.peakG)}`}
                chevron
              />
            ))}
          </Group>
        )}
        <p className="incident-note">{strings.incident.disclaimer}</p>
      </div>
    </div>
  );
}
