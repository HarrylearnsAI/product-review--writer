import type { RefObject } from 'react';
import type { HistoryItem } from '../types';
import { formatPrice, formatRelative, marketplaceLabel } from '../format';
import { AlertIcon, PlusIcon, SearchIcon, StarIcon, XIcon } from './Icons';
import { Thumb } from './Thumb';

interface HistoryPanelProps {
  items: HistoryItem[];
  total: number;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  nextCursor: number | null;
  query: string;
  favOnly: boolean;
  activeId: number | null;
  open: boolean;
  pulse: boolean;
  searchRef: RefObject<HTMLInputElement | null>;
  onQueryChange: (value: string) => void;
  onFavOnlyChange: (value: boolean) => void;
  onLoadMore: () => void;
  onRetry: () => void;
  onOpen: (id: number) => void;
  onToggleFavorite: (item: HistoryItem) => void;
  onNewReview: () => void;
  onClose: () => void;
}

export function HistoryPanel({
  items,
  total,
  loading,
  loadingMore,
  error,
  nextCursor,
  query,
  favOnly,
  activeId,
  open,
  pulse,
  searchRef,
  onQueryChange,
  onFavOnlyChange,
  onLoadMore,
  onRetry,
  onOpen,
  onToggleFavorite,
  onNewReview,
  onClose,
}: HistoryPanelProps) {
  const hasFilter = Boolean(query.trim()) || favOnly;
  const showSkeleton = loading && items.length === 0;

  return (
    <aside
      className={`history-panel ${open ? 'open' : ''} ${pulse ? 'pulse' : ''}`}
      aria-label="Review history"
    >
      <div className="history-head">
        <div>
          <h2>History</h2>
          <p>
            {total} {total === 1 ? 'review' : 'reviews'} saved
          </p>
        </div>
        <button type="button" className="icon-btn drawer-close" onClick={onClose} aria-label="Close history">
          <XIcon size={18} />
        </button>
      </div>

      <button type="button" className="btn btn-dark new-review-btn" onClick={onNewReview}>
        <PlusIcon size={17} />
        New review
      </button>

      <div className="search">
        <SearchIcon size={16} />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Search products, reviews, notes…"
          aria-label="Search review history"
          autoComplete="off"
          spellCheck={false}
        />
        {query && (
          <button
            type="button"
            className="search-clear"
            onClick={() => onQueryChange('')}
            aria-label="Clear search"
          >
            <XIcon size={13} />
          </button>
        )}
      </div>

      <div className="filter-row" role="group" aria-label="Filter history">
        <button
          type="button"
          className={`filter-chip ${!favOnly ? 'active' : ''}`}
          aria-pressed={!favOnly}
          onClick={() => onFavOnlyChange(false)}
        >
          All
        </button>
        <button
          type="button"
          className={`filter-chip ${favOnly ? 'active' : ''}`}
          aria-pressed={favOnly}
          onClick={() => onFavOnlyChange(true)}
        >
          <StarIcon size={13} filled={favOnly} />
          Favorites
        </button>
        {hasFilter && !loading && (
          <span className="filter-count">
            {total} {total === 1 ? 'match' : 'matches'}
          </span>
        )}
      </div>

      <div className="history-list">
        {showSkeleton && (
          <div className="history-skeleton" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <div className="h-skel" key={i}>
                <span className="skel skel-thumb" />
                <span className="skel-lines">
                  <span className="skel" style={{ width: '78%' }} />
                  <span className="skel" style={{ width: '94%' }} />
                  <span className="skel" style={{ width: '46%' }} />
                </span>
              </div>
            ))}
          </div>
        )}

        {!showSkeleton && error && items.length === 0 && (
          <div className="history-empty">
            <span className="empty-icon error">
              <AlertIcon size={20} />
            </span>
            <strong>Couldn&apos;t load history</strong>
            <p>{error}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={onRetry}>
              Try again
            </button>
          </div>
        )}

        {!showSkeleton && !error && items.length === 0 && (
          <div className="history-empty">
            <span className="empty-icon">
              {hasFilter ? <SearchIcon size={20} /> : <StarIcon size={20} />}
            </span>
            <strong>{hasFilter ? 'No matching reviews' : 'No reviews yet'}</strong>
            <p>
              {hasFilter
                ? 'Try a different product name, phrase or clear the filters.'
                : 'Paste a product link on the home screen and your generated reviews will collect here.'}
            </p>
            {hasFilter && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  onQueryChange('');
                  onFavOnlyChange(false);
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}

        {items.map((item) => {
          const active = activeId === item.id;
          return (
            <div className={`h-item ${active ? 'active' : ''}`} key={item.id}>
              <button
                type="button"
                className="h-main"
                onClick={() => onOpen(item.id)}
                aria-label={`Open review for ${item.productName}`}
              >
                <Thumb src={item.productImage} alt="" className="h-thumb" />
                <span className="h-body">
                  <span className="h-name">{item.productName}</span>
                  <span className="h-snippet">{item.reviewText}</span>
                  <span className="h-meta">
                    <span className="h-market">{marketplaceLabel(item.marketplace)}</span>
                    <span className="h-dot" />
                    <span>{formatRelative(item.createdAt)}</span>
                    <span className="h-dot" />
                    <span>{formatPrice(item.priceAmount, item.currency)}</span>
                  </span>
                </span>
              </button>
              <button
                type="button"
                className={`h-fav ${item.isFavorite ? 'on' : ''}`}
                aria-label={item.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                aria-pressed={item.isFavorite}
                title={item.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                onClick={() => onToggleFavorite(item)}
              >
                <StarIcon size={16} filled={item.isFavorite} />
              </button>
            </div>
          );
        })}

        {error && items.length > 0 && (
          <div className="history-inline-error">
            {error}
            <button type="button" className="link-btn" onClick={onRetry}>
              Retry
            </button>
          </div>
        )}

        {nextCursor !== null && (
          <button type="button" className="btn btn-outline btn-sm load-more" onClick={onLoadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading…' : 'Load older reviews'}
          </button>
        )}
      </div>
    </aside>
  );
}
