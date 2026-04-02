import { describe, it, expect } from 'vitest';
import {
  regimeToScore,
  normalizeSentiment,
  computeCompositeScore,
  computePositionSize,
  getGoThreshold,
  getGoThresholdWithHysteresis,
} from '../../src/decision/scoring.js';

describe('regimeToScore', () => {
  it('maps RISK_ON to 90', () => {
    expect(regimeToScore('RISK_ON')).toBe(90);
  });

  it('maps TRANSITION_UP to 70', () => {
    expect(regimeToScore('TRANSITION_UP')).toBe(70);
  });

  it('maps VOLATILE to 50', () => {
    expect(regimeToScore('VOLATILE')).toBe(50);
  });

  it('maps TRANSITION_DOWN to 30', () => {
    expect(regimeToScore('TRANSITION_DOWN')).toBe(30);
  });

  it('maps RISK_OFF to 15', () => {
    expect(regimeToScore('RISK_OFF')).toBe(15);
  });
});

describe('normalizeSentiment', () => {
  it('normalizes -100 to 0', () => {
    expect(normalizeSentiment(-100)).toBe(0);
  });

  it('normalizes 0 to 50', () => {
    expect(normalizeSentiment(0)).toBe(50);
  });

  it('normalizes +100 to 100', () => {
    expect(normalizeSentiment(100)).toBe(100);
  });

  it('clamps values below -100', () => {
    expect(normalizeSentiment(-200)).toBe(0);
  });

  it('clamps values above +100', () => {
    expect(normalizeSentiment(200)).toBe(100);
  });

  it('normalizes intermediate value correctly', () => {
    // raw 50 -> (50 + 100) / 2 = 75
    expect(normalizeSentiment(50)).toBe(75);
  });
});

describe('computeCompositeScore', () => {
  const defaultWeights = {
    fundamental: 0.30,
    technical: 0.35,
    sentiment: 0.10,
    regime: 0.25,
  };

  it('computes weighted composite correctly', () => {
    // f=80, t=70, s=50(normalized), r=90
    // 0.30*80 + 0.35*70 + 0.10*50 + 0.25*90 = 24+24.5+5+22.5 = 76
    const result = computeCompositeScore(70, 80, 50, 90, defaultWeights);
    expect(result.total).toBeCloseTo(76, 5);
    expect(result.components.technical).toBe(70);
    expect(result.components.fundamental).toBe(80);
    expect(result.components.sentiment).toBe(50);
    expect(result.components.regime).toBe(90);
  });

  it('returns "go" decision for score >= 65', () => {
    const result = computeCompositeScore(70, 80, 50, 90, defaultWeights);
    expect(result.decision).toBe('go');
  });

  it('returns "hold" decision for score between 40 and 65', () => {
    // t=50, f=50, s=50, r=50 => 0.35*50+0.30*50+0.10*50+0.25*50 = 50
    const result = computeCompositeScore(50, 50, 50, 50, defaultWeights);
    expect(result.total).toBeCloseTo(50, 5);
    expect(result.decision).toBe('hold');
  });

  it('returns "exit-review" decision for score < 40', () => {
    // t=20, f=20, s=20, r=20 => 20
    const result = computeCompositeScore(20, 20, 20, 20, defaultWeights);
    expect(result.total).toBeCloseTo(20, 5);
    expect(result.decision).toBe('exit-review');
  });

  it('returns "go" at exactly 65', () => {
    // Need total = 65 exactly: all 65 => 65
    const result = computeCompositeScore(65, 65, 65, 65, defaultWeights);
    expect(result.total).toBeCloseTo(65, 5);
    expect(result.decision).toBe('go');
  });

  it('returns "exit-review" at exactly 39.9', () => {
    const result = computeCompositeScore(39.9, 39.9, 39.9, 39.9, defaultWeights);
    expect(result.decision).toBe('exit-review');
  });

  it('includes weights in result', () => {
    const result = computeCompositeScore(50, 50, 50, 50, defaultWeights);
    expect(result.weights).toEqual(defaultWeights);
  });

  it('uses dynamic threshold: RISK_ON regime lowers GO to 60', () => {
    // Score 62 should be "go" in RISK_ON (threshold=60) but "hold" without regime
    const result = computeCompositeScore(62, 62, 62, 62, defaultWeights, 'RISK_ON');
    expect(result.total).toBeCloseTo(62, 5);
    expect(result.decision).toBe('go');
  });

  it('uses dynamic threshold: RISK_OFF regime raises GO to 75', () => {
    // Score 70 should be "hold" in RISK_OFF (threshold=75)
    const result = computeCompositeScore(70, 70, 70, 70, defaultWeights, 'RISK_OFF');
    expect(result.total).toBeCloseTo(70, 5);
    expect(result.decision).toBe('hold');
  });

  it('uses dynamic threshold: TRANSITION_UP regime sets GO to 62', () => {
    // Score 63 should be "go" in TRANSITION_UP (threshold=62)
    const result = computeCompositeScore(63, 63, 63, 63, defaultWeights, 'TRANSITION_UP');
    expect(result.total).toBeCloseTo(63, 5);
    expect(result.decision).toBe('go');
  });

  it('defaults to 65 threshold when no regime provided', () => {
    // Score 64 should be "hold" without regime (default 65)
    const result = computeCompositeScore(64, 64, 64, 64, defaultWeights);
    expect(result.total).toBeCloseTo(64, 5);
    expect(result.decision).toBe('hold');
  });

  it('adds insider bonus of min(score*0.05, 5) for insiderScore=80', () => {
    // Base: 0.35*50+0.30*50+0.10*50+0.25*50 = 50
    // Insider bonus: min(80*0.05, 5) = 4.0
    const result = computeCompositeScore(50, 50, 50, 50, defaultWeights, undefined, 80);
    expect(result.total).toBeCloseTo(54, 5);
    expect(result.insiderBonus).toBeCloseTo(4.0, 5);
  });

  it('caps insider bonus at 5 for insiderScore=100', () => {
    const result = computeCompositeScore(50, 50, 50, 50, defaultWeights, undefined, 100);
    expect(result.insiderBonus).toBe(5);
    expect(result.total).toBeCloseTo(55, 5);
  });

  it('adds 0 insider bonus for null insiderScore', () => {
    const result = computeCompositeScore(50, 50, 50, 50, defaultWeights, undefined, null);
    expect(result.insiderBonus).toBe(0);
    expect(result.total).toBeCloseTo(50, 5);
  });

  it('adds 0 insider bonus for undefined insiderScore', () => {
    const result = computeCompositeScore(50, 50, 50, 50, defaultWeights, undefined, undefined);
    expect(result.insiderBonus).toBe(0);
    expect(result.total).toBeCloseTo(50, 5);
  });

  it('adds 0 insider bonus for insiderScore=0', () => {
    const result = computeCompositeScore(50, 50, 50, 50, defaultWeights, undefined, 0);
    expect(result.insiderBonus).toBe(0);
    expect(result.total).toBeCloseTo(50, 5);
  });

  it('insider bonus can push a borderline stock over GO threshold', () => {
    // RISK_ON threshold=60. Base score ~59.5, insider bonus pushes over
    // t=60, f=60, s=50, r=60 => 0.35*60+0.30*60+0.10*50+0.25*60 = 21+18+5+15 = 59
    const result = computeCompositeScore(60, 60, 50, 60, defaultWeights, 'RISK_ON', 80);
    // 59 + 4.0 = 63 -> go (threshold 60)
    expect(result.total).toBeCloseTo(63, 5);
    expect(result.decision).toBe('go');
  });

  it('backward compatible: no insiderScore param = 0 bonus', () => {
    const result = computeCompositeScore(70, 80, 50, 90, defaultWeights);
    expect(result.insiderBonus).toBe(0);
    expect(result.total).toBeCloseTo(76, 5);
  });
});

describe('getGoThreshold', () => {
  it('returns correct threshold for each regime', () => {
    expect(getGoThreshold('RISK_ON')).toBe(60);
    expect(getGoThreshold('TRANSITION_UP')).toBe(62);
    expect(getGoThreshold('VOLATILE')).toBe(65);
    expect(getGoThreshold('TRANSITION_DOWN')).toBe(70);
    expect(getGoThreshold('RISK_OFF')).toBe(75);
  });
});

describe('computePositionSize', () => {
  it('computes correct integer shares for standard case', () => {
    // NAV=20000, maxRiskPct=2, entry=150, stop=145
    // riskPerShare=5, maxRisk=400, shares=floor(400/5)=80
    const shares = computePositionSize(20000, 2, 150, 145);
    expect(shares).toBe(80);
  });

  it('returns 0 when entry equals stop (zero risk per share)', () => {
    const shares = computePositionSize(20000, 2, 150, 150);
    expect(shares).toBe(0);
  });

  it('floors to integer shares (never fractional)', () => {
    // NAV=20000, maxRiskPct=2, entry=100, stop=97
    // riskPerShare=3, maxRisk=400, shares=floor(400/3)=floor(133.33)=133
    const shares = computePositionSize(20000, 2, 100, 97);
    expect(shares).toBe(133);
  });

  it('handles stop above entry (short scenario)', () => {
    // entry=100, stop=105 -> abs diff=5, maxRisk=400, shares=80
    const shares = computePositionSize(20000, 2, 100, 105);
    expect(shares).toBe(80);
  });

  it('returns 0 for zero NAV', () => {
    const shares = computePositionSize(0, 2, 150, 145);
    expect(shares).toBe(0);
  });

  it('caps shares at maxPositionPct when risk-based size exceeds it', () => {
    // NAV=45000, maxRiskPct=2, entry=68, stop=65 -> riskPerShare=3
    // maxRisk=900, risk-based shares=floor(900/3)=300
    // 300 * 68 = 20400 = 45.3% NAV — way over 15%
    // maxPositionPct=15 -> maxValue=6750 -> maxShares=floor(6750/68)=99
    const shares = computePositionSize(45000, 2, 68, 65, 15);
    expect(shares).toBe(99);
  });

  it('does not cap when risk-based size is under maxPositionPct', () => {
    // NAV=45000, maxRiskPct=2, entry=150, stop=145 -> riskPerShare=5
    // maxRisk=900, risk-based shares=floor(900/5)=180
    // 180 * 150 = 27000 = 60% NAV — over 15%
    // maxPositionPct=15 -> maxValue=6750 -> maxShares=floor(6750/150)=45
    const shares = computePositionSize(45000, 2, 150, 145, 15);
    expect(shares).toBe(45);
  });

  it('ignores maxPositionPct when undefined', () => {
    const shares = computePositionSize(20000, 2, 150, 145);
    expect(shares).toBe(80);
    const sharesWithUndefined = computePositionSize(20000, 2, 150, 145, undefined);
    expect(sharesWithUndefined).toBe(80);
  });

  it('ignores maxPositionPct when zero', () => {
    const shares = computePositionSize(20000, 2, 150, 145, 0);
    expect(shares).toBe(80);
  });

  it('caps shares at maxSpend budget', () => {
    // NAV=45000, entry=68, stop=65 -> risk-based=300, position-cap(15%)=99
    // maxSpend=3000 -> maxSharesByBudget=floor(3000/68)=44
    const shares = computePositionSize(45000, 2, 68, 65, 15, 3000);
    expect(shares).toBe(44);
  });

  it('returns 0 when maxSpend is 0 (no budget)', () => {
    const shares = computePositionSize(20000, 2, 150, 145, undefined, 0);
    expect(shares).toBe(0);
  });

  it('returns 0 when maxSpend is negative', () => {
    const shares = computePositionSize(20000, 2, 150, 145, undefined, -500);
    expect(shares).toBe(0);
  });

  it('returns 0 when maxSpend is less than entry price', () => {
    // entry=150, maxSpend=100 -> floor(100/150)=0
    const shares = computePositionSize(20000, 2, 150, 145, undefined, 100);
    expect(shares).toBe(0);
  });

  it('does not reduce shares when maxSpend is non-binding', () => {
    // NAV=20000, entry=150, stop=145 -> risk-based=80 -> 80*150=12000
    // maxSpend=15000 -> maxSharesByBudget=100 -> 80 wins (tighter)
    const shares = computePositionSize(20000, 2, 150, 145, undefined, 15000);
    expect(shares).toBe(80);
  });

  it('ignores maxSpend when undefined', () => {
    const shares = computePositionSize(20000, 2, 150, 145);
    const sharesWithUndefined = computePositionSize(20000, 2, 150, 145, undefined, undefined);
    expect(shares).toBe(sharesWithUndefined);
  });
});

// ── Task 2 (13-02): GO-threshold hysteresis ──────────────────────────

describe('getGoThresholdWithHysteresis', () => {
  it('returns 58 for RISK_ON with previous go (60 - 2, sticky GO)', () => {
    expect(getGoThresholdWithHysteresis('RISK_ON', 'go')).toBe(58);
  });

  it('returns 62 for RISK_ON with previous hold (60 + 2, harder to enter)', () => {
    expect(getGoThresholdWithHysteresis('RISK_ON', 'hold')).toBe(62);
  });

  it('returns 60 for RISK_ON with null previous (no hysteresis)', () => {
    expect(getGoThresholdWithHysteresis('RISK_ON', null)).toBe(60);
  });

  it('returns 73 for RISK_OFF with previous go (75 - 2)', () => {
    expect(getGoThresholdWithHysteresis('RISK_OFF', 'go')).toBe(73);
  });

  it('returns 65 for VOLATILE with exit-review (base, no hysteresis)', () => {
    expect(getGoThresholdWithHysteresis('VOLATILE', 'exit-review')).toBe(65);
  });

  it('returns 64 for TRANSITION_UP with previous go (62 - 2)', () => {
    expect(getGoThresholdWithHysteresis('TRANSITION_UP', 'go')).toBe(60);
  });

  it('returns 72 for TRANSITION_DOWN with previous hold (70 + 2)', () => {
    expect(getGoThresholdWithHysteresis('TRANSITION_DOWN', 'hold')).toBe(72);
  });
});

describe('computeCompositeScore with previousDecision (hysteresis)', () => {
  const defaultWeights = {
    fundamental: 0.30,
    technical: 0.35,
    sentiment: 0.10,
    regime: 0.25,
  };

  it('uses lower threshold when previousDecision is go', () => {
    // RISK_ON base threshold = 60, with hysteresis go -> 58
    // Score 59 should be "go" with hysteresis but "hold" without
    const result = computeCompositeScore(
      59, 59, 59, 59, defaultWeights, 'RISK_ON', null, 'go',
    );
    expect(result.total).toBeCloseTo(59, 5);
    expect(result.decision).toBe('go'); // 59 >= 58 (hysteresis threshold)
  });

  it('uses higher threshold when previousDecision is hold', () => {
    // RISK_ON base threshold = 60, with hysteresis hold -> 62
    // Score 61 should be "hold" with hysteresis but "go" without
    const result = computeCompositeScore(
      61, 61, 61, 61, defaultWeights, 'RISK_ON', null, 'hold',
    );
    expect(result.total).toBeCloseTo(61, 5);
    expect(result.decision).toBe('hold'); // 61 < 62 (hysteresis threshold)
  });

  it('uses base threshold when previousDecision is null (backward compat)', () => {
    // RISK_ON threshold = 60, score 61 should be "go"
    const result = computeCompositeScore(
      61, 61, 61, 61, defaultWeights, 'RISK_ON', null, null,
    );
    expect(result.total).toBeCloseTo(61, 5);
    expect(result.decision).toBe('go'); // 61 >= 60 (base threshold)
  });

  it('without previousDecision param matches v1 behavior exactly', () => {
    const resultV1 = computeCompositeScore(
      70, 80, 50, 90, defaultWeights, 'RISK_ON',
    );
    const resultV2 = computeCompositeScore(
      70, 80, 50, 90, defaultWeights, 'RISK_ON', null, undefined,
    );
    expect(resultV1.total).toBe(resultV2.total);
    expect(resultV1.decision).toBe(resultV2.decision);
    expect(resultV1.insiderBonus).toBe(resultV2.insiderBonus);
  });
});
