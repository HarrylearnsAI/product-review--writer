import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import type { HistoryDetailResponse, HistoryItem } from '../types';
import {
  AlertIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  PencilIcon,
  StarIcon,
  TrashIcon,
  XIcon,
} from './Icons';
import { Thumb } from './Thumb';
import { formatDateTime, formatPrice, marketplaceLabel, toneLabel } from '../format';

interface InspectorModalProps {
  id: number;
  onClose: () => void;
  onChanged: (item: HistoryItem) => void;
  onDeleted: (id: number) => void;
  onToast: (message: string) => void;
}

function prettyValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

export function InspectorModal({ id, onClose, onChanged, onDeleted, onToast }: InspectorModalProps) {
  const [detail, setDetail] = useState<HistoryDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'favorite' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getHistoryItem(id);
      setDetail(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setDetail(null);
    setConfirmDelete(false);
    setCopied(false);
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const item = detail?.item;

  const handleCopy = async () => {
    if (!item) return;
    try {
      await navigator.clipboard.writeText(item.reviewText);
      setCopied(true);
      onToast('Review copied to clipboard');
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      onToast('Could not copy — select the text manually.');
    }
  };

  const handleFavorite = async () => {
    if (!item || busy) return;
    setBusy('favorite');
    try {
      const updated = await api.setFavorite(item.id, !item.isFavorite);
      setDetail((prev) => (prev ? { ...prev, item: { ...prev.item, ...updated } } : prev));
      onChanged(updated);
      onToast(updated.isFavorite ? 'Saved to favorites' : 'Removed from favorites');
    } catch (err) {
      onToast(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!item || busy) return;
    setBusy('delete');
    try {
      await api.deleteHistory(item.id);
      onDeleted(item.id);
      onToast('Review deleted');
      onClose();
    } catch (err) {
      onToast(errorMessage(err));
      setBusy(null);
    }
  };

  const usage = detail?.meta.usage ?? {};
  const totalTokens = typeof usage.totalTokens === 'number' ? usage.totalTokens : null;
  const promptVersion = detail?.meta.promptVersion ?? null;
  const priceText = item ? formatPrice(item.priceAmount, item.currency) : '';

  return (
    <div className="modal-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Review details">
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Close details">
          <XIcon size={18} />
        </button>

        {loading && (
          <div className="modal-state">
            <span className="spinner dark" />
            <span>Loading review…</span>
          </div>
        )}

        {!loading && error && (
          <div className="modal-state">
            <span className="empty-icon error">
              <AlertIcon size={20} />
            </span>
            <strong>Couldn&apos;t open this review</strong>
            <p>{error}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}

        {!loading && item && (
          <>
            <header className="modal-head">
              <Thumb src={item.productImage} alt="" className="modal-thumb" size={26} />
              <div className="modal-title-wrap">
                <h2>{item.productName}</h2>
                <p className="modal-sub">
                  {marketplaceLabel(item.marketplace)}
                  <span className="h-dot" />
                  <span>{formatDateTime(item.createdAt)}</span>
                </p>
              </div>
            </header>

            <div className="modal-price-row">
              <span className="modal-price">{priceText}</span>
              <a className="link-btn" href={item.url} target="_blank" rel="noopener noreferrer nofollow">
                View listing
                <ExternalLinkIcon size={14} />
              </a>
            </div>

            <section className="modal-review" aria-label="Review text">
              <div className="modal-review-head">
                <span className="section-label">The review</span>
                <button type="button" className="btn btn-sm btn-outline" onClick={() => void handleCopy()}>
                  {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="modal-review-text">{item.reviewText}</p>
            </section>

            {item.userNote ? (
              <section className="modal-note" aria-label="Your take">
                <div className="modal-note-head">
                  <PencilIcon size={14} />
                  <span className="section-label">Your take</span>
                </div>
                <p>{item.userNote}</p>
              </section>
            ) : null}

            <dl className="kv-grid">
              <div>
                <dt>Tone</dt>
                <dd>{toneLabel(item.tone)}</dd>
              </div>
              <div>
                <dt>Lines</dt>
                <dd>{item.lineCount}</dd>
              </div>
              <div>
                <dt>Model</dt>
                <dd>{item.model || '—'}</dd>
              </div>
              <div>
                <dt>Prompt</dt>
                <dd>{promptVersion ?? '—'}</dd>
              </div>
              <div>
                <dt>Tokens</dt>
                <dd>{totalTokens !== null ? totalTokens : '—'}</dd>
              </div>
              <div>
                <dt>Temperature</dt>
                <dd>{prettyValue(detail?.meta.modelConfig?.temperature)}</dd>
              </div>
            </dl>

            <footer className="modal-foot">
              <button
                type="button"
                className={`btn btn-sm ${item.isFavorite ? 'btn-star on' : 'btn-outline'}`}
                onClick={() => void handleFavorite()}
                disabled={busy !== null}
                aria-pressed={item.isFavorite}
              >
                <StarIcon size={15} filled={item.isFavorite} />
                {item.isFavorite ? 'Saved to favorites' : 'Save to favorites'}
              </button>

              <span className="spacer" />

              {confirmDelete ? (
                <div className="confirm-delete" role="group" aria-label="Confirm delete">
                  <span>Delete this review?</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => void handleDelete()}
                    disabled={busy !== null}
                  >
                    {busy === 'delete' ? 'Deleting…' : 'Delete'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => setConfirmDelete(false)}
                    disabled={busy !== null}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-danger-ghost"
                  onClick={() => setConfirmDelete(true)}
                  disabled={busy !== null}
                >
                  <TrashIcon size={15} />
                  Delete
                </button>
              )}
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
