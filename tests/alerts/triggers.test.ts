import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { riskResultsToAlerts, regimeChangeToAlert } from '../../src/alerts/triggers.js';
import type { RiskCheckResult } from '../../src/portfolio/risk.js';
import type { RegimeState } from '../../src/analysis/regime.js';

describe('riskResultsToAlerts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-17T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns empty array when all results passed', () => {
    const results: readonly RiskCheckResult[] = [
      {
        rule: 'RISK-01',
        passed: true,
        currentValue: 5,
        limit: 10,
        description: 'Max position size OK',
        severity: 'warning',
      },
      {
        rule: 'RISK-02',
        passed: true,
        currentValue: 20,
        limit: 30,
        description: 'Sector exposure OK',
        severity: 'warning',
      },
    ];

    const alerts = riskResultsToAlerts(results);
    expect(alerts).toEqual([]);
  });

  it('converts failed circuit-breaker result to critical AlertEvent', () => {
    const results: readonly RiskCheckResult[] = [
      {
        rule: 'RISK-05',
        passed: false,
        currentValue: 12,
        limit: 10,
        description: 'Drawdown circuit breaker triggered: 12% drawdown exceeds 10% limit',
        severity: 'circuit-breaker',
      },
    ];

    const alerts = riskResultsToAlerts(results);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].type).toBe('circuit-breaker');
    expect(alerts[0].severity).toBe('critical');
    expect(alerts[0].title).toContain('RISK-05');
    expect(alerts[0].fields.length).toBeGreaterThanOrEqual(3);
    expect(alerts[0].timestamp).toBe('2026-03-17T12:00:00.000Z');
  });

  it('converts failed critical result to critical AlertEvent', () => {
    const results: readonly RiskCheckResult[] = [
      {
        rule: 'RISK-06',
        passed: false,
        currentValue: 6,
        limit: 5,
        description: 'Monthly loss limit exceeded: 6% > 5%',
        severity: 'critical',
      },
    ];

    const alerts = riskResultsToAlerts(results);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('critical');
    expect(alerts[0].type).toBe('risk-violation');
  });

  it('converts failed warning with stop-loss proximity to stop-loss-proximity type', () => {
    const results: readonly RiskCheckResult[] = [
      {
        rule: 'RISK-TRAILING',
        passed: false,
        currentValue: 1.5,
        limit: 2,
        description: 'Trailing stop proximity warning: AAPL within 1.5% of stop-loss',
        severity: 'warning',
      },
    ];

    const alerts = riskResultsToAlerts(results);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].type).toBe('stop-loss-proximity');
    expect(alerts[0].severity).toBe('warning');
  });

  it('filters to only failed results', () => {
    const results: readonly RiskCheckResult[] = [
      {
        rule: 'RISK-01',
        passed: true,
        currentValue: 5,
        limit: 10,
        description: 'OK',
        severity: 'warning',
      },
      {
        rule: 'RISK-05',
        passed: false,
        currentValue: 12,
        limit: 10,
        description: 'Circuit breaker triggered',
        severity: 'circuit-breaker',
      },
      {
        rule: 'RISK-03',
        passed: true,
        currentValue: 25,
        limit: 20,
        description: 'OK',
        severity: 'warning',
      },
      {
        rule: 'RISK-06',
        passed: false,
        currentValue: 6,
        limit: 5,
        description: 'Monthly loss exceeded',
        severity: 'critical',
      },
    ];

    const alerts = riskResultsToAlerts(results);
    expect(alerts).toHaveLength(2);
    expect(alerts[0].type).toBe('circuit-breaker');
    expect(alerts[1].severity).toBe('critical');
  });
});

describe('regimeChangeToAlert', () => {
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

  it('returns null when previous is null', () => {
    const alert = regimeChangeToAlert(baseRegime, null);
    expect(alert).toBeNull();
  });

  it('returns null when regime has not changed', () => {
    const alert = regimeChangeToAlert(baseRegime, baseRegime);
    expect(alert).toBeNull();
  });

  it('returns warning AlertEvent when regime changes', () => {
    const previous: RegimeState = {
      ...baseRegime,
      currentRegime: 'TRANSITION_UP',
      exposureCap: 70,
    };

    const alert = regimeChangeToAlert(baseRegime, previous);
    expect(alert).not.toBeNull();
    expect(alert!.type).toBe('regime-change');
    expect(alert!.severity).toBe('info');
    expect(alert!.fields.some((f) => f.value.includes('TRANSITION_UP'))).toBe(true);
    expect(alert!.fields.some((f) => f.value.includes('RISK_ON'))).toBe(true);
  });

  it('returns critical severity when regime changes to RISK_OFF', () => {
    const current: RegimeState = {
      ...baseRegime,
      currentRegime: 'RISK_OFF',
      exposureCap: 40,
    };
    const previous: RegimeState = {
      ...baseRegime,
      currentRegime: 'TRANSITION_DOWN',
      exposureCap: 50,
    };

    const alert = regimeChangeToAlert(current, previous);
    expect(alert).not.toBeNull();
    expect(alert!.severity).toBe('critical');
  });

  it('returns warning severity when regime changes to VOLATILE', () => {
    const current: RegimeState = {
      ...baseRegime,
      currentRegime: 'VOLATILE',
      exposureCap: 60,
    };

    const alert = regimeChangeToAlert(current, baseRegime);
    expect(alert).not.toBeNull();
    expect(alert!.severity).toBe('warning');
  });

  it('returns warning severity when regime changes to TRANSITION_DOWN', () => {
    const current: RegimeState = {
      ...baseRegime,
      currentRegime: 'TRANSITION_DOWN',
      exposureCap: 50,
    };

    const alert = regimeChangeToAlert(current, baseRegime);
    expect(alert).not.toBeNull();
    expect(alert!.severity).toBe('warning');
  });

  it('includes exposure cap change in fields', () => {
    const previous: RegimeState = {
      ...baseRegime,
      currentRegime: 'TRANSITION_UP',
      exposureCap: 70,
    };

    const alert = regimeChangeToAlert(baseRegime, previous);
    expect(alert).not.toBeNull();
    const exposureField = alert!.fields.find((f) => f.name.toLowerCase().includes('exposure'));
    expect(exposureField).toBeDefined();
    expect(exposureField!.value).toContain('70');
    expect(exposureField!.value).toContain('90');
  });
});
