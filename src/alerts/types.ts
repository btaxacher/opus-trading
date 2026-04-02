/**
 * Alert system types -- immutable interfaces for the alerting module.
 */

export type AlertSeverity = 'critical' | 'warning' | 'info';

export type AlertType =
  | 'circuit-breaker'
  | 'stop-loss-proximity'
  | 'regime-change'
  | 'risk-violation'
  | 'trade-executed';

export interface AlertEvent {
  readonly type: AlertType;
  readonly severity: AlertSeverity;
  readonly title: string;
  readonly description: string;
  readonly fields: ReadonlyArray<{ readonly name: string; readonly value: string }>;
  readonly timestamp: string;
}

export interface TransportResult {
  readonly success: boolean;
  readonly transport: string;
  readonly error?: string;
}

export interface AlertTransport {
  readonly name: string;
  send(events: readonly AlertEvent[]): Promise<TransportResult>;
}

export interface DiscordEmbed {
  readonly title: string;
  readonly description: string;
  readonly color: number;
  readonly fields: ReadonlyArray<{
    readonly name: string;
    readonly value: string;
    readonly inline?: boolean;
  }>;
  readonly timestamp: string;
  readonly footer?: { readonly text: string };
}

export interface AlertConfig {
  readonly discord: {
    readonly webhookUrl?: string;
    readonly enabled: boolean;
  };
  readonly telegram: {
    readonly botToken?: string;
    readonly chatId?: string;
    readonly enabled: boolean;
  };
  readonly deduplicationWindowMs: number;
  readonly fallbackPath: string;
}
