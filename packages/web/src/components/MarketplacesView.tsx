import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import type { MarketplaceInfo } from '../types';
import { adapterLabel } from '../format';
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
          Marketplaces
        </span>
        <h1>Where we can pull listings from.</h1>
        <p className="hero-lede">
          Amazon and Flipkart use dedicated Bright Data datasets. Meesho and every other store go through the Fetch API
          with a generic JSON-LD and meta parser — so any public product page works.
        </p>
      </header>

      {loading && (
        <div className="view-state">
          <span className="spinner dark" />
          <span>Checking marketplaces…</span>
        </div>
      )}

      {!loading && error && (
        <div className="view-state card">
          <span className="empty-icon error">
            <AlertIcon size={20} />
          </span>
          <strong>Couldn&apos;t load marketplaces</strong>
          <p>{error}</p>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()}>
            Try again
          </button>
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
                  <span className="tag mono">{mp.code}</span>
                  <span className={`status-pill ${mp.configured ? 'ok' : 'off'}`}>
                    <span className="dot" />
                    {mp.configured ? 'Ready' : 'API key missing'}
                  </span>
                </div>
                <p className="mp-notes">{mp.notes}</p>
                <div className="mp-tags">
                  {mp.domains.map((domain) => (
                    <span className="tag" key={domain}>
                      {domain === '*' ? 'any store domain' : domain}
                    </span>
                  ))}
                </div>
                <div className="mp-adapter">
                  {adapterLabel(mp.adapter)} <code>{mp.adapter}</code>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="info-banner">
        <AlertIcon size={16} />
        <p>
          Scraping only reads public listing data through Bright Data. The writer never invents specs, prices or ratings —
          if the page doesn&apos;t show it, the review won&apos;t claim it.
        </p>
      </div>
    </div>
  );
}
