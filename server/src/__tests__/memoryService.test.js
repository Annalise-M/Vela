import { describe, it, expect } from 'vitest';

// Import pure functions directly — no DB/API mocking needed
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// Mock dependencies that memoryService requires at load time
const postgresPath = require.resolve('../db/postgres.js');
require.cache[postgresPath] = {
  id: postgresPath, filename: postgresPath, loaded: true,
  exports: { query: () => ({ rows: [] }), pool: {} },
};

const { splitProtectedFacts, reinsertProtectedFacts, wordCount, PROTECTED_HEADER } = require('../services/memoryService.js');

describe('splitProtectedFacts', () => {
  it('returns empty protectedBlock when no section exists', () => {
    const text = '## SHOP IDENTITY\nSome shop info\n\n## LISTING ROSTER\nListings here';
    const { protectedBlock, rest } = splitProtectedFacts(text);
    expect(protectedBlock).toBe('');
    expect(rest).toBe(text);
  });

  it('extracts protected section at the top', () => {
    const text = '## PROTECTED FACTS\n[Jun 1] Orders are from family\n\n## SHOP IDENTITY\nShop info';
    const { protectedBlock, rest } = splitProtectedFacts(text);
    expect(protectedBlock).toBe('## PROTECTED FACTS\n[Jun 1] Orders are from family');
    expect(rest).toBe('## SHOP IDENTITY\nShop info');
  });

  it('extracts protected section in the middle', () => {
    const text = '## SHOP IDENTITY\nShop info\n\n## PROTECTED FACTS\n[Jun 1] Fact one\n[Jun 2] Fact two\n\n## LISTING ROSTER\nListings';
    const { protectedBlock, rest } = splitProtectedFacts(text);
    expect(protectedBlock).toBe('## PROTECTED FACTS\n[Jun 1] Fact one\n[Jun 2] Fact two');
    expect(rest).toContain('## SHOP IDENTITY');
    expect(rest).toContain('## LISTING ROSTER');
    expect(rest).not.toContain('PROTECTED FACTS');
  });

  it('extracts protected section at the end', () => {
    const text = '## SHOP IDENTITY\nShop info\n\n## PROTECTED FACTS\n[Jun 1] Important fact';
    const { protectedBlock, rest } = splitProtectedFacts(text);
    expect(protectedBlock).toBe('## PROTECTED FACTS\n[Jun 1] Important fact');
    expect(rest).toBe('## SHOP IDENTITY\nShop info');
  });

  it('handles empty input', () => {
    const { protectedBlock, rest } = splitProtectedFacts('');
    expect(protectedBlock).toBe('');
    expect(rest).toBe('');
  });

  it('handles null input', () => {
    const { protectedBlock, rest } = splitProtectedFacts(null);
    expect(protectedBlock).toBe('');
    expect(rest).toBe('');
  });

  it('handles protected section with no content after header', () => {
    const text = '## PROTECTED FACTS';
    const { protectedBlock, rest } = splitProtectedFacts(text);
    expect(protectedBlock).toBe('## PROTECTED FACTS');
    expect(rest).toBe('');
  });

  it('preserves multiple facts in protected section', () => {
    const facts = [
      '[Jun 1] Orders from family, not real customers',
      '[Jun 1] Cindy has not purchased yet',
      '[Jun 2] Revenue is $0 from real customers',
    ].join('\n');
    const text = `## PROTECTED FACTS\n${facts}\n\n## SHOP IDENTITY\nInfo`;
    const { protectedBlock } = splitProtectedFacts(text);
    expect(protectedBlock).toContain('Orders from family');
    expect(protectedBlock).toContain('Cindy has not purchased');
    expect(protectedBlock).toContain('Revenue is $0');
  });
});

describe('reinsertProtectedFacts', () => {
  it('returns body unchanged when no protected block', () => {
    const body = '## SHOP IDENTITY\nInfo here';
    expect(reinsertProtectedFacts('', body)).toBe(body);
  });

  it('prepends protected block before body', () => {
    const block = '## PROTECTED FACTS\n[Jun 1] Key fact';
    const body = '## SHOP IDENTITY\nInfo';
    const result = reinsertProtectedFacts(block, body);
    expect(result.startsWith('## PROTECTED FACTS')).toBe(true);
    expect(result).toContain('## SHOP IDENTITY');
    expect(result.indexOf('PROTECTED FACTS')).toBeLessThan(result.indexOf('SHOP IDENTITY'));
  });

  it('round-trips with splitProtectedFacts', () => {
    const original = '## PROTECTED FACTS\n[Jun 1] Fact\n\n## SHOP IDENTITY\nInfo\n\n## LISTING ROSTER\nListings';
    const { protectedBlock, rest } = splitProtectedFacts(original);
    const rebuilt = reinsertProtectedFacts(protectedBlock, rest);
    expect(rebuilt).toContain('## PROTECTED FACTS');
    expect(rebuilt).toContain('[Jun 1] Fact');
    expect(rebuilt).toContain('## SHOP IDENTITY');
    expect(rebuilt).toContain('## LISTING ROSTER');
  });
});

describe('wordCount', () => {
  it('counts words correctly', () => {
    expect(wordCount('hello world')).toBe(2);
    expect(wordCount('one two three four five')).toBe(5);
  });

  it('returns 0 for empty/null', () => {
    expect(wordCount('')).toBe(0);
    expect(wordCount(null)).toBe(0);
  });
});
