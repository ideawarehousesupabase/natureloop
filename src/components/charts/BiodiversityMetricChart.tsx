import React from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BiodiversityMetricPoint } from '@/types/ecological';

interface BiodiversityMetricChartProps {
  points: BiodiversityMetricPoint[];
}

export const BiodiversityMetricChart: React.FC<BiodiversityMetricChartProps> = ({ points }) => {
  if (points.length === 0) {
    return (
      <div className="flex h-60 items-center justify-center rounded-md border border-dashed border-[#E2E8E3] bg-[#F7F9F6] text-sm text-[#64748B]">
        No biodiversity metric trajectory points recorded for this site yet.
      </div>
    );
  }

  const hasHedgerow = points.some((p) => p.hedgerowUnits !== null && p.hedgerowUnits > 0);
  const hasWatercourse = points.some((p) => p.watercourseUnits !== null && p.watercourseUnits > 0);

  return (
    <div className="space-y-4">
      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 10, right: 24, left: 4, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E3" />
            <XAxis dataKey="yearLabel" tick={{ fontSize: 12, fill: '#24332B' }} />
            <YAxis tick={{ fontSize: 12, fill: '#64748B' }} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#FFFFFF',
                borderColor: '#E2E8E3',
                borderRadius: '6px',
                fontSize: '12px',
              }}
            />
            <Legend wrapperStyle={{ fontSize: '12px' }} />
            <Line
              type="monotone"
              dataKey="areaHabitatUnits"
              name="Area habitat units (observed)"
              stroke="#245C42"
              strokeWidth={2.5}
              dot={{ r: 4, fill: '#245C42' }}
            />
            <Line
              type="monotone"
              dataKey="targetAreaUnits"
              name="Planned target (post-intervention)"
              stroke="#4F8A65"
              strokeWidth={2}
              strokeDasharray="5 5"
              dot={{ r: 3, fill: '#4F8A65' }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {(hasHedgerow || hasWatercourse) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {hasHedgerow && (
            <div className="rounded-md border border-[#E2E8E3] bg-[#F7F9F6] p-3 text-xs">
              <div className="font-semibold text-[#173C2B]">
                Hedgerow Units (Tracked Separately)
              </div>
              <div className="mt-1 space-y-1 text-[#24332B]">
                {points.map((p) =>
                  p.hedgerowUnits !== null ? (
                    <div key={p.id} className="flex justify-between">
                      <span>{p.yearLabel}</span>
                      <span className="font-medium">{p.hedgerowUnits.toFixed(1)} units</span>
                    </div>
                  ) : null
                )}
              </div>
            </div>
          )}
          {hasWatercourse && (
            <div className="rounded-md border border-[#E2E8E3] bg-[#F7F9F6] p-3 text-xs">
              <div className="font-semibold text-[#173C2B]">
                Watercourse Units (Tracked Separately)
              </div>
              <div className="mt-1 space-y-1 text-[#24332B]">
                {points.map((p) =>
                  p.watercourseUnits !== null ? (
                    <div key={p.id} className="flex justify-between">
                      <span>{p.yearLabel}</span>
                      <span className="font-medium">{p.watercourseUnits.toFixed(1)} units</span>
                    </div>
                  ) : null
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
