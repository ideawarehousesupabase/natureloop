import React from 'react';
import { cn } from '@/lib/utils';

const STATUS_STYLE_MAP: Record<string, string> = {
  // Green: Completed / Active / Good / Suitable
  Completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Good: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Suitable: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Low: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Applied to Future Assumptions': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Phase B – Monitoring and Compliance': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Fairly Good': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'On track': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',

  // Amber: Pending / Upcoming / In Progress / Moderate
  Pending: 'bg-amber-50 text-amber-800 border-amber-200',
  Upcoming: 'bg-amber-50 text-amber-800 border-amber-200',
  'In Progress': 'bg-amber-50 text-amber-800 border-amber-200',
  'Ready for review': 'bg-amber-50 text-amber-800 border-amber-200',
  'Pending Review': 'bg-amber-50 text-amber-800 border-amber-200',
  Moderate: 'bg-amber-50 text-amber-800 border-amber-200',
  Marginal: 'bg-amber-50 text-amber-800 border-amber-200',
  'Pending Setup': 'bg-amber-50 text-amber-800 border-amber-200',
  'Due Soon': 'bg-orange-50 text-orange-800 border-orange-200',
  'At risk': 'bg-amber-50 text-amber-800 border-amber-200',
  Proposed: 'bg-amber-50 text-amber-800 border-amber-200',
  'Fairly Poor': 'bg-orange-50 text-orange-800 border-orange-200',

  // Red: Overdue / High risk / Poor
  Overdue: 'bg-red-50 text-red-800 border-red-200',
  High: 'bg-red-50 text-red-800 border-red-200',
  Poor: 'bg-red-50 text-red-800 border-red-200',
  'Off track': 'bg-red-50 text-red-800 border-red-200',

  // Blue: Informational / Under Review / Recorded / Phase A
  'Under Review': 'bg-sky-50 text-sky-800 border-sky-200',
  Recorded: 'bg-sky-50 text-sky-800 border-sky-200',
  Reviewed: 'bg-sky-50 text-sky-800 border-sky-200',
  'Phase A – Feasibility': 'bg-sky-50 text-sky-800 border-sky-200',

  // Grey: Not Applicable / Not Started
  'Not Applicable': 'bg-slate-100 text-slate-600 border-slate-200',
  'Not Started': 'bg-slate-100 text-slate-600 border-slate-200',
  'N/A': 'bg-slate-100 text-slate-600 border-slate-200',
  Rejected: 'bg-slate-100 text-slate-600 border-slate-200',
};

interface StatusBadgeProps {
  status: string;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className }) => {
  const colourClasses =
    STATUS_STYLE_MAP[status] ?? 'bg-slate-100 text-slate-700 border-slate-200';

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        colourClasses,
        className
      )}
    >
      {status}
    </span>
  );
};
