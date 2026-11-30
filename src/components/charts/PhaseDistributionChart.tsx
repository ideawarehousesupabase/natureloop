import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SiteRecord } from '@/types/ecological';

interface PhaseDistributionChartProps {
  sites: SiteRecord[];
}

export const PhaseDistributionChart: React.FC<PhaseDistributionChartProps> = ({ sites }) => {
  const phaseACount = sites.filter((s) => s.currentPhase === 'Phase A – Feasibility').length;
  const phaseBCount = sites.filter(
    (s) => s.currentPhase === 'Phase B – Monitoring and Compliance'
  ).length;

  const data = [
    { name: 'Phase A – Feasibility', count: phaseACount, colour: '#4F8A65' },
    { name: 'Phase B – Monitoring', count: phaseBCount, colour: '#245C42' },
  ];

  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E3" />
          <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#24332B' }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748B' }} />
          <Tooltip
            contentStyle={{
              backgroundColor: '#FFFFFF',
              borderColor: '#E2E8E3',
              borderRadius: '6px',
              fontSize: '12px',
            }}
          />
          <Bar dataKey="count" name="Sites" radius={[4, 4, 0, 0]} barSize={54}>
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.colour} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};
