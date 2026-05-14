import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Connect from '../pages/Connect';

beforeEach(() => {
  vi.restoreAllMocks();
});

function renderConnect() {
  return render(
    <MemoryRouter>
      <Connect />
    </MemoryRouter>
  );
}

describe('Connect', () => {
  it('shows checking state initially', () => {
    global.fetch = vi.fn(() => new Promise(() => {}));
    renderConnect();
    expect(screen.getByText('Checking connection...')).toBeInTheDocument();
  });

  it('shows connect button when not connected', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ connected: false }),
    });
    renderConnect();
    await waitFor(() => {
      expect(screen.getByText('Connect with Etsy')).toBeInTheDocument();
    });
  });

  it('shows connected state', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ connected: true }),
    });
    renderConnect();
    await waitFor(() => {
      expect(screen.getByText('Shop connected')).toBeInTheDocument();
    });
  });

  it('shows connect button with correct link', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ connected: false }),
    });
    renderConnect();
    await waitFor(() => {
      const link = screen.getByRole('link', { name: 'Connect with Etsy' });
      expect(link).toHaveAttribute('href', expect.stringContaining('/api/auth/etsy/start'));
    });
  });
});
