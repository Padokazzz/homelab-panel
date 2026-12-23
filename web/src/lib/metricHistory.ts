export const MAX_METRIC_HISTORY_POINTS = 120;

export interface MetricHistoryPoint {
  timestampUtc: string;
  cpuPercent: number;
  memoryUsedPercent: number;
  networkRxBytesPerSec: number;
  networkTxBytesPerSec: number;
}

export function appendMetricHistory(
  history: MetricHistoryPoint[],
  point: MetricHistoryPoint,
): MetricHistoryPoint[] {
  return [...history, point].slice(-MAX_METRIC_HISTORY_POINTS);
}
