import { describe, it, expect, vi, afterEach } from 'vitest';
import { checkStaleness } from '../../src/universe/refresh.js';

describe('staleness', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('checkStaleness', () => {
    it('should return warning when lastUpdated is >30 days ago', () => {
      // Fix "now" to 2026-03-16
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-03-16'));

      const result = checkStaleness('2026-02-01');

      expect(result).not.toBeNull();
      expect(result).toContain('universe');
    });

    it('should return null when lastUpdated is within 30 days', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-03-16'));

      const result = checkStaleness('2026-03-10');

      expect(result).toBeNull();
    });

    it('should return null when lastUpdated is exactly 30 days ago', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-03-16'));

      const result = checkStaleness('2026-02-14');

      expect(result).toBeNull();
    });

    it('should return warning when lastUpdated is 31 days ago', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-03-16'));

      const result = checkStaleness('2026-02-13');

      expect(result).not.toBeNull();
    });

    it('should respect custom threshold', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-03-16'));

      // 10 days ago should be stale with 7-day threshold
      const result = checkStaleness('2026-03-06', 7);
      expect(result).not.toBeNull();

      // But fine with default 30-day threshold
      const result2 = checkStaleness('2026-03-06');
      expect(result2).toBeNull();
    });
  });
});
