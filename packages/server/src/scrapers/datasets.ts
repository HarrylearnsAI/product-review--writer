/**
 * Pre-built Bright Data Scraper API dataset IDs.
 * Verified 2026-12-21 against https://docs.brightdata.com/scrapers.json
 * and each dataset's schema at https://docs.brightdata.com/scrapers/{id}.json.
 * Do not reuse these IDs for other sites — look them up in scrapers.json if they change.
 */
export const DATASETS = {
  /** Amazon products — input {url}; returns title, price, images, features, rating… */
  amazonProducts: 'gd_l7q7dkf244hwjntr0',
  /** Amazon Reviews — input {url, max_reviews}; returns one record per review. */
  amazonReviews: 'gd_le8e811kzy4ggddlq',
  /** Flipkart Products (unified schema) — input {url}. */
  flipkartProducts: 'gd_mljhtaoe2n284ux79e',
  /** Flipkart Reviews — input {url, sku, pid?}; returns one record per review. */
  flipkartReviews: 'gd_mj9jrgoy1f93j7k7cq',
  /** Fetch API (formerly Crawl API) — input {url}; returns ld_json, page_html, markdown, html2text, page_title. */
  fetchPage: 'gd_m6gjtfmeh43we6cqc',
} as const;
