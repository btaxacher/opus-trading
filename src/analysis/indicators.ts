/**
 * Pure technical indicator functions.
 *
 * Every function is stateless: readonly number[] -> readonly number[].
 * No classes, no side effects, no external dependencies.
 */

/**
 * Simple Moving Average using sliding window (O(n)).
 * Returns array of SMA values starting from index (period - 1).
 */
export function computeSMA(
  closes: readonly number[],
  period: number,
): readonly number[] {
  if (closes.length < period) return [];

  const result: number[] = [];
  let sum = 0;

  // Initial window
  for (let i = 0; i < period; i++) {
    sum += closes[i];
  }
  result.push(sum / period);

  // Slide window
  for (let i = period; i < closes.length; i++) {
    sum += closes[i] - closes[i - period];
    result.push(sum / period);
  }

  return result;
}

/**
 * Exponential Moving Average.
 * Seeds with SMA of first `period` values.
 * Multiplier = 2 / (period + 1).
 */
export function computeEMA(
  values: readonly number[],
  period: number,
): readonly number[] {
  if (values.length < period) return [];

  const multiplier = 2 / (period + 1);
  const result: number[] = [];

  // Seed with SMA of first 'period' values
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i];
  }
  let ema = sum / period;
  result.push(ema);

  for (let i = period; i < values.length; i++) {
    ema = (values[i] - ema) * multiplier + ema;
    result.push(ema);
  }

  return result;
}

/**
 * Relative Strength Index with Wilder smoothing.
 * First period: simple average of gains and losses.
 * Subsequent: (prevAvg * (period - 1) + current) / period.
 */
export function computeRSI(
  closes: readonly number[],
  period: number,
): readonly number[] {
  if (closes.length < period + 1) return [];

  const result: number[] = [];
  let avgGain = 0;
  let avgLoss = 0;

  // First period: simple average
  for (let i = 1; i <= period; i++) {
    const change = closes[i] - closes[i - 1];
    if (change > 0) {
      avgGain += change;
    } else {
      avgLoss += Math.abs(change);
    }
  }
  avgGain /= period;
  avgLoss /= period;

  result.push(computeRSIValue(avgGain, avgLoss));

  // Subsequent: Wilder smoothing
  for (let i = period + 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? Math.abs(change) : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    result.push(computeRSIValue(avgGain, avgLoss));
  }

  return result;
}

function computeRSIValue(avgGain: number, avgLoss: number): number {
  if (avgGain === 0 && avgLoss === 0) return 50;
  if (avgLoss === 0) return 100;
  if (avgGain === 0) return 0;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/**
 * MACD result containing the three computed series.
 */
export interface MACDResult {
  readonly macdLine: readonly number[];
  readonly signalLine: readonly number[];
  readonly histogram: readonly number[];
}

/**
 * Moving Average Convergence Divergence.
 * macdLine = EMA(fast) - EMA(slow), aligned by offset.
 * signalLine = EMA(signalPeriod) of macdLine.
 * histogram = macdLine - signalLine (aligned).
 */
export function computeMACD(
  closes: readonly number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): Readonly<MACDResult> {
  const emaFast = computeEMA(closes, fastPeriod);
  const emaSlow = computeEMA(closes, slowPeriod);

  if (emaSlow.length === 0) {
    return { macdLine: [], signalLine: [], histogram: [] };
  }

  // Align: emaSlow starts later, so trim emaFast
  const offset = slowPeriod - fastPeriod;
  const macdLine: number[] = [];
  for (let i = 0; i < emaSlow.length; i++) {
    macdLine.push(emaFast[i + offset] - emaSlow[i]);
  }

  const signalLine = computeEMA(macdLine, signalPeriod);

  if (signalLine.length === 0) {
    return { macdLine, signalLine: [], histogram: [] };
  }

  const sigOffset = signalPeriod - 1;
  const histogram: number[] = [];
  for (let i = 0; i < signalLine.length; i++) {
    histogram.push(macdLine[i + sigOffset] - signalLine[i]);
  }

  return { macdLine, signalLine, histogram };
}

/**
 * Average True Range with Wilder smoothing.
 * True Range = max(high - low, |high - prevClose|, |low - prevClose|).
 * First ATR: simple average of first `period` true ranges.
 * Subsequent: Wilder smoothing.
 */
export function computeATR(
  highs: readonly number[],
  lows: readonly number[],
  closes: readonly number[],
  period: number,
): readonly number[] {
  if (highs.length < period + 1) return [];

  // Compute true ranges (starting from day 1)
  const trueRanges: number[] = [];
  for (let i = 1; i < highs.length; i++) {
    const tr = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1]),
    );
    trueRanges.push(tr);
  }

  // First ATR: simple average of first 'period' true ranges
  let atr = 0;
  for (let i = 0; i < period; i++) {
    atr += trueRanges[i];
  }
  atr /= period;

  const result: number[] = [atr];

  // Subsequent: Wilder smoothing
  for (let i = period; i < trueRanges.length; i++) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
    result.push(atr);
  }

  return result;
}
