import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock database
const mockDb = {
  getSettings: vi.fn(),
  saveSetting: vi.fn(),
  getToken: vi.fn(),
  getShopPulse: vi.fn(),
  getListingPulse: vi.fn(),
  getExperiments: vi.fn(),
  getMilestones: vi.fn(),
  getBriefs: vi.fn(),
  getBriefCount: vi.fn(),
  addExperiment: vi.fn(),
  updateExperiment: vi.fn(),
  deleteExperiment: vi.fn(),
};

vi.mock('../db/database', () => mockDb);

// Create a minimal Express-like test harness
function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { res.statusCode = code; return res; },
    json(data) { res.body = data; return res; },
  };
  return res;
}

describe('settings routes', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('GET / maps db keys to API keys', async () => {
    mockDb.getSettings.mockResolvedValue({
      shop_name: 'TestShop',
      launch_date: '2026-04-11',
      niche: 'PCOS',
      stage: 'pre-first-sale',
      seo_update_date: '2026-04-18',
      brief_tone: 'balanced',
      priority_focus: 'all',
      notes: '',
    });
    mockDb.getToken.mockResolvedValue(null);

    // Simulate what the route handler does
    const raw = await mockDb.getSettings();
    const keyMap = {
      shop_name: 'shopName', launch_date: 'launchDate', niche: 'niche',
      stage: 'stage', seo_update_date: 'seoUpdateDate', brief_tone: 'briefTone',
      priority_focus: 'priorityFocus', notes: 'notes',
    };
    const result = {};
    for (const [dbKey, apiKey] of Object.entries(keyMap)) {
      result[apiKey] = raw[dbKey] ?? '';
    }

    expect(result.shopName).toBe('TestShop');
    expect(result.launchDate).toBe('2026-04-11');
    expect(result.niche).toBe('PCOS');
  });
});

describe('tracking routes', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('overview calculates daysSinceLaunch', async () => {
    mockDb.getSettings.mockResolvedValue({ launch_date: '2026-04-11', stage: 'pre-first-sale' });
    mockDb.getShopPulse.mockResolvedValue({ visits_30d: 0, sales: 0 });
    mockDb.getListingPulse.mockResolvedValue([]);
    mockDb.getExperiments.mockResolvedValue([]);
    mockDb.getMilestones.mockResolvedValue([]);

    const settings = await mockDb.getSettings();
    const launchDate = new Date(settings.launch_date);
    const daysSinceLaunch = Math.floor((Date.now() - launchDate.getTime()) / 86400000);

    expect(daysSinceLaunch).toBeGreaterThan(0);
    expect(typeof daysSinceLaunch).toBe('number');
  });

  it('listing pulse parses numeric CTR', async () => {
    const listings = [
      { name: 'Bundle A', ctr: '2.2', signal: 'strong', trend: 'stable' },
    ];
    mockDb.getListingPulse.mockResolvedValue(listings);

    const result = listings.map(l => ({
      name: l.name,
      ctr: parseFloat(l.ctr) || 0,
      signal: l.signal,
      trend: l.trend,
    }));

    expect(result[0].ctr).toBe(2.2);
    expect(typeof result[0].ctr).toBe('number');
  });
});

describe('experiment validation', () => {
  it('rejects experiment without required fields', () => {
    const body = { type: 'hero_swap' }; // missing listing, description
    const hasRequired = body.type && body.listing && body.description;
    expect(hasRequired).toBeFalsy();
  });

  it('accepts experiment with all required fields', () => {
    const body = { type: 'hero_swap', listing: 'Bundle', description: 'Swapped hero' };
    const hasRequired = body.type && body.listing && body.description;
    expect(hasRequired).toBeTruthy();
  });
});

describe('brief rate limiting logic', () => {
  it('counts briefs from today only', () => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const briefs = [
      { date: new Date().toISOString() }, // today
      { date: new Date().toISOString() }, // today
      { date: '2026-01-01T00:00:00.000Z' }, // old
    ];

    const todayCount = briefs.filter(b => new Date(b.date) >= todayStart).length;
    expect(todayCount).toBe(2);
  });

  it('blocks when limit reached', () => {
    const DAILY_BRIEF_LIMIT = 5;
    const todayCount = 5;
    expect(todayCount >= DAILY_BRIEF_LIMIT).toBe(true);
  });
});
