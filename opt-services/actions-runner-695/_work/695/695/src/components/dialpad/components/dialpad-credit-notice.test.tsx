// The credit notice reads in plain words and offers Add funds only to people who can open billing.
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DialpadCreditNoticeView } from './dialpad-credit-notice';

describe('DialpadCreditNoticeView', () => {
  it('shows the title, the body and an Add funds button for someone who can open billing', () => {
    const onAddFunds = vi.fn();
    render(<DialpadCreditNoticeView canOpenBilling onAddFunds={onAddFunds} />);
    expect(screen.getByRole('alert').textContent).toContain('Not enough credit for international calls');
    expect(screen.getByText('Add funds to your balance to call this number.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add funds' }));
    expect(onAddFunds).toHaveBeenCalledTimes(1);
  });

  it('has no billing button for someone who cannot open billing, and says who can help', () => {
    render(<DialpadCreditNoticeView canOpenBilling={false} onAddFunds={vi.fn()} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Ask an admin on your account to add funds.')).toBeTruthy();
  });
});
