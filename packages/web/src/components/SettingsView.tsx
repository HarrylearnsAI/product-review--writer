import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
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

  return (
    <div className="view">
      <header className="view-head">
        <span className="hero-eyebrow">
          <SettingsIcon size={14} />
          Settings
        </span>
        <h1>Settings</h1>
        <p className="hero-lede">Basic app status.</p>
      </header>

      {loading && !health && (
        <div className="view-state">
          <span className="spinner dark" />
          <span>Checking status…</span>
        </div>
      )}

      {error && !health && (
        <div className="view-state card">
          <span className="empty-icon error"><AlertIcon size={20} /></span>
          <strong>Couldn&apos;t reach the server</strong>
          <p>{error}</p>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()}>Try again</button>
        </div>
      )}

      {health && (
        <section className="settings-card">
          <div className="settings-card-head">
            <h2>Status</h2>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()} disabled={loading}>
              <RefreshIcon size={14} />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
          <div className="status-rows">
            <div className="status-row">
              <div>
                <strong>Review generator</strong>
                <span>Ready to write reviews.</span>
              </div>
              <StatusPill ok={health.geminiConfigured} okText="Ready" offText="Not set up" />
            </div>
            <div className="status-row">
              <div>
                <strong>Product lookup</strong>
                <span>Fetches product details from a link.</span>
              </div>
              <StatusPill ok={health.brightDataConfigured} okText="Ready" offText="Not set up" />
            </div>
            <div className="status-row">
              <div>
                <strong>History</strong>
                <span>Saves your generated reviews.</span>
              </div>
              <StatusPill ok={health.db === 'up'} okText="Ready" offText="Unavailable" />
            </div>
          </div>
        </section>
      )}

      <div className="info-banner">
        <LockIcon size={16} />
        <p>Your keys stay on the server and are never shown here.</p>
      </div>
    </div>
  );
}
