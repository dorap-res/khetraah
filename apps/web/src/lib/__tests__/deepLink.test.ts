import { describe, expect, it } from 'vitest';
import { isValidOpaqueToken, stripForbiddenUrlParams } from '@/lib/auth/deepLink';

describe('Telegram deep-link URL hygiene', () => {
  it('strips private user fields from URLs while preserving safe params', () => {
    const url = new URL(
      'https://khetraah.example/quotes/q_machine_2?phone=9876543210&farmer_id=f1&amount=270000&from=dl',
    );
    const { cleanedUrl, removed } = stripForbiddenUrlParams(url);

    expect(removed).toEqual(['phone', 'farmer_id', 'amount']);
    expect(cleanedUrl.searchParams.has('phone')).toBe(false);
    expect(cleanedUrl.searchParams.has('farmer_id')).toBe(false);
    expect(cleanedUrl.searchParams.has('amount')).toBe(false);
    expect(cleanedUrl.searchParams.get('from')).toBe('dl');
  });

  it('validates opaque deep-link tokens strictly', () => {
    expect(isValidOpaqueToken('tg_quote_valid_001')).toBe(true);
    expect(isValidOpaqueToken('short')).toBe(false);
    expect(isValidOpaqueToken('bad/token?phone=1')).toBe(false);
  });
});
