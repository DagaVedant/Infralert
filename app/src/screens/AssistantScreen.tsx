import { useState, type FormEvent } from 'react';
import { AppBar } from '../components/AppBar';
import { Button } from '../components/Button';
import { Group } from '../components/Group';
import { answer, OFFICIAL_SOURCES, type AssistantAnswer } from '../lib/assistant';
import { loadHazardCache } from '../lib/hazardCache';
import { strings } from '../strings';

export function AssistantScreen() {
  const t = strings.assistant;
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<AssistantAnswer | null>(null);
  const hasCache = loadHazardCache() !== null;

  function ask(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setResult(answer(query, loadHazardCache()));
  }

  return (
    <div className="screen">
      <AppBar title={t.title} showBack />
      <div className="screen-scroll" style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s3)' }}>
        <p>{t.intro}</p>
        {!hasCache ? <p className="nav-note">{t.noCache}</p> : null}

        <form onSubmit={ask} style={{ display: 'grid', gap: 'var(--s2)' }}>
          <label style={{ display: 'grid', gap: 'var(--s1)' }}>
            <span>{t.label}</span>
            <input
              type="search"
              value={query}
              placeholder={t.placeholder}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
            />
          </label>
          <Button type="submit" variant="secondary">{t.ask}</Button>
        </form>

        {result ? (
          result.hits.length === 0 ? (
            <p role="status">{t.unknown}</p>
          ) : (
            <section style={{ display: 'grid', gap: 'var(--s3)' }} aria-live="polite">
              {result.hits.map((hit) => (
                <figure key={hit.text} style={{ margin: 0, display: 'grid', gap: 'var(--s1)' }}>
                  <blockquote style={{ margin: 0 }}>{hit.text}</blockquote>
                  <figcaption className="row__date">
                    {hit.sourceLabel}
                    {hit.simulated ? ` (${t.simulated})` : ''}
                    {hit.fromCache && result.cacheNote ? `. ${result.cacheNote}` : ''}
                  </figcaption>
                </figure>
              ))}
            </section>
          )
        ) : null}

        <Group heading={t.officialTitle}>
          {OFFICIAL_SOURCES.length === 0 ? (
            <p className="nav-note">{t.officialEmpty}</p>
          ) : (
            OFFICIAL_SOURCES.map((source) => (
              <a key={source.url} href={source.url}>{source.title}</a>
            ))
          )}
        </Group>
      </div>
    </div>
  );
}
