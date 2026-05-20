# Vela

AI-powered Etsy shop intelligence agent. Replaces the daily manual stats check-in with an automated brief that gets smarter over time.

Upload screenshots from your Etsy seller dashboard, connect via OAuth for live shop data, and Vela synthesizes everything into a prioritized daily brief with compounding memory.

## How It Works

1. **Connect** your Etsy shop via OAuth (read-only access to shop, listings, orders)
2. **Upload** screenshots from your Etsy seller dashboard (ads, traffic, search terms — data the API doesn't expose)
3. **Generate** a daily brief — Claude Vision extracts screenshot data, merges it with live API data, and produces an actionable summary
4. **Track** listing performance, experiments, and milestones over time as Vela builds memory across briefs

## Architecture

```
client/                React + Vite (port 5173)
  src/
    pages/             Dashboard, Tracking, History, Settings, Connect, Login, Register
    components/        BriefCard, GuidedUpload, TrendChart, Sparkline, Nav, Onboarding
    context/           AuthContext (session-based auth)
    styles/            CSS Modules + global CSS variables

server/                Node/Express (port 3003, CommonJS)
  src/
    routes/            auth, brief, tracking, settings, upload, users, ping
    services/          briefService, visionService, mergeExtracted, embeddings, briefValidator, screenshotCache
    prompts/           dailyBrief, screenshotAnalysis
    db/                postgres, database, migrate
    middleware/        auth (session-based)
    utils/             retry
```

### Data Pipeline

```
Screenshots (multer) ──> Claude Vision (extract structured JSON)
                              │
Etsy OAuth API ──────────> mergeExtracted ──> Claude (daily brief prompt)
  - Shop stats                                    │
  - Active listings                          briefValidator (fact-check pass)
  - Recent receipts                               │
                                             Save brief + embedding
                                                  │
Previous briefs ──> embeddings (MiniLM-L6) ──> Memory context for next brief
```

### Database (PostgreSQL)

- **users** — email/password auth
- **tokens** — Etsy OAuth tokens per user
- **briefs** — generated briefs with embeddings for semantic search
- **shop_pulse** — aggregated shop metrics (visits, ad impressions, CTR, sales)
- **listing_pulse** / **listing_pulse_history** — per-listing CTR tracking with trend detection
- **experiments** — A/B tests and changes (hero swaps, SEO updates, ad toggles, price tests)
- **milestones** — shop journey milestones (first sale, first review, 10 sales, etc.)
- **settings** — per-user shop config (niche, launch date, stage, brief tone, priority focus)
- **screenshot_cache** — deduplicated by file hash to avoid re-processing
- **session** — server-side session store

### Key Design Decisions

- **Screenshot-first approach**: Etsy's API has no endpoints for views, visits, traffic sources, search terms, or ad performance. Screenshots + Claude Vision is the only compliant way to get this data.
- **Brief validation**: A second Claude pass fact-checks the brief against known constraints (budget language, low-impression listings, recent experiments).
- **Semantic memory**: Each brief is embedded (MiniLM-L6-v2) and stored. When generating new briefs, similar past briefs are retrieved for context — this is how Vela "compounds" intelligence.
- **CSS Modules + CSS variables**: No Tailwind, no CSS-in-JS. Each component gets its own `.module.css` file. Global design tokens in `client/src/styles/global.css`.

## Tech Stack

| Layer | Tech |
|-------|------|
| Server | Express 5, Node.js (CommonJS) |
| Database | PostgreSQL, pg driver |
| AI | Claude API (@anthropic-ai/sdk), Claude Vision |
| Embeddings | Xenova/transformers (MiniLM-L6-v2, runs locally) |
| Auth | express-session + connect-pg-simple, bcrypt |
| File upload | multer (memory storage) |
| Client | React 19, Vite 8 |
| Routing | react-router-dom v7 |
| Charts | visx (trend charts, sparklines) |
| Styling | CSS Modules + CSS custom properties |
| Testing | Vitest, Testing Library |

## Setup

### Prerequisites

- Node.js 18+
- PostgreSQL
- Etsy API credentials (API key + OAuth redirect)
- Anthropic API key

### Environment Variables

Create `server/.env`:

```env
DATABASE_URL=postgresql://user:pass@localhost:5432/vela
SESSION_SECRET=your-session-secret
ANTHROPIC_API_KEY=sk-ant-...
ETSY_API_KEY=your-etsy-api-key
ETSY_REDIRECT_URI=http://localhost:5173/connect
CLIENT_URL=http://localhost:5173
```

### Install & Run

```bash
npm install
cd server && npm install
cd ../client && npm install
cd ..

# Run both server and client
npm run dev
```

The database schema auto-migrates on server start.

### Deployment

- **Server**: Railway (with `trust proxy` for HTTPS cookies)
- **Client**: Netlify (static build)

Production environment requires `NODE_ENV=production` and a `.npmrc` with `legacy-peer-deps=true` for React 19 compatibility.

## Etsy API Coverage

What the API provides:
- Shop info (name, sales count, review stats, favorers)
- Listings (title, price, tags, quantity, favorers)
- Receipts/orders (buyer info, line items, totals, shipping)
- Reviews (text, rating)

What requires screenshots:
- Visit/view counts and traffic sources
- Search terms and search analytics
- Etsy Ads performance (spend, impressions, clicks, CTR, ROAS)
- Conversion rates
- Any time-series performance data

See the full audit in the [Etsy API audit notes](https://github.com/anthropics/claude-code).

## Project Status

### Built

- [x] Auth system (register, login, sessions)
- [x] Etsy OAuth connect flow
- [x] Screenshot upload with guided multi-step UX
- [x] Claude Vision extraction pipeline
- [x] Etsy API data fetching (shop, listings, receipts)
- [x] Data merge (screenshots + API)
- [x] AI daily brief generation with validation
- [x] Screenshot caching (hash-based deduplication)
- [x] Shop pulse tracking
- [x] Listing CTR tracking with trend detection + sparklines
- [x] Experiment logging (hero swaps, SEO, ads, pricing)
- [x] Milestone system
- [x] Brief history with semantic search (embeddings)
- [x] Onboarding flow
- [x] Configurable settings (niche, stage, tone, priority focus)
- [x] Deployed (Railway + Netlify)

### Next

- [ ] Reduce screenshot friction (batch upload UX, better guidance)
- [ ] Deeper brief memory (cross-brief trend analysis, "last week you said...")
- [ ] Automated brief delivery (email/notifications)
- [ ] Test coverage for core pipeline (vision, merge, brief generation)
- [ ] Mobile-friendly upload experience
