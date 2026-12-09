import React, { useEffect, useMemo, useState } from 'react';
import { runReadOnlySuiteQl } from '../../core/page-bridge/page-bridge';
import { Activity, Download, RefreshCw, CircleAlert, CheckCircle2 } from '../../ui/icons';

export interface HeatmapCellData {
  day: number; // 0 = Sun, 1 = Mon, ..., 6 = Sat
  hour: number; // 0 to 23
  durationSeconds: number;
}

export interface HeatmapPanelProps {
  initialData?: HeatmapCellData[];
  fetcher?: () => Promise<HeatmapCellData[]>;
  onStatus?: (status: { text: string; tone: 'neutral' | 'success' | 'warning' | 'error' }) => void;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FULL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0s';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts: string[] = [];
  if (h > 0) parts.push(`${h}h`);
  if (m > 0 || h > 0) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(' ');
}

export function formatHour(hour: number): string {
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}:00 ${ampm}`;
}

export async function fetchDefaultHeatmapData(): Promise<HeatmapCellData[]> {
  const sql = `
    select x, y, sum(v) as v from (
      select to_number(to_char(startdate, 'D')) - 1 as x,
             to_number(to_char(startdate, 'HH24')) as y,
             (enddate - startdate) * 86400 as v
      from scheduledscriptinstance
      where enddate is not null and startdate is not null
        and startdate > sysdate - 28
    )
    group by x, y
    order by x, y
  `.trim();

  const res = await runReadOnlySuiteQl(sql);
  if (!res.ok) {
    throw new Error(res.error || 'Failed to fetch script concurrency data via SuiteQL.');
  }

  const rows = res.data.rows || [];
  return rows.map((row: any) => ({
    day: Number(row.x ?? row.X ?? 0),
    hour: Number(row.y ?? row.Y ?? 0),
    durationSeconds: Number(row.v ?? row.V ?? 0),
  }));
}

export const HeatmapPanel: React.FC<HeatmapPanelProps> = ({
  initialData,
  fetcher = fetchDefaultHeatmapData,
  onStatus,
}) => {
  const [data, setData] = useState<HeatmapCellData[]>(initialData || []);
  const [loading, setLoading] = useState<boolean>(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [selectedCell, setSelectedCell] = useState<{ day: number; hour: number } | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetcher();
      setData(result);
      onStatus?.({ text: 'Heatmap data updated.', tone: 'success' });
    } catch (err: any) {
      const message = err?.message || 'Error loading concurrency data.';
      setError(message);
      onStatus?.({ text: message, tone: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!initialData) {
      void loadData();
    }
  }, []);

  // Map data into a 7x24 lookup table
  const { dataMap, maxDuration, totalDuration, peakSlot, busiestDay } = useMemo(() => {
    const map = new Map<string, number>();
    let max = 0;
    let total = 0;
    let peak: { day: number; hour: number; duration: number } | null = null;
    const dayTotals = new Array(7).fill(0);

    for (const cell of data) {
      const key = `${cell.day}-${cell.hour}`;
      map.set(key, cell.durationSeconds);
      total += cell.durationSeconds;
      dayTotals[cell.day] += cell.durationSeconds;
      if (cell.durationSeconds > max) {
        max = cell.durationSeconds;
        peak = { day: cell.day, hour: cell.hour, duration: cell.durationSeconds };
      }
    }

    let busiestDayIdx = 0;
    let busiestDayVal = 0;
    for (let d = 0; d < 7; d++) {
      if (dayTotals[d] > busiestDayVal) {
        busiestDayVal = dayTotals[d];
        busiestDayIdx = d;
      }
    }

    return {
      dataMap: map,
      maxDuration: max,
      totalDuration: total,
      peakSlot: peak,
      busiestDay: busiestDayVal > 0 ? FULL_DAYS[busiestDayIdx] : 'None',
    };
  }, [data]);

  const exportCsv = () => {
    const headers = ['DayOfWeek', 'DayName', 'Hour', 'HourLabel', 'DurationSeconds', 'FormattedDuration'];
    const rows: string[] = [headers.join(',')];

    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        const dur = dataMap.get(`${d}-${h}`) || 0;
        rows.push([
          d,
          FULL_DAYS[d],
          h,
          `"${formatHour(h)}"`,
          dur,
          `"${formatDuration(dur)}"`,
        ].join(','));
      }
    }

    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `script-concurrency-heatmap-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const getCellColor = (duration: number) => {
    if (!duration || duration <= 0) return '#f8fafc';
    if (!maxDuration || maxDuration <= 0) return '#fef3c7';
    const ratio = Math.min(1, Math.max(0.1, duration / maxDuration));
    // Warm Redwood Amber / Burnt Orange gradient:
    // Lightest active: rgba(217, 119, 6, 0.2)
    // Darkest active: rgba(180, 83, 9, 0.95)
    return `rgba(217, 119, 6, ${0.2 + 0.75 * ratio})`;
  };

  const selectedDuration = selectedCell
    ? (dataMap.get(`${selectedCell.day}-${selectedCell.hour}`) || 0)
    : 0;

  return (
    <div style={{
      fontFamily: '"Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      color: '#1e293b',
      padding: '16px',
      display: 'flex',
      flexDirection: 'column',
      gap: '16px',
    }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Activity size={20} />
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#0f172a' }}>
              Script Concurrency Heatmap
            </h2>
          </div>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#64748b' }}>
            Map/Reduce &amp; Scheduled Script Executions across all deployments from last 4 weeks.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: '4px',
              cursor: loading ? 'wait' : 'pointer',
              color: '#334155',
            }}
          >
            <RefreshCw size={14} />
            Refresh
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={data.length === 0}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              background: '#0284c7',
              border: '1px solid #0284c7',
              borderRadius: '4px',
              cursor: data.length === 0 ? 'not-allowed' : 'pointer',
              color: '#ffffff',
            }}
          >
            <Download size={14} />
            Export CSV
          </button>
        </div>
      </div>

      {/* Metrics Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: '12px',
      }}>
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px 14px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', color: '#64748b' }}>
            Total Script Time (4w)
          </div>
          <div style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
            {formatDuration(totalDuration)}
          </div>
        </div>

        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px 14px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', color: '#64748b' }}>
            Peak Concurrency Slot
          </div>
          <div style={{ fontSize: '18px', fontWeight: 700, color: '#d97706', marginTop: '2px' }}>
            {peakSlot ? `${DAYS[peakSlot.day]} ${formatHour(peakSlot.hour)}` : 'None'}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
            {peakSlot ? formatDuration(peakSlot.duration) : '0s'}
          </div>
        </div>

        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '10px 14px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', color: '#64748b' }}>
            Busiest Day
          </div>
          <div style={{ fontSize: '18px', fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
            {busiestDay}
          </div>
        </div>
      </div>

      {/* Error Notice */}
      {error && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '10px 14px',
          background: '#fef2f2',
          border: '1px solid #fecaca',
          borderRadius: '6px',
          color: '#991b1b',
          fontSize: '12px',
        }}>
          <CircleAlert size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Heatmap Grid Container */}
      <div style={{
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '6px',
        padding: '16px',
        overflowX: 'auto',
      }}>
        <div style={{ minWidth: '600px' }}>
          {/* Day Headers (Sun to Sat) */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: '70px repeat(7, 1fr)',
            gap: '4px',
            marginBottom: '6px',
            textAlign: 'center',
            fontSize: '12px',
            fontWeight: 600,
            color: '#475569',
          }}>
            <div style={{ textAlign: 'left', paddingLeft: '4px' }}>Hour</div>
            {DAYS.map((d, i) => (
              <div key={d} style={{ padding: '4px 0' }}>
                {d}
              </div>
            ))}
          </div>

          {/* Hours Rows (0 to 23) */}
          {Array.from({ length: 24 }).map((_, h) => (
            <div
              key={h}
              style={{
                display: 'grid',
                gridTemplateColumns: '70px repeat(7, 1fr)',
                gap: '4px',
                marginBottom: '4px',
                alignItems: 'center',
              }}
            >
              <div style={{
                fontSize: '11px',
                color: '#64748b',
                paddingLeft: '4px',
                fontVariantNumeric: 'tabular-nums',
              }}>
                {formatHour(h)}
              </div>
              {Array.from({ length: 7 }).map((_, d) => {
                const dur = dataMap.get(`${d}-${h}`) || 0;
                const isSelected = selectedCell?.day === d && selectedCell?.hour === h;
                const pct = maxDuration > 0 ? Math.round((dur / maxDuration) * 100) : 0;

                return (
                  <button
                    key={`${d}-${h}`}
                    type="button"
                    onClick={() => setSelectedCell({ day: d, hour: h })}
                    title={`${FULL_DAYS[d]} at ${formatHour(h)}: ${formatDuration(dur)} (${pct}% load)`}
                    style={{
                      height: '24px',
                      background: getCellColor(dur),
                      border: isSelected ? '2px solid #0f172a' : '1px solid #e2e8f0',
                      borderRadius: '3px',
                      cursor: 'pointer',
                      padding: 0,
                      outline: 'none',
                      transition: 'transform 0.1s ease, border-color 0.1s ease',
                      position: 'relative',
                    }}
                  />
                );
              })}
            </div>
          ))}

          {/* Legend */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '8px',
            marginTop: '12px',
            fontSize: '11px',
            color: '#64748b',
          }}>
            <span>Less load</span>
            <div style={{ display: 'flex', gap: '3px' }}>
              <div style={{ width: '14px', height: '14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '2px' }} />
              <div style={{ width: '14px', height: '14px', background: 'rgba(217, 119, 6, 0.25)', borderRadius: '2px' }} />
              <div style={{ width: '14px', height: '14px', background: 'rgba(217, 119, 6, 0.50)', borderRadius: '2px' }} />
              <div style={{ width: '14px', height: '14px', background: 'rgba(217, 119, 6, 0.75)', borderRadius: '2px' }} />
              <div style={{ width: '14px', height: '14px', background: 'rgba(217, 119, 6, 0.95)', borderRadius: '2px' }} />
            </div>
            <span>High load</span>
          </div>
        </div>
      </div>

      {/* Selected Slot Inspector */}
      {selectedCell && (
        <div style={{
          background: '#f8fafc',
          border: '1px solid #cbd5e1',
          borderRadius: '6px',
          padding: '12px 16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
        }}>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
              {FULL_DAYS[selectedCell.day]} at {formatHour(selectedCell.hour)}
            </div>
            <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>
              Cumulative Execution Time: <strong>{formatDuration(selectedDuration)}</strong>
              {maxDuration > 0 && ` (${Math.round((selectedDuration / maxDuration) * 100)}% of peak)`}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelectedCell(null)}
            style={{
              padding: '4px 8px',
              fontSize: '11px',
              background: 'transparent',
              border: '1px solid #cbd5e1',
              borderRadius: '4px',
              cursor: 'pointer',
              color: '#64748b',
            }}
          >
            Clear Selection
          </button>
        </div>
      )}
    </div>
  );
};
