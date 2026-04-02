/**
 * File fallback transport -- writes alerts to URGENT-ALERTS.md when all
 * webhook transports fail. Guaranteed delivery to disk.
 */

import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import writeFileAtomic from 'write-file-atomic';
import type { AlertEvent, AlertTransport, TransportResult } from '../types.js';

const FILE_HEADER = '# URGENT ALERTS\n\n> Alerts written when webhook delivery failed. Review and clear manually.\n\n';

/**
 * Format a single alert event as a Markdown section.
 */
function formatAlertSection(event: AlertEvent): string {
  const severityTag = event.severity.toUpperCase();
  const fields = event.fields
    .map((f) => `- **${f.name}**: ${f.value}`)
    .join('\n');
  return `## [${severityTag}] ${event.title}\n\n${event.description}\n\n${fields}\n\n_${event.timestamp}_\n\n---\n\n`;
}

/**
 * Create a file fallback transport.
 * Prepends new alerts to the file (most recent first).
 * Always returns success -- disk writes are the last resort.
 */
export function createFileFallbackTransport(filePath: string): AlertTransport {
  return {
    name: 'file-fallback',

    async send(events: readonly AlertEvent[]): Promise<TransportResult> {
      const dir = dirname(filePath);
      if (dir && !existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }

      const newSections = events.map(formatAlertSection).join('');

      let content: string;
      if (existsSync(filePath)) {
        const existing = readFileSync(filePath, 'utf-8');
        // Insert new alerts after the header
        const headerEnd = existing.indexOf('\n\n---\n\n');
        if (headerEnd >= 0) {
          // Prepend new sections after the first separator or header block
          content =
            FILE_HEADER +
            newSections +
            existing.slice(existing.indexOf('\n\n## ') >= 0 ? existing.indexOf('\n\n## ') + 2 : 0);
        } else {
          // File has header but no separator -- prepend before existing sections
          const existingSections = existing.replace(/^# URGENT ALERTS\n+(?:>.*\n+)*/, '');
          content = FILE_HEADER + newSections + existingSections;
        }
      } else {
        content = FILE_HEADER + newSections;
      }

      await writeFileAtomic(filePath, content);
      return { success: true, transport: 'file-fallback' };
    },
  };
}
