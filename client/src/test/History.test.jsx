import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import History from '../pages/History';

beforeEach(() => {
  vi.restoreAllMocks();
});

function renderHistory() {
  return render(
    <MemoryRouter>
      <History />
    </MemoryRouter>
  );
}

describe('History', () => {
  it('shows loading state', () => {
    global.fetch = vi.fn(() => new Promise(() => {}));
    renderHistory();
    expect(screen.getByText('Loading history...')).toBeInTheDocument();
  });

  it('shows empty state when no briefs', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([]),
    });
    renderHistory();
    await waitFor(() => {
      expect(screen.getByText('No briefs yet')).toBeInTheDocument();
    });
  });

  it('renders brief list', async () => {
    const briefs = [
      {
        id: 'b1',
        date: '2026-05-13T12:00:00Z',
        headline: 'First brief',
        dataSources: { etsyApi: true, screenshot: false },
        markdown: '# Test',
      },
      {
        id: 'b2',
        date: '2026-05-12T12:00:00Z',
        headline: 'Second brief',
        dataSources: { etsyApi: true, screenshot: true },
        markdown: '# Test 2',
      },
    ];
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(briefs),
    });
    renderHistory();
    await waitFor(() => {
      expect(screen.getByText('First brief')).toBeInTheDocument();
      expect(screen.getByText('Second brief')).toBeInTheDocument();
    });
  });
});
