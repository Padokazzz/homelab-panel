import { describe, expect, it } from 'vitest';
import { appendMetricHistory, MAX_METRIC_HISTORY_POINTS, type MetricHistoryPoint } from './metricHistory';

function point(index: number): MetricHistoryPoint {
  return {
    timestampUtc: new Date(index * 1000).toISOString(),
    cpuPercent: index,
    memoryUsedPercent: index,
    networkRxBytesPerSec: index,
    networkTxBytesPerSec: index,
  };
}

describe('metric history', () => {
  it('keeps only the latest 120 SSE samples in order', () => {
    const history = Array.from({ length: MAX_METRIC_HISTORY_POINTS }, (_, index) => point(index));

    const next = appendMetricHistory(history, point(MAX_METRIC_HISTORY_POINTS));

    expect(next).toHaveLength(MAX_METRIC_HISTORY_POINTS);
    expect(next[0].cpuPercent).toBe(1);
    expect(next.at(-1)?.cpuPercent).toBe(MAX_METRIC_HISTORY_POINTS);
  });
});
