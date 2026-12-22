import type { ReviewDone, ReviewMeta } from '../types';
import { toneLabel } from '../format';
import { AlertIcon, CheckIcon, CopyIcon, RefreshIcon, SparklesIcon, StarIcon, StopIcon } from './Icons';

interface ReviewOutputProps {
  streaming: boolean;
  text: string;
  result: ReviewDone | null;
  meta: ReviewMeta | null;
  stopped: boolean;
  error: string | null;
  isFavorite: boolean;
  onCopy: () => void;
  onStop: () => void;
  onRegenerate: () => void;
  onToggleFavorite: () => void;
}

export function ReviewOutput({
  streaming,
  text,
  result,
  meta,
  stopped,
  error,
  isFavorite,
  onCopy,
  onStop,
  onRegenerate,
  onToggleFavorite,
}: ReviewOutputProps) {
  const displayText = result ? result.reviewText : text;
  const status = streaming ? 'live' : result ? 'done' : error ? 'error' : stopped ? 'stopped' : 'live';

  const tokens = result?.usage?.totalTokens;
  const metaBits: string[] = [];
  if (result) {
    metaBits.push(result.model);
    metaBits.push(`${toneLabel(result.tone)} tone`);
    metaBits.push(`${result.lineCount} ${result.lineCount === 1 ? 'line' : 'lines'}`);
    if (typeof tokens === 'number') metaBits.push(`${tokens} tokens`);
  } else if (meta) {
    metaBits.push(meta.model);
    metaBits.push(`${toneLabel(meta.tone)} tone`);
    if (typeof meta.temperature === 'number') metaBits.push(`temp ${meta.temperature}`);
  }

  return (
    <section className={`result result-${status}`} aria-label="Generated review">
      <div className="result-head">
        <span className="result-icon" aria-hidden="true">
          <SparklesIcon size={17} />
        </span>
        <h3>Your review</h3>
        {streaming && (
          <span className="status-chip live">
            <span className="pulse-dot" />
            Writing…
          </span>
        )}
        {!streaming && result && (
          <span className="status-chip done">
            <CheckIcon size={12} strokeWidth={2.4} />
            Saved to history
          </span>
        )}
        {!streaming && !result && stopped && <span className="status-chip stopped">Stopped</span>}
        {!streaming && !result && error && (
          <span className="status-chip error">
            <AlertIcon size={12} />
            Not finished
          </span>
        )}
        <span className="result-count">
          {result ? `${result.lineCount} / 4–5 lines` : streaming ? 'target 4–5 lines' : ''}
        </span>
      </div>

      {(displayText || streaming) && (
        <div className="result-text">
          {displayText}
          {streaming && <span className="caret" aria-hidden="true" />}
        </div>
      )}

      {!displayText && streaming && <p className="result-waiting">Reading the listing and picking the right words…</p>}

      {error && (
        <div className="alert alert-error result-error" role="alert">
          <AlertIcon size={16} />
          <span>{error}</span>
        </div>
      )}

      {!streaming && stopped && !result && (
        <p className="result-stopped-note">
          Generation was stopped, so this draft wasn&apos;t saved to history. You can copy it or try again.
        </p>
      )}

      {(streaming || displayText || result || stopped || error) && (
        <div className="result-actions">
          {streaming ? (
            <button type="button" className="btn btn-sm btn-stop" onClick={onStop}>
              <StopIcon size={13} />
              Stop
            </button>
          ) : (
            <>
              <button type="button" className="btn btn-sm btn-outline" onClick={onCopy} disabled={!displayText}>
                <CopyIcon size={15} />
                Copy review
              </button>
              <button type="button" className="btn btn-sm btn-outline" onClick={onRegenerate}>
                <RefreshIcon size={15} />
                Regenerate
              </button>
              {result && (
                <button
                  type="button"
                  className={`btn btn-sm ${isFavorite ? 'btn-star on' : 'btn-outline'}`}
                  onClick={onToggleFavorite}
                  aria-pressed={isFavorite}
                >
                  <StarIcon size={15} filled={isFavorite} />
                  {isFavorite ? 'Saved' : 'Save'}
                </button>
              )}
            </>
          )}
          <span className="spacer" />
          {metaBits.length > 0 && <span className="result-meta">{metaBits.join(' · ')}</span>}
        </div>
      )}
    </section>
  );
}
