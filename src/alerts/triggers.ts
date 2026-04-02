/**
 * Alert trigger functions -- convert risk check results and regime changes
 * into AlertEvents for dispatch through the alerting module.
 */

import type { AlertEvent, AlertSeverity } from './types.js';
import type { RiskCheckResult, RiskSeverity } from '../portfolio/risk.js';
import type { RegimeState, RegimeName } from '../analysis/regime.js';

/**
 * Detect if a risk rule relates to stop-loss proximity.
 * Checks rule name and description for trailing/stop-loss keywords.
 */
function isStopLossProximity(result: RiskCheckResult): boolean {
  const lowerRule = result.rule.toLowerCase();
  const lowerDesc = result.description.toLowerCase();
  return (
    lowerRule.includes('trailing') ||
    lowerDesc.includes('stop-loss') ||
    lowerDesc.includes('trailing stop')
  );
}

/**
 * Map RiskSeverity to AlertSeverity.
 */
function mapRiskSeverity(severity: RiskSeverity): AlertSeverity {
  switch (severity) {
    case 'circuit-breaker':
      return 'critical';
    case 'critical':
      return 'critical';
    case 'warning':
      return 'warning';
  }
}

/**
 * Convert failed risk check results to alert events.
 * Only failed results (passed === false) generate alerts.
 */
export function riskResultsToAlerts(
  results: readonly RiskCheckResult[],
): readonly AlertEvent[] {
  const failed = results.filter((r) => !r.passed);

  return failed.map((r): AlertEvent => {
    const isCircuitBreaker = r.severity === 'circuit-breaker';
    const isStopLoss = isStopLossProximity(r);

    const type = isCircuitBreaker
      ? 'circuit-breaker' as const
      : isStopLoss
        ? 'stop-loss-proximity' as const
        : 'risk-violation' as const;

    return {
      type,
      severity: mapRiskSeverity(r.severity),
      title: `${r.rule}: ${r.description}`,
      description: `Risk rule ${r.rule} violated: current ${r.currentValue.toFixed(2)} vs limit ${r.limit.toFixed(2)}`,
      fields: [
        { name: 'Rule', value: r.rule },
        { name: 'Current Value', value: r.currentValue.toFixed(2) },
        { name: 'Limit', value: r.limit.toFixed(2) },
        { name: 'Description', value: r.description },
      ],
      timestamp: new Date().toISOString(),
    };
  });
}

/**
 * Determine alert severity for a regime change based on the new regime.
 */
function regimeSeverity(regime: RegimeName): AlertSeverity {
  switch (regime) {
    case 'RISK_OFF':
      return 'critical';
    case 'VOLATILE':
    case 'TRANSITION_DOWN':
      return 'warning';
    case 'RISK_ON':
    case 'TRANSITION_UP':
      return 'info';
  }
}

/**
 * Convert a regime change to an alert event.
 * Returns null if previous is null or regime hasn't changed.
 */
export function regimeChangeToAlert(
  current: RegimeState,
  previous: RegimeState | null,
): AlertEvent | null {
  if (previous === null) {
    return null;
  }

  if (current.currentRegime === previous.currentRegime) {
    return null;
  }

  return {
    type: 'regime-change',
    severity: regimeSeverity(current.currentRegime),
    title: `Regime Change: ${previous.currentRegime} -> ${current.currentRegime}`,
    description: `Market regime changed from ${previous.currentRegime} to ${current.currentRegime}`,
    fields: [
      { name: 'Previous Regime', value: previous.currentRegime },
      { name: 'New Regime', value: current.currentRegime },
      { name: 'Exposure Cap', value: `${previous.exposureCap}% -> ${current.exposureCap}%` },
      { name: 'Confirmed At', value: current.confirmedAt },
    ],
    timestamp: new Date().toISOString(),
  };
}
