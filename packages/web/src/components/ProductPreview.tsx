import { useEffect, useState } from 'react';
import type { Product } from '../types';
import { formatPrice } from '../format';
import { ShoppingBagIcon } from './Icons';

interface ProductPreviewProps {
  product: Product;
}

const DESC_LIMIT = 200;

export function ProductPreview({ product }: ProductPreviewProps) {
  const [broken, setBroken] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setBroken(false);
    setExpanded(false);
  }, [product.id]);

  const image = product.images.find(Boolean) ?? null;
  const description = product.description?.trim() ?? '';
  const isLongDesc = description.length > DESC_LIMIT;
  const shownDesc = !expanded && isLongDesc ? `${description.slice(0, DESC_LIMIT).trimEnd()}…` : description;

  return (
    <section className="preview" aria-label="Product">
      <div className="preview-head">
        <span className="section-label">Product</span>
      </div>

      <div className="preview-grid">
        <div className="gallery">
          <div className="gallery-main">
            {image && !broken ? (
              <img
                src={image}
                alt={product.name}
                referrerPolicy="no-referrer"
                onError={() => setBroken(true)}
              />
            ) : (
              <span className="gallery-empty" aria-hidden="true">
                <ShoppingBagIcon size={30} />
              </span>
            )}
          </div>
        </div>

        <div className="p-info">
          <h3 className="p-title">{product.name}</h3>
          <div className="p-price-row">
            <span className="p-price">{formatPrice(product.price, product.currency)}</span>
          </div>

          {description ? (
            <div className="p-desc-wrap">
              <p className="p-desc">{shownDesc}</p>
              {isLongDesc && (
                <button type="button" className="link-btn" onClick={() => setExpanded((v) => !v)}>
                  {expanded ? 'Show less' : 'Read more'}
                </button>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
