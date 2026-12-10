import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import { driveOutboxItems, manualReports, outboxStats } from '../data/mock';
import type { ReportState } from '../data/types';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { formatRelativeDate } from '../lib/format';
import { strings } from '../strings';
import './ReportsScreen.css';

type Filter = 'all' | ReportState;

type ListItem = {
  id: string;
  kind: 'manual' | 'drive';
  title: string;
  subtitle: string;
  state: ReportState;
  updated_at: string;
  error?: string;
};

function stateLabel(state: ReportState): string {
  if (state === 'draft') return strings.reports.stateDraft;
  if (state === 'queued') return strings.reports.stateQueued;
  if (state === 'submitted') return strings.reports.stateSent;
  return strings.reports.stateFailed;
}

function stateIcon(state: ReportState): string {
  if (state === 'draft') return 'edit_note';
  if (state === 'queued') return 'schedule';
  if (state === 'submitted') return 'cloud_done';
  return 'error';
}

function shapeTitle(shape: string, severity: string): string {
  const shapeLabel =
    shape === 'pothole'
      ? strings.category.pothole
      : shape === 'bump'
        ? 'Bump'
        : 'Spike';
  return `${shapeLabel}, ${strings.severity[severity as 'low' | 'medium' | 'high']}`;
}

export function ReportsScreen() {
  const demo = useDemoState();
  const navigate = useNavigate();
  const loading = isLoading(demo);
  const empty = isEmpty(demo);
  const error = isError(demo);
  const offline = isOffline(demo);
  const [filter, setFilter] = useState<Filter>('all');
  const [retrying, setRetrying] = useState<string | null>(null);

  const items = useMemo<ListItem[]>(() => {
    if (empty) return [];
    const manuals: ListItem[] = manualReports.map((r) => ({
      id: r.id,
      kind: 'manual',
      title: strings.report.categoryLabels[r.category],
      subtitle: `${strings.reports.kindManual} - ${formatRelativeDate(r.updated_at)}`,
      state: r.state,
      updated_at: r.updated_at,
      error: r.error,
    }));
    const drives: ListItem[] = driveOutboxItems.map((d) => ({
      id: d.id,
      kind: 'drive',
      title: shapeTitle(d.shape, d.severity),
      subtitle: `${strings.reports.kindDrive} - ${formatRelativeDate(d.updated_at)}`,
      state: d.state,
      updated_at: d.updated_at,
      error: d.error,
    }));
    return [...manuals, ...drives].sort(
      (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
    );
  }, [empty]);

  const filtered = useMemo(() => {
    if (filter === 'all') return items;
    return items.filter((i) => i.state === filter);
  }, [items, filter]);

  if (loading) {
    return (
      <div className="screen">
        <AppBar title={strings.reports.title} centerTitle />
        <div className="screen-scroll">
          <Skeleton rows={7} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <AppBar title={strings.reports.title} centerTitle />
        <div className="screen-scroll">
          <EmptyState
            icon="error"
            title={strings.reports.errorTitle}
            body={strings.reports.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty || items.length === 0) {
    return (
      <div className="screen">
        <AppBar title={strings.reports.title} centerTitle />
        <div className="screen-scroll">
          <EmptyState
            icon="assignment"
            title={strings.reports.emptyTitle}
            body={strings.reports.emptyBody}
            actionLabel={strings.reports.emptyAction}
            onAction={() => navigate('/report')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <AppBar title={strings.reports.title} centerTitle />
      <div className="screen-scroll">
        {offline ? (
          <Banner variant="offline">
            <strong>{strings.reports.offlineTitle}</strong>
            <div>{strings.reports.offlineBody}</div>
          </Banner>
        ) : null}

        <Group>
          <Row title="Outbox" trailing={`${outboxStats.size_kb} KB`} />
          <Row
            title="Last sync"
            trailing={
              outboxStats.last_sync
                ? formatRelativeDate(outboxStats.last_sync)
                : 'Never'
            }
          />
        </Group>

        <div className="reports-filters">
          <Segmented
            label={strings.reports.title}
            value={filter}
            options={[
              { value: 'all', label: strings.reports.filterAll },
              { value: 'draft', label: strings.reports.filterDrafts },
              { value: 'queued', label: strings.reports.filterQueued },
              { value: 'submitted', label: strings.reports.filterSent },
              { value: 'failed', label: strings.reports.filterFailed },
            ]}
            onChange={(v) => setFilter(v as Filter)}
          />
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon="filter_list_off"
            title={strings.reports.emptyTitle}
            body={strings.reports.emptyBody}
            actionLabel={strings.reports.emptyAction}
            onAction={() => navigate('/report')}
          />
        ) : (
          <Group>
            {filtered.map((item) => (
              <Row
                key={item.id}
                title={item.title}
                subtitle={
                  item.error ? `${item.error} - ${item.subtitle}` : item.subtitle
                }
                trailing={
                  item.state === 'failed' ? (
                    <span className="reports-retry">
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={retrying === item.id}
                        onClick={() => {
                          setRetrying(item.id);
                          window.setTimeout(() => setRetrying(null), 900);
                        }}
                      >
                        {strings.reports.retry}
                      </Button>
                    </span>
                  ) : (
                    <span
                      className="reports-state"
                      aria-label={stateLabel(item.state)}
                    >
                      <Icon name={stateIcon(item.state)} size={18} />
                      {stateLabel(item.state)}
                    </span>
                  )
                }
              />
            ))}
          </Group>
        )}
      </div>
    </div>
  );
}
