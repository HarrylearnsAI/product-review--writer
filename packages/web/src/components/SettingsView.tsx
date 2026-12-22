import { useCallback, useEffect, useState } from 'react';
import { api, apiUrl, errorMessage } from '../api';
import type { HealthInfo } from '../types';
import { AlertIcon, LockIcon, RefreshIcon, SettingsIcon } from './Icons';

function StatusPill({ ok, okText, offText }: { ok: boolean; okText: string; offText: string }) {
  return (
    <span className={`status-pill ${ok ? 'ok' : 'off'}`}>
      <span className="dot" />
      {ok ? okText : offText}
    </span>
  );
}

export function SettingsView() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setHealth(await api.getHealth());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const configuredBase = apiUrl('/api');

  return (
    <div className="view">
      <header className="view-head">
        <span className="hero-eyebrow">
          <SettingsIcon size={14} />
          Settings
        </span>
        <h1>How your studio is tuned.</h1>
        <p className="hero-lede">
          Read-only view of the server configuration. API keys live only on the server — they are never sent to this
          page or bundled into the app.
        </p>
      </header>

      {loading && !health && (
        <div className="view-state">
          <span className="spinner dark" />
          <span>Reading server status…</span>
        </div>
      )}

      {error && !health && (
        <div className="view-state card">
          <span className="empty-icon error">
            <AlertIcon size={20} />
          </span>
          <strong>Couldn&apos;t reach the server</strong>
          <p>{error}</p>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      {health && (
        <>
          <section className="settings-card">
            <div className="settings-card-head">
              <h2>Review writer</h2>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()} disabled={loading}>
                <RefreshIcon size={14} />
                {loading ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
            <dl className="kv-grid">
              <div>
                <dt>Model</dt>
                <dd>{health.model}</dd>
              </div>
              <div>
                <dt>Temperature</dt>
                <dd>{health.temperature.toFixed(2)}</dd>
              </div>
              <div>
                <dt>Max output tokens</dt>
                <dd>{health.maxOutputTokens}</dd>
              </div>
              <div>
                <dt>Thinking level</dt>
                <dd>{health.thinkingLevel}</dd>
              </div>
              <div>
                <dt>Buyer reviews in prompt</dt>
                <dd>up to {health.promptMaxReviews}</dd>
              </div>
              <div>
                <dt>API base</dt>
                <dd className="wrap">{configuredBase}</dd>
              </div>
            </dl>
          </section>

          <section className="settings-card">
            <h2>Connections &amp; storage</h2>
            <div className="status-rows">
              <div className="status-row">
                <div>
                  <strong>Gemini API</strong>
                  <span>Streams the review word by word over SSE.</span>
                </div>
                <StatusPill ok={health.geminiConfigured} okText="Configured" offText="Key missing" />
              </div>
              <div className="status-row">
                <div>
                  <strong>Bright Data</strong>
                  <span>
                    Scraper API datasets + Fetch API (zone <code>{health.brightDataZone}</code>).
                  </span>
                </div>
                <StatusPill ok={health.brightDataConfigured} okText="Configured" offText="Key missing" />
              </div>
              <div className="status-row">
                <div>
                  <strong>PostgreSQL</strong>
                  <span>
                    {health.pgMode === 'embedded' ? 'Embedded local cluster' : 'External DATABASE_URL'} · history and
                    snapshots.
                  </span>
                </div>
                <StatusPill ok={health.db === 'up'} okText="Connected" offText="Unreachable" />
              </div>
              <div className="status-row">
                <div>
                  <strong>Listing cache</strong>
                  <span>Fresh scrapes are reused for {health.snapshotTtlHours}h before re-fetching.</span>
                </div>
                <span className="tag">{health.snapshotTtlHours}h TTL</span>
              </div>
            </div>
          </section>
        </>
      )}

      <section className="settings-card">
        <h2>How a review is made</h2>
        <ol className="steps">
          <li>
            <span className="step-num">1</span>
            <div>
              <strong>Scrape the listing</strong>
              <p>Bright Data returns the product name, price, description, images and real buyer reviews or quotes.</p>
            </div>
          </li>
          <li>
            <span className="step-num">2</span>
            <div>
              <strong>Build the prompt</strong>
              <p>
                Product facts, up to {health?.promptMaxReviews ?? 10} buyer excerpts, your optional note and tone go into
                a strict 4–5 line brief.
              </p>
            </div>
          </li>
          <li>
            <span className="step-num">3</span>
            <div>
              <strong>Stream from Gemini</strong>
              <p>Tokens arrive over Server-Sent Events and appear word by word with a blinking cursor.</p>
            </div>
          </li>
          <li>
            <span className="step-num">4</span>
            <div>
              <strong>Save &amp; search history</strong>
              <p>Finished reviews land in PostgreSQL with their note, tone and model so you can search, favorite or reuse them.</p>
            </div>
          </li>
        </ol>
      </section>

      <div className="info-banner">
        <LockIcon size={16} />
        <p>
          Your Gemini and Bright Data keys are read from the server&apos;s <code>.env</code> file only. The browser talks to
          your own API; scraped pages are rendered as plain text, never raw HTML.
        </p>
      </div>
    </div>
  );
}
