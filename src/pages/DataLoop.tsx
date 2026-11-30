import React, { useState } from 'react';
import { GitCompareArrows, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Banner, EmptyState, EngineResultPanel, type BannerMessage } from '@/components/ui/feedback';
import { Select } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { findHabitat } from '@/config/habitatLookup';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { DATALOOP_ENGINE_VERSION, MAX_STEP, MIN_OBSERVATIONS } from '@/engines/dataloop/dataLoopEngine';
import { can } from '@/services/accessControl';
import type { FeedbackReviewStatus } from '@/types/ecological';
import { formatDateTimeUK } from '@/utils/dateUtils';

const REVIEW: FeedbackReviewStatus[] = ['Pending Review', 'Reviewed', 'Applied to Future Assumptions', 'Rejected'];

export const DataLoop: React.FC = () => {
  const { user } = useAuth();
  const { selectedSite, feedbackRecords, loopAdjustments, loopConfig, loopLastRun, runLoopAnalysis, decideAdjustment, reviewFeedback } = useSiteContext();
  const [message, setMessage] = useState<BannerMessage | null>(null);
  const [scope, setScope] = useState<'site' | 'all'>('site');
  const canReview = can(user, 'dataLoop.review');
  const report = (res: { success: boolean; message: string }) => setMessage({ kind: res.success ? 'success' : 'error', text: res.message });

  const records = scope === 'site' && selectedSite ? feedbackRecords.filter((f) => f.siteId === selectedSite.siteId) : feedbackRecords;
  const proposed = loopAdjustments.filter((a) => a.status === 'Proposed');
  const decided = loopAdjustments.filter((a) => a.status !== 'Proposed');
  const name = (code?: string) => (code ? findHabitat(code)?.name ?? code : '—');

  return (
    <div className="space-y-6">
      <Banner message={message} onDismiss={() => setMessage(null)} />

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Core Innovation C – Bidirectional Data Loop</CardTitle>
            <CardDescription>
              Each monitoring survey is compared with what the models predicted. When a habitat type is consistently slower or faster
              than expected across the portfolio (at least {MIN_OBSERVATIONS} observations), the engine proposes a change of up to ±
              {MAX_STEP * 100}% to its establishment-time assumption. Nothing changes until an ecologist approves it.
            </CardDescription>
          </div>
          {canReview && (
            <Button onClick={async () => report(await runLoopAnalysis())}>
              <Play className="h-4 w-4" /> Analyse portfolio
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {loopLastRun && (
            <EngineResultPanel
              result={{
                engineName: 'Data Loop',
                engineVersion: DATALOOP_ENGINE_VERSION,
                band: `Model config v${loopConfig.version}`,
                confidence: loopLastRun.confidence,
                reasons: [`Last analysed ${formatDateTimeUK(loopLastRun.at)}.`, ...loopLastRun.reasons],
              }}
            />
          )}

          {canReview && proposed.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-[#173C2B]">Proposed adjustments</h4>
              {proposed.map((a) => (
                <div key={a.adjustmentId} className="flex flex-col gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-sm">
                    <strong>{name(a.habitatCode)}</strong>: establishment-time multiplier {a.currentValue} → <strong>{a.proposedValue}</strong>
                    <ul className="mt-1 list-disc pl-5 text-xs">{a.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={async () => report(await decideAdjustment(a.adjustmentId, true))}>Approve</Button>
                    <Button size="sm" variant="outline" onClick={async () => report(await decideAdjustment(a.adjustmentId, false))}>Reject</Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-md border border-[#E2E8E3] p-3 text-xs">
              <div className="font-semibold uppercase text-[#64748B]">Active assumptions (config v{loopConfig.version})</div>
              {Object.keys(loopConfig.yearsToTargetMultipliers).length ? (
                <ul className="mt-1 space-y-0.5">
                  {Object.entries(loopConfig.yearsToTargetMultipliers).map(([code, m]) => (
                    <li key={code}>{name(code)}: establishment time ×{m}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[#64748B]">Default assumptions — no adjustments approved yet.</p>
              )}
            </div>
            <div className="rounded-md border border-[#E2E8E3] p-3 text-xs">
              <div className="font-semibold uppercase text-[#64748B]">Decision history</div>
              {decided.length ? (
                <ul className="mt-1 space-y-0.5">
                  {decided.map((a) => (
                    <li key={a.adjustmentId}>
                      <StatusBadge status={a.status === 'Approved' ? 'Completed' : 'Not Applicable'} className="mr-1 py-0 text-[10px]" />
                      {name(a.habitatCode)} {a.currentValue} → {a.proposedValue} by {a.decidedBy} ({formatDateTimeUK(a.decidedAt)})
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[#64748B]">No decisions yet.</p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2"><GitCompareArrows className="h-5 w-5 text-[#245C42]" /> Predicted vs observed</CardTitle>
            <CardDescription>Observations are created automatically when a parcel is ≥ 0.25 condition points off its expected curve.</CardDescription>
          </div>
          <Select aria-label="Scope" value={scope} onChange={(e) => setScope(e.target.value as 'site' | 'all')} className="w-56">
            <option value="site">Selected site only</option>
            <option value="all">All sites I can see</option>
          </Select>
        </CardHeader>
        <CardContent>
          {records.length === 0 ? (
            <EmptyState icon={GitCompareArrows} title="No observations yet" description="They appear after monitoring surveys show a habitat moving faster or slower than predicted." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Site / Year</TableHead>
                  <TableHead>Habitat</TableHead>
                  <TableHead className="text-right">Predicted</TableHead>
                  <TableHead className="text-right">Observed</TableHead>
                  <TableHead>Difference</TableHead>
                  <TableHead>Refinement</TableHead>
                  <TableHead>Review</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {records.map((f) => (
                  <TableRow key={f.feedbackId}>
                    <TableCell className="text-xs">{f.siteId}<div className="text-[#64748B]">Year {f.monitoringYear ?? '—'}</div></TableCell>
                    <TableCell className="text-xs">{name(f.habitatCode)}</TableCell>
                    <TableCell className="text-right text-xs">{f.predictedConditionScore ?? '—'}</TableCell>
                    <TableCell className="text-right text-xs">{f.observedConditionScore ?? '—'}</TableCell>
                    <TableCell className={`text-xs ${(f.deviation ?? 0) > 0 ? 'text-red-800' : 'text-emerald-800'}`}>{f.identifiedDifference}</TableCell>
                    <TableCell className="max-w-xs text-xs">{f.proposedRefinement}</TableCell>
                    <TableCell>
                      {canReview ? (
                        <Select aria-label={`Review ${f.feedbackId}`} className="h-8 w-44 text-xs" value={f.reviewStatus} onChange={async (e) => report(await reviewFeedback(f.feedbackId, e.target.value as FeedbackReviewStatus, f.proposedRefinement))}>
                          {REVIEW.map((r) => <option key={r} value={r}>{r}</option>)}
                        </Select>
                      ) : (
                        <StatusBadge status={f.reviewStatus} />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
