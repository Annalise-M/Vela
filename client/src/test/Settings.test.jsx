import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Settings from '../pages/Settings';

const mockSettings = {
  shopName: 'TestShop',
  launchDate: '2026-04-11',
  niche: 'PCOS',
  stage: 'pre-first-sale',
  seoUpdateDate: '2026-04-18',
  briefTone: 'balanced',
  priorityFocus: 'all',
  notes: '',
  etsyConnected: false,
  anthropicConnected: true,
};

beforeEach(() => {
  vi.restoreAllMocks();
});

function renderSettings() {
  return render(
    <MemoryRouter>
      <Settings />
    </MemoryRouter>
  );
}

describe('Settings', () => {
  it('shows loading skeleton initially', () => {
    global.fetch = vi.fn(() => new Promise(() => {})); // never resolves
    renderSettings();
    // Should not show title yet (still loading)
    expect(screen.queryByText('Settings')).not.toBeInTheDocument();
  });

  it('loads and displays settings', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockSettings),
    });
    renderSettings();
    await waitFor(() => {
      expect(screen.getByDisplayValue('TestShop')).toBeInTheDocument();
    });
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('shows error on fetch failure', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      json: () => Promise.resolve({}),
    });
    renderSettings();
    await waitFor(() => {
      expect(screen.getByText(/Failed to load settings/)).toBeInTheDocument();
    });
  });

  it('shows connection status badges', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockSettings),
    });
    renderSettings();
    await waitFor(() => {
      expect(screen.getByText('Connected')).toBeInTheDocument(); // anthropic
      expect(screen.getByText('Pending approval')).toBeInTheDocument(); // etsy
    });
  });

  it('saves settings on button click', async () => {
    const user = userEvent.setup();
    global.fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(mockSettings) })        // GET /settings
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({}) })                  // GET /debug/memory-stats
      .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ success: true }) });   // POST /settings/save

    renderSettings();
    await waitFor(() => screen.getByText('Save Settings'));
    await user.click(screen.getByText('Save Settings'));
    await waitFor(() => {
      expect(screen.getByText('Saved')).toBeInTheDocument();
    });
  });
});
