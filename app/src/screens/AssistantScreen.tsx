import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AppBar } from '../components/AppBar';
import { Button } from '../components/Button';
import { Group } from '../components/Group';
import { answer, CITY_URLS, modelMessages, type AssistantAnswer } from '../lib/assistant';
import { loadHazardCache } from '../lib/hazardCache';
import { getSettings } from '../lib/settings';
import { chatReply, loadModel, releaseModel, transcribe } from '../lib/voice/client';
import { listen } from '../lib/voice/mic';
import { strings } from '../strings';

export function AssistantScreen() {
  const t = strings.assistant;
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<AssistantAnswer | null>(null);
  const hasCache = loadHazardCache() !== null;
  const [useModel, setUseModel] = useState(false);
  const [written, setWritten] = useState<{ text: string; byModel: boolean } | null>(null);
  const [voice, setVoice] = useState<'idle' | 'listening' | 'transcribing' | 'failed'>('idle');
  /** only the answer to the latest question is shown */
  const askedRef = useRef(0);

  // the language model takes hundreds of megabytes, so it does not stay after leaving
  useEffect(() => () => {
    releaseModel('chat');
    releaseModel('transcribe');
  }, []);

  async function respond(question: string) {
    const asked = ++askedRef.current;
    const found = answer(question, loadHazardCache());
    setResult(found);
    setWritten(null);
    if (!useModel || found.hits.length === 0) return;
    setWritten({ text: t.thinking, byModel: false });
    try {
      const text = await chatReply(modelMessages(question, found.hits));
      if (asked === askedRef.current) setWritten({ text, byModel: true });
    } catch {
      if (asked === askedRef.current) setWritten({ text: t.modelFailed, byModel: false });
    }
  }

  function ask(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void respond(query);
  }

  async function askByVoice() {
    setVoice('listening');
    try {
      const stop = await listen((audio) => {
        stop();
        setVoice('transcribing');
        transcribe(audio, getSettings().language).then(
          (question) => {
            setVoice('idle');
            setQuery(question);
            void respond(question);
          },
          () => setVoice('failed'),
        );
      });
    } catch {
      setVoice('failed');
    }
  }

  return (
    <div className="screen">
      <AppBar title={t.title} showBack />
      <div className="screen-scroll">
        <p>{t.intro}</p>
        {!hasCache ? <p className="nav-note">{t.noCache}</p> : null}

        <form onSubmit={ask} style={{ display: 'grid', gap: 'var(--s2)' }}>
          <label style={{ display: 'grid', gap: 'var(--s1)' }}>
            <span>{t.label}</span>
            <input
              type="search"
              className="text-input"
              value={query}
              placeholder={t.placeholder}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
            />
          </label>
          <Button type="submit" variant="secondary">{t.ask}</Button>
          <Button
            type="button"
            variant="secondary"
            disabled={voice === 'listening' || voice === 'transcribing'}
            onClick={() => void askByVoice()}
          >
            {t.speak}
          </Button>
          <label style={{ display: 'flex', gap: 'var(--s2)', alignItems: 'flex-start', minHeight: 44 }}>
            <input type="checkbox" checked={useModel} onChange={(e) => {
              setUseModel(e.target.checked);
              if (e.target.checked) loadModel('chat');
            }} />
            <span>{t.useModel}</span>
          </label>
        </form>

        {voice !== 'idle' ? (
          <p role="status">
            {voice === 'listening' ? t.listening : voice === 'transcribing' ? t.transcribing : t.micFailed}
          </p>
        ) : null}

        {written ? (
          <div role="status" style={{ display: 'grid', gap: 'var(--s1)' }}>
            <p style={{ margin: 0 }}>{written.text}</p>
            {written.byModel ? <p className="row__date">{t.modelLabel}</p> : null}
          </div>
        ) : null}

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
          {t.cities.map((source, i) => (
            <a
              key={source.city}
              href={CITY_URLS[i]}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'flex', alignItems: 'center', minHeight: 44, padding: '0 var(--s4)' }}
            >
              {source.city}
            </a>
          ))}
        </Group>
      </div>
    </div>
  );
}
