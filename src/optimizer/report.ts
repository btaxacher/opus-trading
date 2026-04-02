/**
 * Advisory-only text report formatting for optimizer results.
 *
 * Pure functions: no side effects, no file I/O.
 * Output goes to stdout via the caller; this module never writes files.
 */

import type { SweepResult } from './types.js';

// ── Format Helpers ───────────────────────────────────────────────────

function fmt(value: number | null, decimals = 2): string {
  if (value === null) return 'N/A';
  return value.toFixed(decimals);
}

function fmtDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSec = seconds % 60;
  return `${minutes}m ${remainingSec}s`;
}

// ── Public API ───────────────────────────────────────────────────────

/**
 * Format a SweepResult into a human-readable advisory report.
 *
 * Produces a multi-section text report intended for stdout display.
 * Never writes files. Never calls any I/O functions.
 *
 * Sections:
 * 1. Header
 * 2. Summary
 * 3. Top 10 candidates table
 * 4. Sensitivity surface
 * 5. Overfit warning (if applicable)
 * 6. Proxy disclosure
 * 7. Advisory footer
 */
export function formatOptimizerReport(result: SweepResult): string {
  const lines: string[] = [];

  // 1. Header
  lines.push('=== SCORING WEIGHT OPTIMIZER REPORT (ADVISORY ONLY) ===');
  lines.push('');

  // 2. Summary
  lines.push('--- Summary ---');
  lines.push(`Total Candidates:  ${result.totalCandidates}`);
  lines.push(`Run Duration:      ${fmtDuration(result.runDurationMs)}`);
  lines.push(`Best OOS Sharpe:   ${fmt(result.bestCandidate.oosSharpe)}`);
  lines.push(`Best IS Sharpe:    ${fmt(result.bestCandidate.isSharpe)}`);
  lines.push(`Best GO-Threshold: ${result.bestCandidate.candidate.goThreshold}`);
  lines.push(
    `Best Weights:      Tech=${fmt(result.bestCandidate.candidate.weights.technical)} ` +
      `Fund=${fmt(result.bestCandidate.candidate.weights.fundamental)} ` +
      `Sent=${fmt(result.bestCandidate.candidate.weights.sentiment)} ` +
      `Regime=${fmt(result.bestCandidate.candidate.weights.regime)}`,
  );
  lines.push('');

  // 3. Top 10 candidates table
  lines.push('--- Top 10 Candidates ---');

  const header = [
    'Rank'.padEnd(5),
    'Tech'.padStart(6),
    'Fund'.padStart(6),
    'Sent'.padStart(6),
    'Regime'.padStart(7),
    'GoThr'.padStart(6),
    'OOS Sharpe'.padStart(11),
    'IS Sharpe'.padStart(10),
    'Trades'.padStart(7),
    'WFE'.padStart(6),
  ].join(' ');

  lines.push(header);
  lines.push('-'.repeat(header.length));

  // Sort by OOS Sharpe descending (nulls last)
  const sorted = [...result.candidates].sort((a, b) => {
    if (a.oosSharpe === null && b.oosSharpe === null) return 0;
    if (a.oosSharpe === null) return 1;
    if (b.oosSharpe === null) return -1;
    return b.oosSharpe - a.oosSharpe;
  });

  const top10 = sorted.slice(0, 10);

  for (let i = 0; i < top10.length; i++) {
    const c = top10[i];
    const w = c.candidate.weights;
    const row = [
      String(i + 1).padEnd(5),
      fmt(w.technical).padStart(6),
      fmt(w.fundamental).padStart(6),
      fmt(w.sentiment).padStart(6),
      fmt(w.regime).padStart(7),
      String(c.candidate.goThreshold).padStart(6),
      fmt(c.oosSharpe).padStart(11),
      fmt(c.isSharpe).padStart(10),
      String(c.totalOOSTrades).padStart(7),
      fmt(c.avgWFE).padStart(6),
    ].join(' ');
    lines.push(row);
  }

  lines.push('');

  // 4. Sensitivity surface
  lines.push('--- Sensitivity Surface (Best Candidate Neighbors) ---');

  if (result.sensitivitySurface.length === 0) {
    lines.push('No sensitivity data available.');
  } else {
    const sensHeader = [
      'Type'.padEnd(10),
      'Tech'.padStart(6),
      'Fund'.padStart(6),
      'Sent'.padStart(6),
      'Regime'.padStart(7),
      'GoThr'.padStart(6),
      'OOS Sharpe'.padStart(11),
      'Delta'.padStart(7),
    ].join(' ');

    lines.push(sensHeader);
    lines.push('-'.repeat(sensHeader.length));

    const bestOOS = result.bestCandidate.oosSharpe;

    for (const p of result.sensitivitySurface) {
      const label = p.isNeighborOfBest ? 'Neighbor' : 'Best';
      const delta =
        bestOOS !== null && p.oosSharpe !== null
          ? p.oosSharpe - bestOOS
          : null;
      const deltaStr =
        delta !== null
          ? `${delta >= 0 ? '+' : ''}${delta.toFixed(2)}`
          : 'N/A';

      const row = [
        label.padEnd(10),
        fmt(p.weights.technical).padStart(6),
        fmt(p.weights.fundamental).padStart(6),
        fmt(p.weights.sentiment).padStart(6),
        fmt(p.weights.regime).padStart(7),
        String(p.goThreshold).padStart(6),
        fmt(p.oosSharpe).padStart(11),
        deltaStr.padStart(7),
      ].join(' ');
      lines.push(row);
    }
  }

  lines.push('');

  // 5. Overfit warning
  if (result.overfitWarning) {
    lines.push('WARNING: IS Sharpe > 2x OOS Sharpe -- possible overfitting');
    lines.push(
      'The in-sample performance significantly exceeds out-of-sample results.',
    );
    lines.push(
      'Consider using more conservative weights or increasing the OOS validation period.',
    );
    lines.push('');
  }

  // 6. Proxy disclosure
  lines.push('--- Methodology Disclosure ---');
  lines.push(result.proxyDisclosure);
  lines.push('');

  // 7. Advisory footer
  lines.push(
    'This report is advisory only. Review results and manually update config.json if desired.',
  );

  return lines.join('\n');
}
