import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

// For CJS mocking, we need to intercept require before database.js loads
// Use Node's module system directly
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// Preload the postgres module path and replace it in require cache
const postgresPath = require.resolve('../db/postgres.js');
const mockQuery = vi.fn();
require.cache[postgresPath] = {
  id: postgresPath,
  filename: postgresPath,
  loaded: true,
  exports: {
    query: (...args) => mockQuery(...args),
    pool: {},
  },
};

// Now require database — it will get our mock
const db = require('../db/database.js');

afterAll(() => {
  delete require.cache[postgresPath];
});

beforeEach(() => {
  mockQuery.mockReset();
});

describe('getShopPulse', () => {
  it('returns the first row', async () => {
    const row = { id: 1, visits_30d: 100, sales: 5 };
    mockQuery.mockResolvedValue({ rows: [row] });
    const result = await db.getShopPulse();
    expect(result).toEqual(row);
  });

  it('returns undefined when no rows', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const result = await db.getShopPulse();
    expect(result).toBeUndefined();
  });
});

describe('updateShopPulse', () => {
  it('passes values through COALESCE update', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.updateShopPulse({ visits_30d: 200, sales: 10 });
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const params = mockQuery.mock.calls[0][1];
    expect(params[0]).toBe(200);
    expect(params[5]).toBe(10);
  });

  it('passes null for unset fields', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.updateShopPulse({ visits_30d: 50 });
    const params = mockQuery.mock.calls[0][1];
    expect(params[0]).toBe(50);
    expect(params[5]).toBeNull();
  });
});

describe('getSettings', () => {
  it('returns key-value object', async () => {
    mockQuery.mockResolvedValue({
      rows: [
        { key: 'shop_name', value: 'TestShop' },
        { key: 'niche', value: 'PCOS' },
      ],
    });
    const result = await db.getSettings();
    expect(result).toEqual({ shop_name: 'TestShop', niche: 'PCOS' });
  });

  it('returns empty object when no settings', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const result = await db.getSettings();
    expect(result).toEqual({});
  });
});

describe('saveSetting', () => {
  it('upserts setting with key and value', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.saveSetting('niche', 'Health');
    expect(mockQuery.mock.calls[0][1]).toEqual(['niche', 'Health']);
  });
});

describe('getToken', () => {
  it('returns token row for shop', async () => {
    const token = { shop_id: 'shop1', access_token: 'abc' };
    mockQuery.mockResolvedValue({ rows: [token] });
    const result = await db.getToken('shop1');
    expect(result).toEqual(token);
  });

  it('returns null when no token', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const result = await db.getToken('shop1');
    expect(result).toBeNull();
  });
});

describe('saveBrief', () => {
  it('inserts brief with correct params', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.saveBrief({
      id: 'brief_1',
      date: '2026-05-13',
      headline: 'Test',
      markdown: '# Hello',
      dataSources: { etsyApi: true },
    });
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const params = mockQuery.mock.calls[0][1];
    expect(params[0]).toBe('brief_1');
    expect(params[2]).toBe('Test');
  });
});

describe('getBriefs', () => {
  it('returns briefs ordered by date DESC', async () => {
    const briefs = [{ id: 'b2' }, { id: 'b1' }];
    mockQuery.mockResolvedValue({ rows: briefs });
    const result = await db.getBriefs();
    expect(result).toEqual(briefs);
    expect(mockQuery.mock.calls[0][0]).toContain('ORDER BY date DESC');
  });

  it('applies limit parameter', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.getBriefs({ limit: 3 });
    expect(mockQuery.mock.calls[0][0]).toContain('LIMIT');
    expect(mockQuery.mock.calls[0][1]).toContain(3);
  });

  it('applies excludeToday filter', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.getBriefs({ excludeToday: true });
    expect(mockQuery.mock.calls[0][0]).toContain('WHERE date <');
  });
});

describe('getBriefCount', () => {
  it('returns integer count', async () => {
    mockQuery.mockResolvedValue({ rows: [{ count: '42' }] });
    const result = await db.getBriefCount();
    expect(result).toBe(42);
  });
});

describe('addExperiment', () => {
  it('creates experiment and returns it', async () => {
    const exp = { id: 'exp_abc', type: 'hero_swap', listing: 'Test' };
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [exp] });
    const result = await db.addExperiment({
      type: 'hero_swap', listing: 'Test', description: 'Changed hero',
    });
    expect(result).toEqual(exp);
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });
});

describe('deleteExperiment', () => {
  it('returns null for non-existent experiment', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const result = await db.deleteExperiment('nonexistent');
    expect(result).toBeNull();
  });

  it('deletes and returns existing experiment', async () => {
    const exp = { id: 'exp_1', type: 'seo_update' };
    mockQuery
      .mockResolvedValueOnce({ rows: [exp] })
      .mockResolvedValueOnce({ rows: [] });
    const result = await db.deleteExperiment('exp_1');
    expect(result).toEqual(exp);
  });
});

describe('achieveMilestone', () => {
  it('updates milestone with achieved flag', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.achieveMilestone('first_sale');
    expect(mockQuery.mock.calls[0][1]).toEqual(['first_sale']);
    expect(mockQuery.mock.calls[0][0]).toContain('achieved = TRUE');
  });
});

describe('OAuth state helpers', () => {
  it('saveOAuthState deletes expired then inserts', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.saveOAuthState('state123', 'verifier456', '2026-12-31');
    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockQuery.mock.calls[0][0]).toContain('DELETE');
    expect(mockQuery.mock.calls[1][0]).toContain('INSERT');
  });

  it('getOAuthState returns null when not found', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const result = await db.getOAuthState('missing');
    expect(result).toBeNull();
  });

  it('deleteOAuthState removes by state key', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.deleteOAuthState('state123');
    expect(mockQuery.mock.calls[0][1]).toEqual(['state123']);
  });
});
