import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Cpu, Info, MapPin, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';

export interface BannerMessage {
  kind: 'success' | 'error' | 'info';
  text: string;
}

export const Banner: React.FC<{ message: BannerMessage | null; onDismiss?: () => void; className?: string }> = ({
  message,
  onDismiss,
  className,
}) => {
  if (!message) return null;
  const styles = {
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    error: 'border-red-200 bg-red-50 text-red-900',
    info: 'border-sky-200 bg-sky-50 text-sky-900',
  }[message.kind];
  const Icon = message.kind === 'success' ? CheckCircle2 : message.kind === 'error' ? XCircle : Info;
  return (
    <div role={message.kind === 'error' ? 'alert' : 'status'} className={cn('flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm', styles, className)}>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{message.text}</span>
      </div>
      {onDismiss && (
        <button type="button" className="text-xs font-semibold underline cursor-pointer" onClick={onDismiss}>
          Dismiss
        </button>
      )}
    </div>
  );
};

export const EmptyState: React.FC<{
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ icon: Icon = Info, title, description, action, className }) => (
  <div className={cn('flex flex-col items-center justify-center rounded-lg border border-dashed border-[#E2E8E3] bg-white px-6 py-12 text-center', className)}>
    <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#E8F3E9] text-[#245C42]">
      <Icon className="h-5 w-5" />
    </div>
    <h3 className="text-sm font-semibold text-[#173C2B]">{title}</h3>
    {description && <p className="mt-1 max-w-md text-sm text-[#64748B]">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

/** Shown by site-scoped pages when the user has no site selected / no sites yet. */
export const NoSiteSelected: React.FC<{ canCreate: boolean }> = ({ canCreate }) => (
  <EmptyState
    icon={MapPin}
    title="No sites yet"
    description={
      canCreate
        ? 'Create a site record (or import sites from CSV) to start the feasibility-to-monitoring workflow.'
        : 'You have not been added to any site yet. Ask a NatureLoop Ecologist to give you access.'
    }
    action={
      canCreate ? (
        <Link to="/sites">
          <Button>Go to Site Records</Button>
        </Link>
      ) : undefined
    }
  />
);

export interface EngineSummary {
  engineName: string;
  engineVersion?: string;
  score?: number;
  band?: string;
  confidence?: 'High' | 'Medium' | 'Low' | string;
  reasons?: string[];
  warnings?: string[];
  computedAt?: string;
}

const CONFIDENCE_STYLE: Record<string, string> = {
  High: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Medium: 'bg-amber-50 text-amber-800 border-amber-200',
  Low: 'bg-red-50 text-red-800 border-red-200',
};

/** "Why this result" panel shown under every rule-based engine output. */
export const EngineResultPanel: React.FC<{ result: EngineSummary; className?: string; compact?: boolean }> = ({
  result,
  className,
  compact,
}) => (
  <div className={cn('rounded-md border border-[#E2E8E3] bg-[#F7F9F6] p-4 space-y-3', className)}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 text-xs font-semibold text-[#173C2B]">
        <Cpu className="h-4 w-4 text-[#245C42]" />
        NatureLoop Assessment Engine — {result.engineName}
        {result.engineVersion && <span className="font-normal text-[#64748B]">v{result.engineVersion} (rule-based)</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {typeof result.score === 'number' && (
          <span className="rounded-full bg-[#245C42] px-2.5 py-0.5 text-xs font-semibold text-white">{result.score}/100</span>
        )}
        {result.band && (
          <span className="rounded-full border border-[#E2E8E3] bg-white px-2.5 py-0.5 text-xs font-medium text-[#173C2B]">{result.band}</span>
        )}
        {result.confidence && (
          <span className={cn('rounded-full border px-2.5 py-0.5 text-xs font-medium', CONFIDENCE_STYLE[result.confidence] ?? '')}>
            {result.confidence} confidence
          </span>
        )}
      </div>
    </div>
    {!!result.reasons?.length && (
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Why this result</div>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-[#24332B]">
          {(compact ? result.reasons.slice(0, 4) : result.reasons).map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      </div>
    )}
    {!!result.warnings?.length && (
      <div className="rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
        <div className="mb-1 flex items-center gap-1.5 font-semibold">
          <AlertTriangle className="h-3.5 w-3.5" /> Things to check
        </div>
        <ul className="list-disc space-y-0.5 pl-5">
          {result.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      </div>
    )}
  </div>
);

export const LoadingButtonText: React.FC<{ busy: boolean; idle: string; working?: string }> = ({ busy, idle, working = 'Saving…' }) => (
  <>{busy ? working : idle}</>
);
