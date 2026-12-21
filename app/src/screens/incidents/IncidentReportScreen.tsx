import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AppBar } from '../../components/AppBar';
import { Banner } from '../../components/Banner';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { EmptyState } from '../../components/EmptyState';
import { Group } from '../../components/Group';
import { Row } from '../../components/Row';
import { formatAccuracy, formatRelativeDate, formatSpeed } from '../../lib/format';
import { lookUpIncidentDetails } from '../../lib/incidentLookup';
import { deleteIncident, getIncident, incidentValue, type IncidentReport } from '../../lib/incidentReports';
import { strings } from '../../strings';
import { formatIncidentTime } from './IncidentReportsScreen';
import './IncidentReportsScreen.css';

const s = strings.incident;

function weatherText(report: IncidentReport, looking: boolean): string {
  if (looking && report.weather === undefined) return s.lookingUp;
  return incidentValue(report.weather, (w) =>
    s.weatherValue(
      w.summary,
      w.temperatureC === null ? s.unknown : `${Math.round(w.temperatureC)} °C`,
      w.precipitationMm === null ? s.unknown : `${w.precipitationMm} mm`,
    ),
  );
}

export function IncidentReportScreen() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [report, setReport] = useState<IncidentReport | null>(() => getIncident(id));
  const [looking, setLooking] = useState(false);
  const [lookupError, setLookupError] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const current = getIncident(id);
    setReport(current);
    if (!current || current.lookedUpAt || current.lat === null || current.lon === null) return;
    const controller = new AbortController();
    setLooking(true);
    setLookupError(false);
    lookUpIncidentDetails(id, controller.signal)
      .then((updated) => {
        if (!controller.signal.aborted && updated) setReport(updated);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLookupError(true);
          setReport(getIncident(id));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLooking(false);
      });
    return () => controller.abort();
  }, [id]);

  if (!report) {
    return (
      <div className="screen">
        <AppBar title={s.title} showBack />
        <div className="screen-scroll">
          <EmptyState
            icon="search_off"
            title={s.notFoundTitle}
            body={s.notFoundBody}
            actionLabel={s.listTitle}
            onAction={() => navigate('/reports/incidents')}
          />
        </div>
      </div>
    );
  }

  const roadText = looking && report.roadName === undefined ? s.lookingUp : incidentValue(report.roadName, (r) => r);
  const historyText =
    looking && report.hazardHistory === undefined
      ? s.lookingUp
      : report.lookedUpAt
        ? report.hazardHistory
          ? s.historyValue(formatRelativeDate(report.hazardHistory.firstSeen), report.hazardHistory.trips)
          : s.historyNone
        : s.unknown;

  return (
    <div className="screen">
      <AppBar title={s.title} showBack />
      <div className="screen-scroll">
        {report.lat !== null ? <p className="incident-note">{s.lookupNotice}</p> : null}
        {lookupError ? <Banner variant="error">{s.lookupFailed}</Banner> : null}

        <Group>
          <Row title={s.fieldDate} subtitle={formatIncidentTime(report.createdAt)} />
          <Row
            title={s.fieldLocation}
            subtitle={
              report.lat === null || report.lon === null
                ? s.unknown
                : `${report.lat.toFixed(5)}, ${report.lon.toFixed(5)}`
            }
          />
          <Row title={s.fieldAccuracy} subtitle={incidentValue(report.accuracyM, (m) => s.accuracyValue(formatAccuracy(m)))} />
          <Row title={s.fieldRoad} subtitle={roadText} />
          <Row title={s.fieldLane} subtitle={incidentValue(report.lane, (lane) => s.lanes[lane])} />
          <Row title={s.fieldSpeed} subtitle={incidentValue(report.speedKmh, (kmh) => formatSpeed(kmh))} />
          <Row title={s.fieldVehicle} subtitle={strings.vehicle.types[report.vehicleType]} />
          <Row title={s.fieldPeak} subtitle={s.forceValue(report.peakG)} />
          <Row title={s.fieldTrough} subtitle={s.forceValue(report.troughG)} />
          <Row title={s.fieldShape} subtitle={incidentValue(report.shape, (shape) => s.shapes[shape])} />
          <Row title={s.fieldWeather} subtitle={weatherText(report, looking)} />
          <Row title={s.fieldHistory} subtitle={historyText} />
        </Group>

        <Group heading={s.fieldPhoto}>
          {report.photo ? (
            <img className="incident-photo" src={report.photo} alt={s.photoAlt} />
          ) : (
            <Row title={s.noPhoto} />
          )}
        </Group>

        <p className="incident-note">{s.disclaimer}</p>

        <div className="incident-actions no-print">
          <Button variant="primary" onClick={() => window.print()}>
            {s.print}
          </Button>
          {confirmDelete ? (
            <Dialog
              className="incident-confirm"
              role="alertdialog"
              label={s.deleteConfirm}
              onClose={() => setConfirmDelete(false)}
            >
              <p>{s.deleteConfirm}</p>
              <Button
                variant="destructive"
                onClick={() => {
                  deleteIncident(report.id);
                  navigate('/reports/incidents', { replace: true });
                }}
              >
                {s.deleteYes}
              </Button>
              <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                {s.deleteNo}
              </Button>
            </Dialog>
          ) : (
            <Button variant="secondary" onClick={() => setConfirmDelete(true)}>
              {s.delete}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
