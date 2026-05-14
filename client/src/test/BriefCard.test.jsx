import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import BriefCard from '../components/BriefCard/BriefCard';

const mockBrief = {
  date: '2026-05-13T12:00:00Z',
  markdown: `### 1. HEADLINE
Your shop is gaining momentum

### 2. KEY NUMBERS
- **Visits**: 150 (up 20%)
- **Favorites**: 4
- **Sales**: 0

### 3. WHAT'S WORKING
- Bundle pricing strategy
- SEO improvements showing results

### 4. WHAT NEEDS ATTENTION
- Low conversion rate
- Missing product photos

### 5. TODAY'S ACTIONS
- [HIGH] Update hero images
- [MEDIUM] Add more tags
- [LOW] Review competitor listings

### 6. PATTERNS & MEMORY
- Traffic trending upward for 2 weeks`,
  dataSources: { etsyApi: true, screenshot: true },
  stage: 'pre-first-sale',
};

describe('BriefCard', () => {
  it('renders the date', () => {
    render(<BriefCard brief={mockBrief} />);
    expect(screen.getByText(/May 13, 2026/)).toBeInTheDocument();
  });

  it('renders data source badges', () => {
    render(<BriefCard brief={mockBrief} />);
    expect(screen.getByText('Screenshot')).toBeInTheDocument();
    expect(screen.getByText('API')).toBeInTheDocument();
  });

  it('renders stage badge', () => {
    render(<BriefCard brief={mockBrief} />);
    expect(screen.getByText('pre first sale')).toBeInTheDocument();
  });

  it('renders key numbers', () => {
    render(<BriefCard brief={mockBrief} />);
    // parseKeyNumbers uses separator match which keeps the bold markers
    expect(screen.getByText(/Visits/)).toBeInTheDocument();
    expect(screen.getByText(/Favorites/)).toBeInTheDocument();
    expect(screen.getByText('150 (up 20%)')).toBeInTheDocument();
  });

  it('renders action items with priority badges', () => {
    render(<BriefCard brief={mockBrief} />);
    expect(screen.getByText('HIGH')).toBeInTheDocument();
    expect(screen.getByText('MEDIUM')).toBeInTheDocument();
    expect(screen.getByText('LOW')).toBeInTheDocument();
  });

  it('renders section headers', () => {
    render(<BriefCard brief={mockBrief} />);
    expect(screen.getByText("What's Working")).toBeInTheDocument();
    expect(screen.getByText('What Needs Attention')).toBeInTheDocument();
    expect(screen.getByText("Today's Actions")).toBeInTheDocument();
  });

  it('renders dismiss button when onDismiss provided', async () => {
    const onDismiss = vi.fn();
    const user = userEvent.setup();
    render(<BriefCard brief={mockBrief} onDismiss={onDismiss} />);
    const btn = screen.getByRole('button', { name: 'Dismiss brief' });
    expect(btn).toBeInTheDocument();
    await user.click(btn);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('does not render dismiss button without onDismiss', () => {
    render(<BriefCard brief={mockBrief} />);
    expect(screen.queryByRole('button', { name: 'Dismiss brief' })).not.toBeInTheDocument();
  });

  it('handles brief with no markdown gracefully', () => {
    const emptyBrief = { date: '2026-05-13T12:00:00Z', markdown: '', dataSources: {} };
    render(<BriefCard brief={emptyBrief} />);
    expect(screen.getByText(/May 13, 2026/)).toBeInTheDocument();
  });
});
