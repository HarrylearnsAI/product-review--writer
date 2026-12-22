import type { ReviewDone } from '../types';
import { AlertIcon, CheckIcon, CopyIcon, RefreshIcon, SparklesIcon, StarIcon, StopIcon } from './Icons';

interface ReviewOutputProps {
  streaming: boolean;
  text: string;
  result: ReviewDone | null;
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
            Ready
          </span>
        )}
        {!streaming && !result && stopped && <span className="status-chip stopped">Stopped</span>}
        {!streaming && !result && error && (
          <span className="status-chip error">
            <AlertIcon size={12} />
            Couldn&apos;t finish
          </span>
        )}
      </div>

      {(displayText || streaming) && (
        <div className="result-text">
          {displayText}
          {streaming && <span className="caret" aria-hidden="true" />}
        </div>
      )}

      {!displayText && streaming && <p className="result-waiting">Writing your review…</p>}

      {error && (
        <div className="alert alert-error result-error" role="alert">
          <AlertIcon size={16} />
          <span>{error}</span>
        </div>
      )}

      {!streaming && stopped && !result && (
        <p className="result-stopped-note">Stopped before it was saved. You can copy this draft or try again.</p>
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
                Copy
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
        </div>
      )}
    </section>
  );
}
