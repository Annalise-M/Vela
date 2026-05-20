#!/usr/bin/env node
/**
 * Seed the shop_memory table with an initial memory document.
 * Usage: node scripts/seed-shop-memory.js
 */
require('dotenv').config();

const { migrate } = require('../src/db/migrate');
const { getShopMemory, saveShopMemory } = require('../src/db/database');
const { query } = require('../src/db/postgres');

const INITIAL_MEMORY = `KEMELYEN LIFE DESIGNS — SHOP MEMORY
Last updated: May 20, 2026 (Brief #8)

SHOP IDENTITY:
Digital planners and trackers for PCOS and
chronic illness. Seller has PCOS personally —
products built from lived experience.
Previously sold wrapping paper under same
shop name. Pivoted to health/wellness
digital products April 2026.

PROVEN LEVERS:
Hero image swaps are this shop's #1 confirmed
lever. April 28 swap on Ultimate Wellness Bundle:
CTR 0.8% → 1.5% (+87%) in 72hrs. Method:
replace feature-forward images with emotional
framing ("From Guessing to Knowing"). Three
additional swaps live May 15 (Nutrition System,
TTC Journey, Ultimate Bundle refinement) —
results pending May 22 assessment.

LISTING ROSTER (12 active):
Individual products (7):
  Meal Planner, Cycle & Symptom Tracker,
  Fertility/TTC Tracker, Supplement Tracker,
  Workout Tracker, Recipe Collection,
  Blood Work Tracker

Bundles (5):
  Ultimate Wellness Bundle ($69.99 anchor),
  TTC Journey Bundle, Nutrition System Bundle,
  Wellness Foundations Bundle, Starter Bundle

PERFORMANCE TIERS (as of May 17):
  Tier 1 — Proven performers:
    Blood Work Tracker: 8.8% CTR
    (low impression base — needs volume)
    Wellness Foundations Bundle: 2.2% CTR
    (highest volume + CTR combination)
    Ultimate Wellness Bundle: 1.5% CTR
    (hero swap confirmed working)
    Starter Bundle: 2.6% CTR (1 day sample)

  Tier 2 — Observation window:
    Nutrition System Bundle (swapped May 15)
    TTC Journey Bundle (swapped May 15)
    Check back: May 22

  Tier 3 — Action needed:
    Workout Tracker: 141-278 impressions, 0% CTR
    Toggled off ads May 17. Hero swap pending.

  Tier 4 — Insufficient data:
    Cycle Tracker: <50 impressions
    Fertility Tracker standalone: <50 impressions
    Recipe Collection: no hero swap yet,
    next swap candidate

FEATURED ORDER (set May 15):
  1. Blood Work Tracker
  2. Ultimate Wellness Bundle
  3. Nutrition System Bundle
  4. Wellness Foundations Bundle

ETSY ADS MECHANICS (critical):
Single daily budget, shop-wide. Auto-bidding —
Etsy controls bids. Only seller levers are:
toggle listings on/off, adjust daily budget,
improve listing quality. Never recommend
per-listing budget allocation.

TRAFFIC PICTURE (as of May 17, Day 36):
  Total visits (7-day): 30
  Ad traffic: 30% and growing
  Organic search: declining (60% drop this week)
    — may recover as SEO indexing completes
  Direct/other: +600% (Facebook post effect)
  Social: Pinterest seeded, Facebook posts live
    May 13 in 2 PCOS groups (480K combined reach)

SEO STATUS:
Full title and tag rewrite completed April 18.
Etsy indexing window: 30-45 days.
Day 29 as of May 17 — inside indexing window.
Search traffic dip is expected — reassess May 22.
If no recovery by May 22, tag audit warranted
on Supplement, Fertility, Cycle trackers.

WARM LEADS:
4 favorites with active auto-offer coupons:
  FANFAV15: 15% off (favorited item offer)
  YOUFORGOTSOMETHING: 15% (abandoned cart)
  THANKYOU: 20% (post-purchase)
No conversions yet. All offers active.

EXPERIMENTS LOG:
  Apr 28: Hero swap Ultimate Bundle → +87% CTR ✅
  May 13: Facebook community posts (480K reach)
           4+ link clicks same day. Monitoring.
  May 15: Hero swaps — Nutrition, TTC, Ultimate
           Check back: May 22
  May 15: Featured listing reorder
           Check back: May 22
  May 17: Workout Tracker toggled off ads
           Reason: 0% CTR at 141-278 impressions
           Next: hero swap before re-enabling

TIMING PATTERNS OBSERVED:
Hero swap CTR lift visible within 72hrs.
SEO changes take 14-30 days to show results.
First sale not yet achieved at Day 36.
Normal pre-first-sale range for this niche: Day 38-60.

SHOP STAGE: Pre-first-sale, Day 36
Next milestone: First sale → unlocks reviews,
algorithm momentum, repeat buyer potential.`;

const BRIEF_COUNT = 8;

async function seed() {
  // Ensure schema is up to date
  await migrate();

  // Find the user
  const { rows } = await query('SELECT id, email FROM users ORDER BY id ASC LIMIT 1');
  if (rows.length === 0) {
    console.error('No users found in database. Register first.');
    process.exit(1);
  }

  const userId = rows[0].id;
  console.log(`Seeding shop memory for user ${userId} (${rows[0].email})...`);

  // Check existing memory
  const existing = await getShopMemory(userId);
  if (existing?.content) {
    console.log(`User already has shop memory (brief_count: ${existing.brief_count}). Overwriting...`);
  }

  await saveShopMemory(userId, INITIAL_MEMORY, BRIEF_COUNT);

  // Verify
  const saved = await getShopMemory(userId);
  console.log(`Shop memory seeded successfully.`);
  console.log(`  User ID: ${userId}`);
  console.log(`  Brief count: ${saved.brief_count}`);
  console.log(`  Content length: ${saved.content.length} chars`);
  console.log(`  Updated at: ${saved.updated_at}`);

  process.exit(0);
}

seed().catch(err => {
  console.error('Seed error:', err);
  process.exit(1);
});
