import { describe, expect, it } from 'vitest';
import {
  formatIstDateTime,
  formatPaise,
  formatPaiseDelta,
  formatQuantityWithApprox,
} from '@/lib/i18n/formatters';

describe('Locale-aware integer paise and unit formatters', () => {
  it('formats integer paise without floating-point drift', () => {
    expect(formatPaise(270000, 'en-IN')).toBe('₹2,700');
    expect(formatPaise(270050, 'en-IN')).toBe('₹2,700.50');
    expect(formatPaise(494000, 'en-IN')).toBe('₹4,940');
    expect(formatPaise(-30000, 'en-IN')).toBe('-₹300');
  });

  it('formats positive and negative deltas', () => {
    expect(formatPaiseDelta(30000, 'en-IN')).toBe('+₹300');
    expect(formatPaiseDelta(-5000, 'en-IN')).toBe('-₹50');
  });

  it('formats timestamps in Asia/Kolkata IST', () => {
    const out = formatIstDateTime('2026-12-31T13:00:00Z', 'en-IN');
    expect(out).toContain('IST');
    expect(out).toContain('2026');
  });

  it('preserves original unit alongside approximate metric conversion', () => {
    expect(formatQuantityWithApprox('2', 'acre', '0.81 ha')).toBe('2 acre (~0.81 ha)');
    expect(formatQuantityWithApprox('2', 'hour')).toBe('2 hour');
  });
});
