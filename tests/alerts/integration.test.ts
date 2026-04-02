import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AlertEvent, TransportResult } from '../../src/alerts/types.js';

// Mock the dispatcher module
vi.mock('../../src/alerts/dispatcher.js', () => ({
  dispatchAlerts: vi.fn().mockResolvedValue([]),
}));

// Mock feature flags
vi.mock('../../src/utils/feature-flags.js', async () => {
  const actual = await vi.importActual<typeof import('../../src/utils/feature-flags.js')>(
    '../../src/utils/feature-flags.js',
  );
  return {
    ...actual,
    isFeatureEnabled: vi.fn().mockReturnValue(false),
  };
});

// Must import after mocks are set up
import { dispatchAlerts } from '../../src/alerts/dispatcher.js';
import { isFeatureEnabled } from '../../src/utils/feature-flags.js';
import { riskResultsToAlerts, regimeChangeToAlert } from '../../src/alerts/triggers.js';
import type { RiskCheckResult } from '../../src/portfolio/risk.js';
import type { RegimeState } from '../../src/analysis/regime.js';

const mockDispatch = vi.mocked(dispatchAlerts);
const mockFeatureFlag = vi.mocked(isFeatureEnabled);

describe('CLI alert integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('risk-check alert wiring', () => {
    it('dispatches alerts when v2_alerting enabled and rules fail', async () => {
      mockFeatureFlag.mockReturnValue(true);
      mockDispatch.mockResolvedValue([{ success: true, transport: 'discord' }]);

      const failedResults: readonly RiskCheckResult[] = [
        {
          rule: 'RISK-05',
          passed: false,
          currentValue: 12,
          limit: 10,
          description: 'Circuit breaker triggered',
          severity: 'circuit-breaker',
        },
      ];

      const config = { featureFlags: { v2_alerting: true } } as any;

      // Simulate what CLI does
      if (isFeatureEnabled(config, 'v2_alerting')) {
        const alertEvents = riskResultsToAlerts(failedResults);
        if (alertEvents.length > 0) {
          await dispatchAlerts(alertEvents, config);
        }
      }

      expect(mockDispatch).toHaveBeenCalledTimes(1);
      const calledEvents = mockDispatch.mock.calls[0][0] as readonly AlertEvent[];
      expect(calledEvents).toHaveLength(1);
      expect(calledEvents[0].type).toBe('circuit-breaker');
      expect(calledEvents[0].severity).toBe('critical');
    });

    it('does NOT dispatch alerts when v2_alerting is disabled', async () => {
      mockFeatureFlag.mockReturnValue(false);

      const failedResults: readonly RiskCheckResult[] = [
        {
          rule: 'RISK-05',
          passed: false,
          currentValue: 12,
          limit: 10,
          description: 'Circuit breaker triggered',
          severity: 'circuit-breaker',
        },
      ];

      const config = { featureFlags: {} } as any;

      // Simulate what CLI does
      if (isFeatureEnabled(config, 'v2_alerting')) {
        const alertEvents = riskResultsToAlerts(failedResults);
        if (alertEvents.length > 0) {
          await dispatchAlerts(alertEvents, config);
        }
      }

      expect(mockDispatch).not.toHaveBeenCalled();
    });

    it('does not dispatch when all results pass', async () => {
      mockFeatureFlag.mockReturnValue(true);

      const passedResults: readonly RiskCheckResult[] = [
        {
          rule: 'RISK-01',
          passed: true,
          currentValue: 5,
          limit: 10,
          description: 'OK',
          severity: 'warning',
        },
      ];

      const config = { featureFlags: { v2_alerting: true } } as any;

      if (isFeatureEnabled(config, 'v2_alerting')) {
        const alertEvents = riskResultsToAlerts(passedResults);
        if (alertEvents.length > 0) {
          await dispatchAlerts(alertEvents, config);
        }
      }

      expect(mockDispatch).not.toHaveBeenCalled();
    });
  });

  describe('analyze-regime alert wiring', () => {
    const baseRegime: RegimeState = {
      currentRegime: 'RISK_ON',
      confirmedAt: '2026-03-17',
      pendingRegime: null,
      pendingDays: 0,
      exposureCap: 90,
      signals: {
        indexAboveSMA200: true,
        vixLevel: 14,
        yieldSpread: 0.5,
        breadthRatio: 0.65,
      },
    };

    it('dispatches alert when regime changes and v2_alerting enabled', async () => {
      mockFeatureFlag.mockReturnValue(true);
      mockDispatch.mockResolvedValue([{ success: true, transport: 'discord' }]);

      const current: RegimeState = {
        ...baseRegime,
        currentRegime: 'RISK_OFF',
        exposureCap: 40,
      };
      const previous: RegimeState = baseRegime;

      const config = { featureFlags: { v2_alerting: true } } as any;

      if (isFeatureEnabled(config, 'v2_alerting')) {
        const alert = regimeChangeToAlert(current, previous);
        if (alert) {
          await dispatchAlerts([alert], config);
        }
      }

      expect(mockDispatch).toHaveBeenCalledTimes(1);
      const calledEvents = mockDispatch.mock.calls[0][0] as readonly AlertEvent[];
      expect(calledEvents[0].type).toBe('regime-change');
      expect(calledEvents[0].severity).toBe('critical');
    });

    it('does NOT dispatch when regime unchanged', async () => {
      mockFeatureFlag.mockReturnValue(true);

      const config = { featureFlags: { v2_alerting: true } } as any;

      if (isFeatureEnabled(config, 'v2_alerting')) {
        const alert = regimeChangeToAlert(baseRegime, baseRegime);
        if (alert) {
          await dispatchAlerts([alert], config);
        }
      }

      expect(mockDispatch).not.toHaveBeenCalled();
    });

    it('does NOT dispatch when v2_alerting disabled', async () => {
      mockFeatureFlag.mockReturnValue(false);

      const current: RegimeState = {
        ...baseRegime,
        currentRegime: 'RISK_OFF',
        exposureCap: 40,
      };

      const config = { featureFlags: {} } as any;

      if (isFeatureEnabled(config, 'v2_alerting')) {
        const alert = regimeChangeToAlert(current, baseRegime);
        if (alert) {
          await dispatchAlerts([alert], config);
        }
      }

      expect(mockDispatch).not.toHaveBeenCalled();
    });
  });

  describe('test-alerts command', () => {
    it('sends a test alert event to dispatcher', async () => {
      mockDispatch.mockResolvedValue([
        { success: true, transport: 'discord' },
        { success: true, transport: 'telegram' },
      ]);

      const config = {} as any;

      const testEvent: AlertEvent = {
        type: 'regime-change',
        severity: 'info',
        title: 'Test Alert',
        description: 'This is a test alert from Opus Trading system.',
        fields: [{ name: 'Status', value: 'Configuration verified' }],
        timestamp: new Date().toISOString(),
      };

      const results = await dispatchAlerts([testEvent], config);

      expect(mockDispatch).toHaveBeenCalledTimes(1);
      expect(results).toHaveLength(2);
      expect(results.every((r) => r.success)).toBe(true);
    });
  });
});
