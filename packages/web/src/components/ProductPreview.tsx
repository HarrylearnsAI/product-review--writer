import { useEffect, useMemo, useState } from 'react';
import type { ExistingReview, Product } from '../types';
import { formatNumber, formatPrice, marketplaceLabel, scrapeSourceLabel } from '../format';
import { InfoIcon, ShoppingBagIcon } from './Icons';
import { Stars } from './Stars';

interface ProductPreviewProps {
  product: Product;
  reviews: ExistingReview[];
  cached: boolean;
  adapter: string;
  warnings: string[];
}

const MAX_IMAGES = 6;
const MAX_QUOTES = 3;
const DESC_LIMIT = 240;

function quoteHeading(review: ExistingReview): string {
  if (review.title) return review.title;
  return review.author ? `Buyer · ${review.author}` : 'Buyer review';
}

export function ProductPreview({ product, reviews, cached, adapter, warnings }: ProductPreviewProps) {
  const images = useMemo(() => product.images.filter(Boolean).slice(0, MAX_IMAGES), [product.images]);
  const [active, setActive] = useState(0);
  const [broken, setBroken] = useState<Record<number, boolean>>({});
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setActive(0);
    setBroken({});
    setExpanded(false);
  }, [product.id]);

  const description = product.description ?? '';
  const isLongDesc = description.length > DESC_LIMIT;
  const mainSrc = images[active];
  const mainVisible = Boolean(mainSrc) && !broken[active];
  const quotes = useMemo(() => {
    const seen = new Set<string>();
    const out: ExistingReview[] = [];
    for (const review of reviews) {
      const key = review.text.toLowerCase().replace(/\s+/g, ' ').slice(0, 90);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(review);
      if (out.length >= MAX_QUOTES) break;
    }
    return out;
  }, [reviews]);

  const totalReviews = reviews.length;

  return (
    <section className="preview" aria-label="Product preview">
      <div className="preview-head">
        <span className="section-label">Product preview</span>
        <span className="source-chip" title={scrapeSourceLabel(adapter)}>
          <span className={`dot ${cached ? 'dot-cache' : 'dot-live'}`} />
          {cached ? 'Cached' : 'Live scrape'} · {marketplaceLabel(product.marketplace)}
        </span>
      </div>

      <div className="preview-grid">
        <div className="gallery">
          <div className="gallery-main">
            {mainVisible ? (
              <img
                key={mainSrc}
                src={mainSrc}
                alt={product.name}
                referrerPolicy="no-referrer"
                onError={() => setBroken((prev) => ({ ...prev, [active]: true }))}
              />
            ) : (
              <span className="gallery-empty" aria-hidden="true">
                <ShoppingBagIcon size={30} />
              </span>
            )}
          </div>
          {images.length > 1 && (
            <div className="gallery-thumbs">
              {images.map((src, index) =>
                broken[index] ? null : (
                  <button
                    key={`${src}-${index}`}
                    type="button"
                    className={`gallery-thumb ${index === active ? 'active' : ''}`}
                    onClick={() => setActive(index)}
                    aria-label={`Show image ${index + 1}`}
                    aria-pressed={index === active}
                  >
                    <img
                      src={src}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() => setBroken((prev) => ({ ...prev, [index]: true }))}
                    />
                  </button>
                ),
              )}
            </div>
          )}
        </div>

        <div className="p-info">
          <div className="p-eyebrow">
            {product.brand ? <span className="p-brand">{product.brand}</span> : null}
            {product.category ? <span className="p-cat">{product.category}</span> : null}
            {product.seller && product.seller !== product.brand ? (
              <span className="p-cat">Sold by {product.seller}</span>
            ) : null}
          </div>

          <h3 className="p-title">{product.name}</h3>

          <div className="p-price-row">
            <span className="p-price">{formatPrice(product.price, product.currency)}</span>
            {product.rating !== null && product.rating !== undefined ? (
              <span className="p-rating" title={`${product.rating} out of 5`}>
                <Stars value={product.rating} size={14} />
                <span className="p-rating-num">{product.rating.toFixed(1)}</span>
                {product.ratingCount ? (
                  <span className="p-rating-count">({formatNumber(product.ratingCount)} ratings)</span>
                ) : null}
              </span>
            ) : null}
          </div>

          {product.availability ? <div className="p-avail">{product.availability}</div> : null}

          {description ? (
            <div className="p-desc-wrap">
              <p className={`p-desc ${isLongDesc && !expanded ? 'clamped' : ''}`}>{description}</p>
              {isLongDesc && (
                <button type="button" className="link-btn" onClick={() => setExpanded((v) => !v)}>
                  {expanded ? 'Show less' : 'Read more'}
                </button>
              )}
            </div>
          ) : (
            <p className="p-desc muted">No description was found on this listing.</p>
          )}
        </div>
      </div>

      {quotes.length > 0 && (
        <div className="quotes">
          <div className="quotes-head">
            <span className="section-label">What buyers mention</span>
            <span className="quotes-count">
              {totalReviews} buyer {totalReviews === 1 ? 'excerpt' : 'excerpts'} used as style &amp; context
            </span>
          </div>
          <div className="quotes-grid">
            {quotes.map((review) => (
              <figure className="quote" key={review.id}>
                <div className="quote-top">
                  {review.rating !== null && review.rating !== undefined ? <Stars value={review.rating} size={12} /> : null}
                  <figcaption className="quote-src">{quoteHeading(review)}</figcaption>
                </div>
                <blockquote>{review.text}</blockquote>
              </figure>
            ))}
          </div>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="preview-notes">
          {warnings.map((warning, index) => (
            <p key={index}>
              <InfoIcon size={14} />
              <span>{warning}</span>
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
