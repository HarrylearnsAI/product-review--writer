import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import type { HistoryItem } from '../types';
import { CopyIcon, SparklesIcon, StarIcon } from './Icons';
import { Thumb } from './Thumb';

interface SavedViewProps {
  version: number;
  onOpen: (id: number) => void;
  onGoHome: () => void;
  onToast: (message: string) => void;
  onChanged: () => void;
}

export function SavedView({ version, onOpen, onGoHome, onToast, onChanged }: SavedViewProps) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getHistory({ favorite: true, limit: 60 });
      setItems(res.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, version]);

  const unsave = async (item: HistoryItem) => {
    setItems((prev) => prev.filter((it) => it.id !== item.id));
    try {
      await api.setFavorite(item.id, false);
      onToast('Removed from favorites');
      onChanged();
    } catch (err) {
      setItems((prev) => [item, ...prev].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
      onToast(errorMessage(err));
    }
  };

  const copy = async (item: HistoryItem) => {
    try {
      await navigator.clipboard.writeText(item.reviewText);
      onToast('Review copied');
    } catch {
      onToast('Could not copy — select the text manually.');
    }
  };

  return (
    <div className="view">
      <header className="view-head">
        <span className="hero-eyebrow">
          <StarIcon size={13} filled />
          Saved
        </span>
        <h1>Saved reviews</h1>
        <p className="hero-lede">Your favorite reviews, ready to copy.</p>
      </header>

      {loading && (
        <div className="view-state">
          <span className="spinner dark" />
          <span>Loading…</span>
        </div>
      )}

      {!loading && error && (
        <div className="view-state card dashed">
          <span className="empty-icon warm"><SparklesIcon size={22} /></span>
          <strong>Save reviews you love</strong>
          <p>When you write a review, tap Save and it will appear here.</p>
          <button type="button" className="btn btn-dark btn-sm" onClick={onGoHome}>Write a review</button>
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <div className="view-state card dashed">
          <span className="empty-icon warm"><SparklesIcon size={22} /></span>
          <strong>Nothing saved yet</strong>
          <p>Save a review you like and it will show up here.</p>
          <button type="button" className="btn btn-dark btn-sm" onClick={onGoHome}>Write a review</button>
        </div>
      )}

      {!loading && !error && items.length > 0 && (
        <div className="saved-grid">
          {items.map((item) => (
            <article className="saved-card" key={item.id}>
              <div className="saved-top">
                <Thumb src={item.productImage} alt="" className="saved-thumb" size={24} />
                <div className="saved-info">
                  <h3>{item.productName}</h3>
                </div>
                <button type="button" className="icon-btn" onClick={() => void copy(item)} aria-label="Copy review" title="Copy">
                  <CopyIcon size={16} />
                </button>
                <button type="button" className="icon-btn star-on" onClick={() => void unsave(item)} aria-label="Remove from saved" title="Unsave">
                  <StarIcon size={17} filled />
                </button>
              </div>

              <p className="saved-review">{item.reviewText}</p>

              <div className="saved-foot">
                <button type="button" className="link-btn" onClick={() => onOpen(item.id)}>Open</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
