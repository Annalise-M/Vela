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

const USER_ID = 1;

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
    const result = await db.getShopPulse(USER_ID);
    expect(result).toEqual(row);
  });

  it('returns null when no rows', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const result = await db.getShopPulse(USER_ID);
    expect(result).toBeNull();
  });
});

describe('updateShopPulse', () => {
  it('passes values through COALESCE update', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.updateShopPulse(USER_ID, { visits_30d: 200, sales: 10 });
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const params = mockQuery.mock.calls[0][1];
    expect(params[0]).toBe(USER_ID);
    expect(params[1]).toBe(200);
    expect(params[6]).toBe(10);
  });

  it('passes null for unset fields', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.updateShopPulse(USER_ID, { visits_30d: 50 });
    const params = mockQuery.mock.calls[0][1];
    expect(params[0]).toBe(USER_ID);
    expect(params[1]).toBe(50);
    expect(params[6]).toBeNull();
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
    const result = await db.getSettings(USER_ID);
    expect(result).toEqual({ shop_name: 'TestShop', niche: 'PCOS' });
  });

  it('returns empty object when no settings', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const result = await db.getSettings(USER_ID);
    expect(result).toEqual({});
  });
});

describe('saveSetting', () => {
  it('upserts setting with key and value', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.saveSetting(USER_ID, 'niche', 'Health');
    expect(mockQuery.mock.calls[0][1]).toEqual(['niche', 'Health', USER_ID]);
  });
});

describe('getToken', () => {
  it('returns token row for shop', async () => {
    const token = { shop_id: 'shop1', access_token: 'abc' };
    mockQuery.mockResolvedValue({ rows: [token] });
    const result = await db.getToken(USER_ID, 'shop1');
    expect(result).toEqual(token);
  });

  it('returns null when no token', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const result = await db.getToken(USER_ID, 'shop1');
    expect(result).toBeNull();
  });
});

describe('saveBrief', () => {
  it('inserts brief with correct params', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.saveBrief(USER_ID, {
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
    expect(params[8]).toBe(USER_ID);
  });
});

describe('getBriefs', () => {
  it('returns briefs ordered by date DESC', async () => {
    const briefs = [{ id: 'b2' }, { id: 'b1' }];
    mockQuery.mockResolvedValue({ rows: briefs });
    const result = await db.getBriefs(USER_ID);
    expect(result).toEqual(briefs);
    expect(mockQuery.mock.calls[0][0]).toContain('ORDER BY date DESC');
  });

  it('applies limit parameter', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.getBriefs(USER_ID, { limit: 3 });
    expect(mockQuery.mock.calls[0][0]).toContain('LIMIT');
    expect(mockQuery.mock.calls[0][1]).toContain(3);
  });

  it('applies excludeToday filter', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.getBriefs(USER_ID, { excludeToday: true });
    expect(mockQuery.mock.calls[0][0]).toContain('date <');
  });
});

describe('getBriefCount', () => {
  it('returns integer count', async () => {
    mockQuery.mockResolvedValue({ rows: [{ count: '42' }] });
    const result = await db.getBriefCount(USER_ID);
    expect(result).toBe(42);
  });
});

describe('getShopMemory', () => {
  it('returns memory row', async () => {
    const memory = { user_id: USER_ID, content: 'test memory', brief_count: 5 };
    mockQuery.mockResolvedValue({ rows: [memory] });
    const result = await db.getShopMemory(USER_ID);
    expect(result).toEqual(memory);
  });

  it('returns null when no memory', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const result = await db.getShopMemory(USER_ID);
    expect(result).toBeNull();
  });
});

describe('addExperiment', () => {
  it('creates experiment and returns it', async () => {
    const exp = { id: 'exp_abc', type: 'hero_swap', listing: 'Test' };
    mockQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [exp] });
    const result = await db.addExperiment(USER_ID, {
      type: 'hero_swap', listing: 'Test', description: 'Changed hero',
    });
    expect(result).toEqual(exp);
    expect(mockQuery).toHaveBeenCalledTimes(2);
  });
});

describe('deleteExperiment', () => {
  it('returns null for non-existent experiment', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const result = await db.deleteExperiment(USER_ID, 'nonexistent');
    expect(result).toBeNull();
  });

  it('deletes and returns existing experiment', async () => {
    const exp = { id: 'exp_1', type: 'seo_update' };
    mockQuery
      .mockResolvedValueOnce({ rows: [exp] })
      .mockResolvedValueOnce({ rows: [] });
    const result = await db.deleteExperiment(USER_ID, 'exp_1');
    expect(result).toEqual(exp);
  });
});

describe('achieveMilestone', () => {
  it('updates milestone with achieved flag', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.achieveMilestone(USER_ID, 'first_sale');
    expect(mockQuery.mock.calls[0][1]).toEqual(['first_sale', USER_ID]);
    expect(mockQuery.mock.calls[0][0]).toContain('achieved = TRUE');
  });
});

describe('appendShopMemory', () => {
  it('appends line to existing content', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ content: '## SHOP IDENTITY\nExisting content' }] }) // getShopMemory
      .mockResolvedValueOnce({ rows: [] }); // upsert
    await db.appendShopMemory(USER_ID, '[Jun 2] New note');
    expect(mockQuery).toHaveBeenCalledTimes(2);
    const savedContent = mockQuery.mock.calls[1][1][1];
    expect(savedContent).toContain('Existing content');
    expect(savedContent).toContain('[Jun 2] New note');
  });

  it('creates PROTECTED FACTS section when protected=true and none exists', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ content: '## SHOP IDENTITY\nShop info' }] })
      .mockResolvedValueOnce({ rows: [] });
    await db.appendShopMemory(USER_ID, '[Jun 2] Orders are from family', { protected: true });
    const savedContent = mockQuery.mock.calls[1][1][1];
    expect(savedContent).toContain('## PROTECTED FACTS');
    expect(savedContent).toContain('Orders are from family');
    // Protected section should be at the top
    expect(savedContent.indexOf('## PROTECTED FACTS')).toBeLessThan(savedContent.indexOf('## SHOP IDENTITY'));
  });

  it('appends to existing PROTECTED FACTS section', async () => {
    const existing = '## PROTECTED FACTS\n[Jun 1] First fact\n\n## SHOP IDENTITY\nShop info';
    mockQuery
      .mockResolvedValueOnce({ rows: [{ content: existing }] })
      .mockResolvedValueOnce({ rows: [] });
    await db.appendShopMemory(USER_ID, '[Jun 2] Second fact', { protected: true });
    const savedContent = mockQuery.mock.calls[1][1][1];
    expect(savedContent).toContain('[Jun 1] First fact');
    expect(savedContent).toContain('[Jun 2] Second fact');
    expect(savedContent).toContain('## SHOP IDENTITY');
  });

  it('does not put normal appends into PROTECTED FACTS', async () => {
    const existing = '## PROTECTED FACTS\n[Jun 1] Protected fact\n\n## SHOP IDENTITY\nInfo';
    mockQuery
      .mockResolvedValueOnce({ rows: [{ content: existing }] })
      .mockResolvedValueOnce({ rows: [] });
    await db.appendShopMemory(USER_ID, '[Jun 2] Regular note');
    const savedContent = mockQuery.mock.calls[1][1][1];
    // Regular note should be appended at the end, not inside protected section
    const protectedEnd = savedContent.indexOf('## SHOP IDENTITY');
    const notePos = savedContent.lastIndexOf('[Jun 2] Regular note');
    expect(notePos).toBeGreaterThan(protectedEnd);
  });

  it('handles protected append to empty memory', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ content: '' }] })
      .mockResolvedValueOnce({ rows: [] });
    await db.appendShopMemory(USER_ID, '[Jun 2] First protected fact', { protected: true });
    const savedContent = mockQuery.mock.calls[1][1][1];
    expect(savedContent).toContain('## PROTECTED FACTS');
    expect(savedContent).toContain('First protected fact');
  });
});

describe('OAuth state helpers', () => {
  it('saveOAuthState deletes expired then inserts', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await db.saveOAuthState('state123', 'verifier456', '2026-12-31', USER_ID);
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
