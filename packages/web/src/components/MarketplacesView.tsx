import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import type { MarketplaceInfo } from '../types';
import { AlertIcon, GlobeIcon, StoreIcon } from './Icons';

export function MarketplacesView() {
  const [items, setItems] = useState<MarketplaceInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await api.getMarketplaces());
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
          <StoreIcon size={14} />
          Stores
        </span>
        <h1>Supported stores</h1>
        <p className="hero-lede">Works with popular stores and most public product pages.</p>
      </header>

      {loading && (
        <div className="view-state">
          <span className="spinner dark" />
          <span>Loading…</span>
        </div>
      )}

      {!loading && error && (
        <div className="view-state card">
          <span className="empty-icon error"><AlertIcon size={20} /></span>
          <strong>Couldn&apos;t load stores</strong>
          <p>{error}</p>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()}>Try again</button>
        </div>
      )}

      {!loading && !error && (
        <div className="mp-grid">
          {items.map((mp) => (
            <article className="mp-card" key={mp.code}>
              <span className={`mp-icon ${mp.adapter === 'generic-fetch' ? 'generic' : ''}`} aria-hidden="true">
                {mp.adapter === 'generic-fetch' ? <GlobeIcon size={20} /> : <StoreIcon size={20} />}
              </span>
              <div className="mp-body">
                <div className="mp-head">
                  <h3>{mp.name}</h3>
                  <span className={`status-pill ${mp.configured ? 'ok' : 'off'}`}>
                    <span className="dot" />
                    {mp.configured ? 'Ready' : 'Unavailable'}
                  </span>
                </div>
                <p className="mp-notes">{mp.name === 'Other store' ? 'Paste a link from most public product pages.' : `Paste a ${mp.name} product link to get started.`}</p>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
