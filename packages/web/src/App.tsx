import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage } from './api';
import type {
  HistoryItem,
  ReviewDone,
  ReviewMeta,
  ScrapeResult,
  Tone,
  View,
} from './types';
import { TONE_LABELS } from './format';
import { LeftRail } from './components/LeftRail';
import { HistoryPanel } from './components/HistoryPanel';
import { ProductPreview } from './components/ProductPreview';
import { ReviewOutput } from './components/ReviewOutput';
import { InspectorModal } from './components/InspectorModal';
import { SavedView } from './components/SavedView';
import { MarketplacesView } from './components/MarketplacesView';
import { SettingsView } from './components/SettingsView';
import {
  AlertIcon,
  BookmarkIcon,
  HistoryIcon,
  HomeIcon,
  LinkIcon,
  LockIcon,
  SettingsIcon,
  SparklesIcon,
  StoreIcon,
  XIcon,
} from './components/Icons';

const TONES: Tone[] = ['natural', 'friendly', 'concise'];
const HISTORY_PAGE = 30;

const TABS: Array<{ id: View; label: string; icon: ReactNode }> = [
  { id: 'home', label: 'Home', icon: <HomeIcon size={20} /> },
  { id: 'saved', label: 'Saved', icon: <BookmarkIcon size={20} /> },
  { id: 'marketplaces', label: 'Stores', icon: <StoreIcon size={20} /> },
  { id: 'settings', label: 'Settings', icon: <SettingsIcon size={20} /> },
];

export default function App() {
  /* ---------------------------------------------------------------- shell */
  const [view, setView] = useState<View>('home');
  const [isDrawer, setIsDrawer] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 1119px)').matches,
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyPulse, setHistoryPulse] = useState(false);
  const [noteMax, setNoteMax] = useState(600);
  const [snapshotTtlHours, setSnapshotTtlHours] = useState(24);
  const [inspectorId, setInspectorId] = useState<number | null>(null);

  const canvasRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const outputRef = useRef<HTMLDivElement>(null);
  const pulseTimer = useRef<number | null>(null);

  /* ----------------------------------------------------------------- toast */
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      if (pulseTimer.current) window.clearTimeout(pulseTimer.current);
    },
    [],
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1119px)');
    const onChange = (e: MediaQueryListEvent) => {
      setIsDrawer(e.matches);
      if (!e.matches) setHistoryOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .getConfig()
      .then((cfg) => {
        if (!alive) return;
        if (cfg.userNoteMaxLength) setNoteMax(cfg.userNoteMaxLength);
        if (cfg.snapshotTtlHours) setSnapshotTtlHours(cfg.snapshotTtlHours);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    canvasRef.current?.scrollTo({ top: 0 });
  }, [view]);

  /* --------------------------------------------------------------- history */
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [favOnly, setFavOnly] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);
  const historyReqRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 260);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadHistory = useCallback(
    async (append = false, cursor: number | null = null) => {
      const reqId = ++historyReqRef.current;
      if (append) setHistoryLoadingMore(true);
      else setHistoryLoading(true);
      setHistoryError(null);
      try {
        const res = await api.getHistory({
          q: debouncedQuery || undefined,
          favorite: favOnly ? true : undefined,
          limit: HISTORY_PAGE,
          cursor,
        });
        if (reqId !== historyReqRef.current) return;
        setHistoryItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setNextCursor(res.nextCursor);
        setHistoryTotal(res.total);
      } catch (err) {
        if (reqId === historyReqRef.current) setHistoryError(errorMessage(err));
      } finally {
        if (reqId === historyReqRef.current) {
          setHistoryLoading(false);
          setHistoryLoadingMore(false);
        }
      }
    },
    [debouncedQuery, favOnly],
  );

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, historyVersion]);

  /* ---------------------------------------------------------------- scrape */
  const [url, setUrl] = useState('');
  const [scraped, setScraped] = useState<ScrapeResult | null>(null);
  const [scraping, setScraping] = useState(false);
  const [scrapeError, setScrapeError] = useState<string | null>(null);
  const [scrapeStartedAt, setScrapeStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const scrapeTokenRef = useRef(0);

  /* ---------------------------------------------------------------- review */
  const [note, setNote] = useState('');
  const [tone, setTone] = useState<Tone>('natural');
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [result, setResult] = useState<ReviewDone | null>(null);
  const [reviewMeta, setReviewMeta] = useState<ReviewMeta | null>(null);
  const [stopped, setStopped] = useState(false);
  const esRef = useRef<EventSource | null>(null);
  const runTokenRef = useRef(0);

  const closeStream = useCallback(() => {
    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      runTokenRef.current += 1;
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
    },
    [],
  );

  useEffect(() => {
    if (!scraping || scrapeStartedAt === null) return;
    setElapsed(Math.floor((Date.now() - scrapeStartedAt) / 1000));
    const id = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - scrapeStartedAt) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [scraping, scrapeStartedAt]);

  useEffect(() => {
    if (streaming) outputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [streaming]);

  useEffect(() => {
    if (scraped) previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [scraped]);

  const stopReview = useCallback(() => {
    runTokenRef.current += 1;
    closeStream();
    setStreaming(false);
    setStopped(true);
  }, [closeStream]);

  const handleGenerate = useCallback(async () => {
    if (!scraped || streaming) return;
    const runId = ++runTokenRef.current;
    closeStream();
    setReviewError(null);
    setStreamText('');
    setResult(null);
    setStopped(false);
    setReviewMeta(null);
    setStreaming(true);

    try {
      const { jobId } = await api.startReview({
        productId: scraped.product.id,
        tone,
        userNote: note.trim() || undefined,
      });
      if (runId !== runTokenRef.current) return;

      const es = new EventSource(api.reviewStreamUrl(jobId));
      esRef.current = es;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        es.close();
        if (esRef.current === es) esRef.current = null;
      };

      es.addEventListener('meta', (ev) => {
        if (runId !== runTokenRef.current) return;
        try {
          setReviewMeta(JSON.parse((ev as MessageEvent).data) as ReviewMeta);
        } catch {
          /* ignore malformed frame */
        }
      });

      es.addEventListener('token', (ev) => {
        if (runId !== runTokenRef.current) return;
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { t?: unknown };
          if (typeof data.t === 'string') setStreamText((prev) => prev + data.t);
        } catch {
          /* ignore malformed frame */
        }
      });

      es.addEventListener('done', (ev) => {
        if (finished) return;
        finish();
        if (runId !== runTokenRef.current) return;
        try {
          const data = JSON.parse((ev as MessageEvent).data) as ReviewDone;
          setResult(data);
          setStreaming(false);
          setStopped(false);
          setReviewError(null);
          // Make sure the freshly saved review is visible at the top of the panel.
          setQuery('');
          setDebouncedQuery('');
          setFavOnly(false);
          setHistoryVersion((v) => v + 1);
        } catch {
          setStreaming(false);
          setReviewError('Could not read the generated review. Please try again.');
        }
      });

      // Note: this listener receives BOTH server-sent `event: error` frames
      // (which carry `data`) and EventSource transport errors (which don't).
      es.addEventListener('error', (ev) => {
        if (finished) return;
        finish();
        if (runId !== runTokenRef.current) return;
        setStreaming(false);
        const raw = (ev as MessageEvent).data;
        if (typeof raw === 'string' && raw) {
          try {
            const data = JSON.parse(raw) as { message?: string };
            setReviewError(data.message || 'Review generation failed. Please try again.');
            return;
          } catch {
            /* fall through to generic message */
          }
        }
        setReviewError('Lost the connection while writing the review. Please try again.');
      });
    } catch (err) {
      if (runId !== runTokenRef.current) return;
      setStreaming(false);
      setReviewError(errorMessage(err));
    }
  }, [scraped, streaming, tone, note, closeStream]);

  const handleCopy = useCallback(
    async (text: string) => {
      if (!text) return;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const area = document.createElement('textarea');
          area.value = text;
          area.setAttribute('readonly', '');
          area.style.position = 'fixed';
          area.style.opacity = '0';
          document.body.appendChild(area);
          area.select();
          document.execCommand('copy');
          area.remove();
        }
        showToast('Review copied to clipboard');
      } catch {
        showToast('Could not copy — select the text manually.');
      }
    },
    [showToast],
  );

  const handleScrape = async (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setScrapeError('Paste a product link first.');
      return;
    }
    if (scraping) return;
    if (streaming) stopReview();

    const token = ++scrapeTokenRef.current;
    setScraping(true);
    setScrapeError(null);
    setScrapeStartedAt(Date.now());
    setElapsed(0);
    setScraped(null);
    setResult(null);
    setStreamText('');
    setReviewError(null);
    setReviewMeta(null);
    setStopped(false);

    try {
      const res = await api.scrapeProduct(trimmed);
      if (token !== scrapeTokenRef.current) return;
      setScraped(res);
    } catch (err) {
      if (token !== scrapeTokenRef.current) return;
      setScrapeError(errorMessage(err));
    } finally {
      if (token === scrapeTokenRef.current) {
        setScraping(false);
        setScrapeStartedAt(null);
      }
    }
  };

  /* ------------------------------------------------------ history actions */
  const toggleHistoryFavorite = useCallback(
    async (item: HistoryItem) => {
      const next = !item.isFavorite;
      setHistoryItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, isFavorite: next } : it)));
      try {
        await api.setFavorite(item.id, next);
        showToast(next ? 'Saved to favorites' : 'Removed from favorites');
        setHistoryVersion((v) => v + 1);
      } catch (err) {
        setHistoryItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, isFavorite: !next } : it)));
        showToast(errorMessage(err));
      }
    },
    [showToast],
  );

  const toggleResultFavorite = useCallback(async () => {
    if (!result) return;
    const item = historyItems.find((it) => it.id === result.historyId);
    const next = !(item?.isFavorite ?? false);
    setHistoryItems((prev) => prev.map((it) => (it.id === result.historyId ? { ...it, isFavorite: next } : it)));
    try {
      await api.setFavorite(result.historyId, next);
      showToast(next ? 'Saved to favorites' : 'Removed from favorites');
      setHistoryVersion((v) => v + 1);
    } catch (err) {
      setHistoryItems((prev) => prev.map((it) => (it.id === result.historyId ? { ...it, isFavorite: !next } : it)));
      showToast(errorMessage(err));
    }
  }, [result, historyItems, showToast]);

  const handleHistoryChanged = useCallback((item: HistoryItem) => {
    setHistoryItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, isFavorite: item.isFavorite } : it)));
    setHistoryVersion((v) => v + 1);
  }, []);

  const handleHistoryDeleted = useCallback((id: number) => {
    setHistoryItems((prev) => prev.filter((it) => it.id !== id));
    setHistoryTotal((t) => Math.max(0, t - 1));
    setHistoryVersion((v) => v + 1);
  }, []);

  const refreshHistory = useCallback(() => setHistoryVersion((v) => v + 1), []);

  /* ------------------------------------------------------------ navigation */
  const handleNavigate = useCallback((next: View) => {
    setView(next);
    setHistoryOpen(false);
  }, []);

  const openHistory = useCallback(() => {
    if (isDrawer) {
      setHistoryOpen(true);
      return;
    }
    searchRef.current?.focus();
    setHistoryPulse(true);
    if (pulseTimer.current) window.clearTimeout(pulseTimer.current);
    pulseTimer.current = window.setTimeout(() => setHistoryPulse(false), 1100);
  }, [isDrawer]);

  const openInspector = useCallback(
    (id: number) => {
      if (isDrawer) setHistoryOpen(false);
      setInspectorId(id);
    },
    [isDrawer],
  );

  const handleNewReview = useCallback(() => {
    runTokenRef.current += 1;
    closeStream();
    scrapeTokenRef.current += 1;
    setUrl('');
    setScraped(null);
    setScrapeError(null);
    setScraping(false);
    setScrapeStartedAt(null);
    setNote('');
    setTone('natural');
    setResult(null);
    setStreamText('');
    setReviewError(null);
    setReviewMeta(null);
    setStopped(false);
    setStreaming(false);
    setHistoryOpen(false);
    setView('home');
    window.setTimeout(() => {
      canvasRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      urlInputRef.current?.focus({ preventScroll: true });
    }, 60);
  }, [closeStream]);

  /* ------------------------------------------------------------------ deriv */
  const displayText = result ? result.reviewText : streamText;
  const showOutput = streaming || Boolean(streamText) || Boolean(result) || Boolean(reviewError) || stopped;
  const resultFavorite = result
    ? Boolean(historyItems.find((it) => it.id === result.historyId)?.isFavorite)
    : false;
  const ctaLabel = result ? 'Regenerate review' : stopped || reviewError ? 'Try again' : 'Get Review';
  const noteNearLimit = note.length > noteMax - 40;

  /* ----------------------------------------------------------------- render */
  return (
    <div className="app">
      <LeftRail view={view} onNavigate={handleNavigate} onOpenHistory={openHistory} />

      <main className="canvas" ref={canvasRef}>
        <div className="canvas-backdrop" aria-hidden="true" />

        <div className="mobile-top">
          <button type="button" className="brand brand-btn" onClick={() => handleNavigate('home')} aria-label="Review Writer home">
            <span className="brand-mark" aria-hidden="true">
              <SparklesIcon size={18} />
            </span>
            <span className="brand-name">Review Writer</span>
          </button>
          <button type="button" className="btn btn-sm btn-outline history-toggle" onClick={() => setHistoryOpen(true)}>
            <HistoryIcon size={16} />
            History
            {historyTotal > 0 && <span className="count-badge">{historyTotal}</span>}
          </button>
        </div>

        <div className="canvas-inner">
          {view === 'home' && (
            <>
              <header className="hero">
                <span className="hero-eyebrow">
                  <SparklesIcon size={14} />
                  AI product review writer
                </span>
                <h1>
                  Turn any product link into a review that <span className="hl">sounds like you.</span>
                </h1>
                <p className="hero-lede">
                  Paste a listing from Amazon, Flipkart, Meesho or any store. We read the real product details and buyer
                  reviews, then draft 4–5 honest lines you can post right away.
                </p>
              </header>

              <section className="composer" aria-label="Write a review">
                <form className="url-row" onSubmit={handleScrape}>
                  <label className="url-field">
                    <LinkIcon size={18} />
                    <input
                      ref={urlInputRef}
                      type="text"
                      inputMode="url"
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      placeholder="Paste a product link — e.g. amazon.in/dp/…"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      aria-label="Product URL"
                      disabled={scraping}
                    />
                    {url && !scraping && (
                      <button
                        type="button"
                        className="field-clear"
                        onClick={() => {
                          setUrl('');
                          urlInputRef.current?.focus();
                        }}
                        aria-label="Clear URL"
                      >
                        <XIcon size={14} />
                      </button>
                    )}
                  </label>
                  <button type="submit" className="btn btn-dark" disabled={scraping || !url.trim()}>
                    {scraping ? <span className="spinner" /> : <SparklesIcon size={17} />}
                    {scraping ? 'Scraping…' : 'Scrape product'}
                  </button>
                </form>
                <p className="url-hint">
                  <LockIcon size={13} />
                  Works with Amazon, Flipkart, Meesho and most product pages. Keys and data stay on your server.
                </p>

                <div className="note-field">
                  <label className="field-label" htmlFor="user-note">
                    <span>
                      Your take on this product <span className="opt">(optional)</span>
                    </span>
                  </label>
                  <div className="note-box">
                    <textarea
                      id="user-note"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      maxLength={noteMax}
                      rows={3}
                      placeholder="e.g. Been using it for a week — build feels solid, battery easily lasts a day, wish the cable were longer…"
                    />
                    <div className="note-foot">
                      <span>Blended into the review as your own impression — never as a spec.</span>
                      <span className={`counter ${noteNearLimit ? 'near' : ''}`}>
                        {note.length}/{noteMax}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="action-row">
                  <div className="tone-group" role="group" aria-label="Review tone">
                    <span className="tone-title">Tone</span>
                    {TONES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        className={`chip ${tone === t ? 'active' : ''}`}
                        aria-pressed={tone === t}
                        onClick={() => setTone(t)}
                      >
                        {TONE_LABELS[t]}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn btn-cta"
                    onClick={() => void handleGenerate()}
                    disabled={!scraped || streaming || scraping}
                    title={!scraped ? 'Scrape a product first' : undefined}
                  >
                    {streaming ? (
                      <>
                        <span className="spinner" />
                        Writing…
                      </>
                    ) : (
                      <>
                        <SparklesIcon size={17} />
                        {ctaLabel}
                      </>
                    )}
                  </button>
                </div>
              </section>

              {scraping && (
                <div className="loading-card" role="status" aria-live="polite">
                  <div className="loading-head">
                    <span className="spinner dark" />
                    <div>
                      <strong>Reading the listing…</strong>
                      <span className="loading-time">{elapsed}s elapsed</span>
                    </div>
                  </div>
                  <p>
                    Fetching product details and buyer reviews through Bright Data. This usually takes 20–90 seconds;
                    links scraped in the last {snapshotTtlHours} {snapshotTtlHours === 1 ? 'hour' : 'hours'} are instant.
                  </p>
                  <div className="skeleton-lines" aria-hidden="true">
                    <span />
                    <span />
                    <span style={{ width: '58%' }} />
                  </div>
                </div>
              )}

              {scrapeError && !scraping && (
                <div className="alert alert-error scrape-error" role="alert">
                  <AlertIcon size={17} />
                  <div>
                    <strong>Couldn&apos;t read that listing</strong>
                    <span>{scrapeError}</span>
                  </div>
                </div>
              )}

              {scraped && (
                <div ref={previewRef} className="scroll-anchor">
                  <ProductPreview
                    product={scraped.product}
                    reviews={scraped.existingReviews}
                    cached={scraped.cached}
                    adapter={scraped.adapter}
                    warnings={scraped.warnings}
                  />
                </div>
              )}

              {showOutput && (
                <div ref={outputRef} className="scroll-anchor">
                  <ReviewOutput
                    streaming={streaming}
                    text={streamText}
                    result={result}
                    meta={reviewMeta}
                    stopped={stopped}
                    error={reviewError}
                    isFavorite={resultFavorite}
                    onCopy={() => void handleCopy(displayText)}
                    onStop={stopReview}
                    onRegenerate={() => void handleGenerate()}
                    onToggleFavorite={() => void toggleResultFavorite()}
                  />
                </div>
              )}

              <footer className="canvas-foot">
                <span>4–5 grounded lines</span>
                <span className="h-dot" />
                <span>Word-by-word streaming</span>
                <span className="h-dot" />
                <span>Searchable history</span>
              </footer>
            </>
          )}

          {view === 'saved' && (
            <SavedView
              version={historyVersion}
              onOpen={openInspector}
              onGoHome={() => handleNavigate('home')}
              onToast={showToast}
              onChanged={refreshHistory}
            />
          )}

          {view === 'marketplaces' && <MarketplacesView />}
          {view === 'settings' && <SettingsView />}
        </div>
      </main>

      <div
        className={`drawer-backdrop ${historyOpen ? 'open' : ''}`}
        onClick={() => setHistoryOpen(false)}
        aria-hidden="true"
      />

      <HistoryPanel
        items={historyItems}
        total={historyTotal}
        loading={historyLoading}
        loadingMore={historyLoadingMore}
        error={historyError}
        nextCursor={nextCursor}
        query={query}
        favOnly={favOnly}
        activeId={result?.historyId ?? inspectorId}
        open={historyOpen}
        pulse={historyPulse}
        searchRef={searchRef}
        onQueryChange={setQuery}
        onFavOnlyChange={setFavOnly}
        onLoadMore={() => void loadHistory(true, nextCursor)}
        onRetry={() => void loadHistory()}
        onOpen={openInspector}
        onToggleFavorite={(item) => void toggleHistoryFavorite(item)}
        onNewReview={handleNewReview}
        onClose={() => setHistoryOpen(false)}
      />

      <nav className="tabbar" aria-label="Primary">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`tab ${view === tab.id ? 'active' : ''}`}
            aria-current={view === tab.id ? 'page' : undefined}
            onClick={() => handleNavigate(tab.id)}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>

      {inspectorId !== null && (
        <InspectorModal
          id={inspectorId}
          onClose={() => setInspectorId(null)}
          onChanged={handleHistoryChanged}
          onDeleted={handleHistoryDeleted}
          onToast={showToast}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
