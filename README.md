# Review Writer

A web app that turns a product link into a short, natural-sounding buyer review
(4–6 lines), grounded in the listing and adaptable to your own take.

## What it does

- Paste a product link, optionally add your own impression, pick a tone, and get
  a concise review streamed live.
- Reviews stay short and human, with Copy, Regenerate, Save, and Stop actions.
- Keeps a searchable history with favorites and a simple saved-reviews view.
- Clean, minimal interface across desktop and mobile, with friendly empty states.

## Stack

- React + Vite frontend
- Node/TypeScript API with streaming responses
- PostgreSQL for persistence

## Getting started

```bash
npm install
cp .env.example .env   # fill in the required keys
npm run dev
```

For a production-style build:

```bash
npm run build
npm start
```

`npm run typecheck` checks both packages. Server configuration belongs in
`.env` (git-ignored) and is never exposed to the browser.
