import React, { useState } from 'react';
import { ArrowRightCircle, CheckCircle2, Compass, RefreshCw, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Banner, EmptyState, EngineResultPanel, NoSiteSelected, type BannerMessage } from '@/components/ui/feedback';
import { Label, Select, Textarea } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { findSpecies, WEIGHTS } from '@/engines/feasibility/habitatSuitabilityEngine';
import { can } from '@/services/accessControl';
import type { FeasibilityAssessment, SuitabilityBand } from '@/types/ecological';
import { formatDateTimeUK, formatDateUK } from '@/utils/dateUtils';

const ScoreBar: React.FC<{ label: string; score?: number; band: string; weight: number; invert?: boolean }> = ({ label, score, band, weight, invert }) => (
  <div className="rounded-md border border-[#E2E8E3] p-3">
    <div className="flex items-center justify-between text-xs">
      <span className="font-semibold text-[#173C2B]">{label}</span>
      <StatusBadge status={band} />
    </div>
    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E8E3]">
      <div className={`h-full ${invert ? 'bg-red-500' : 'bg-[#245C42]'}`} style={{ width: `${score ?? 0}%` }} />
    </div>
    <div className="mt-1 text-[11px] text-[#64748B]">
      {score ?? '—'}/100 {invert ? 'risk' : ''} · weight {Math.round(weight * 100)}%
    </div>
  </div>
);

export const Feasibility: React.FC = () => {
  const { user } = useAuth();
  const { selectedSite, feasibilityAssessments, habitats, year0Baselines, rerunFeasibility, reviewFeasibility, transitionToPhaseB, phaseBBlockers, auditTrail } = useSiteContext();
  const [message, setMessage] = useState<BannerMessage | null>(null);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [justification, setJustification] = useState('');
  const [override, setOverride] = useState<{ habitatSuitability: SuitabilityBand; recommendation: string }>({ habitatSuitability: 'Moderate', recommendation: '' });
  const [busy, setBusy] = useState(false);

  if (!selectedSite) return <NoSiteSelected canCreate={can(user, 'site.create')} />;
  const fa: FeasibilityAssessment | undefined = feasibilityAssessments.find((f) => f.siteId === selectedSite.siteId);
  const hasParcels = habitats.some((h) => h.siteId === selectedSite.siteId);
  const canRun = can(user, 'feasibility.run', selectedSite);
  const canReview = can(user, 'feasibility.review', selectedSite);
  const canTransition = can(user, 'phase.transition', selectedSite);
  const year0 = year0Baselines[selectedSite.siteId];
  // Recompute blockers whenever anything is audited (every write).
  void auditTrail.length;
  const blockers = phaseBBlockers(selectedSite.siteId);
  const species = findSpecies(selectedSite.targetSpecies);
  const report = (res: { success: boolean; message: string }) => setMessage({ kind: res.success ? 'success' : 'error', text: res.message });

  return (
    <div className="space-y-6">
      <Banner message={message} onDismiss={() => setMessage(null)} />

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Phase A – Feasibility Assessment</CardTitle>
            <CardDescription>
              Habitat suitability, connectivity, climate and conflict risk for{' '}
              {species ? `${species.commonName} (${species.scientificName})` : selectedSite.targetSpecies ? `"${selectedSite.targetSpecies}" (not in species library — assessed as habitat restoration)` : 'habitat restoration'}{' '}
              on {selectedSite.siteName}. Re-runs automatically when the baseline or scoping facts change.
            </CardDescription>
          </div>
          {canRun && hasParcels && (
            <Button
              variant="outline"
              onClick={async () => {
                setBusy(true);
                report(await rerunFeasibility(selectedSite.siteId));
                setBusy(false);
              }}
              disabled={busy}
            >
              <RefreshCw className="h-4 w-4" /> Re-run engine
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-5">
          {!fa || fa.overallScore === undefined ? (
            <EmptyState
              icon={Compass}
              title="Feasibility not assessed yet"
              description={
                hasParcels
                  ? 'Mark the baseline survey as Completed to run the feasibility engine.'
                  : 'Record the baseline survey first — the engine needs the habitat parcels found on site.'
              }
            />
          ) : (
            <>
              <div className="flex flex-col gap-4 rounded-md border border-[#245C42]/30 bg-[#E8F3E9]/50 p-4 md:flex-row md:items-center">
                <div className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-full bg-[#245C42] text-white">
                  <span className="text-2xl font-bold">{fa.overallScore}</span>
                  <span className="text-[10px]">/ 100</span>
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={fa.status} />
                    {fa.reviewDecision && <StatusBadge status={fa.reviewDecision === 'accepted' ? 'Reviewed' : 'Under Review'} />}
                  </div>
                  <p className="text-sm font-semibold text-[#173C2B]">{fa.recommendation}</p>
                  <p className="text-xs text-[#64748B]">
                    Calculated {formatDateTimeUK(fa.computedAt)} · engine v{fa.engineVersion} · {fa.engineConfigVersion}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <ScoreBar label="Habitat suitability" score={fa.componentScores?.suitability} band={fa.habitatSuitability} weight={WEIGHTS.suitability} />
                <ScoreBar label="Connectivity" score={fa.componentScores?.connectivity} band={fa.habitatConnectivity} weight={WEIGHTS.connectivity} />
                <ScoreBar label="Climate" score={fa.componentScores?.climate} band={fa.climateSuitability} weight={WEIGHTS.climate} />
                <ScoreBar label="Conflict risk" score={fa.componentScores?.conflict} band={fa.ecologicalConflictRisk} weight={WEIGHTS.conflict} invert />
              </div>

              <EngineResultPanel
                result={{
                  engineName: 'Habitat Suitability',
                  engineVersion: fa.engineVersion,
                  score: fa.overallScore,
                  band: fa.overallScore >= 70 ? 'Good' : fa.overallScore >= 45 ? 'Moderate' : 'Low',
                  confidence: fa.confidence,
                  reasons: fa.reasons,
                  warnings: fa.warnings,
                }}
              />

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-md border border-[#E2E8E3] p-4 text-sm">
                  <div className="text-xs font-semibold uppercase text-[#64748B]">Risks</div>
                  <p className="mt-1">{fa.speciesReintroductionRisks}</p>
                  {species && (
                    <p className="mt-2 text-xs text-[#64748B]">
                      <ShieldAlert className="mr-1 inline h-3.5 w-3.5" />
                      {species.licenceNote}
                    </p>
                  )}
                </div>
                <div className="rounded-md border border-[#E2E8E3] p-4 text-sm">
                  <div className="text-xs font-semibold uppercase text-[#64748B]">Portfolio learning applied</div>
                  {fa.appliedLoopRefinements.length ? (
                    <ul className="mt-1 list-disc pl-5 text-xs">{fa.appliedLoopRefinements.map((r) => <li key={r}>{r}</li>)}</ul>
                  ) : (
                    <p className="mt-1 text-xs text-[#64748B]">No data-loop adjustments affect this assessment yet.</p>
                  )}
                </div>
              </div>

              <div className="rounded-md border border-[#E2E8E3] p-4 text-xs">
                <div className="font-semibold uppercase text-[#64748B]">Habitats assessed</div>
                <p className="mt-1">{fa.existingHabitatConditions}</p>
              </div>

              {fa.reviewDecision ? (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                  <CheckCircle2 className="mr-1 inline h-4 w-4" />
                  {fa.reviewDecision === 'accepted' ? 'Accepted' : 'Overridden'} by {fa.reviewedBy} on {formatDateUK(fa.reviewedAt)}.
                  {fa.overrideJustification && <> Justification: {fa.overrideJustification}</>}
                </div>
              ) : (
                canReview && (
                  <div className="flex flex-wrap gap-2 border-t border-[#E2E8E3] pt-4">
                    <Button onClick={async () => report(await reviewFeasibility(selectedSite.siteId, 'accepted', ''))}>
                      <CheckCircle2 className="h-4 w-4" /> Accept engine result
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setOverride({ habitatSuitability: fa.habitatSuitability, recommendation: fa.recommendation });
                        setJustification('');
                        setOverrideOpen(true);
                      }}
                    >
                      Override with justification
                    </Button>
                  </div>
                )
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Core Innovation B – Automatic Baseline Carry-Forward</CardTitle>
          <CardDescription>
            When the client proceeds, the Phase A baseline becomes the Year 0 monitoring baseline by reference — nothing is
            re-entered or re-collected.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {year0 ? (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <strong>Year 0 baseline locked</strong> on {formatDateTimeUK(year0.carriedForwardAt)} by {year0.carriedForwardBy}. It references
              survey {year0.originalSurveyId} {year0.originalSurveyVersion} ({formatDateUK(year0.baselineSurveyDate)}): {year0.areaUnits} area,{' '}
              {year0.hedgerowUnits} hedgerow and {year0.watercourseUnits} watercourse units.
            </div>
          ) : (
            <>
              <ul className="space-y-1 text-sm">
                {[
                  ['Baseline survey completed', !blockers.some((b) => /baseline/i.test(b))],
                  ['Feasibility reviewed', !blockers.some((b) => /feasibility/i.test(b))],
                  ['Regulatory pathway reviewed', !blockers.some((b) => /regulatory/i.test(b))],
                ].map(([label, okay]) => (
                  <li key={String(label)} className={`flex items-center gap-2 ${okay ? 'text-emerald-800' : 'text-[#64748B]'}`}>
                    <span className={`inline-block h-2.5 w-2.5 rounded-full ${okay ? 'bg-emerald-600' : 'bg-[#E2E8E3]'}`} /> {label}
                  </li>
                ))}
              </ul>
              {blockers.length > 0 && <p className="text-xs text-[#64748B]">Still needed: {blockers.join(' ')}</p>}
              {canTransition && (
                <Button disabled={blockers.length > 0} onClick={() => setConfirmOpen(true)}>
                  <ArrowRightCircle className="h-4 w-4" /> Proceed to Phase B
                </Button>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={overrideOpen} onClose={() => setOverrideOpen(false)} title="Override the engine result" description="The engine output is kept alongside your decision for the audit record." maxWidthClass="max-w-lg">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await reviewFeasibility(selectedSite.siteId, 'overridden', justification, override);
            report(res);
            if (res.success) setOverrideOpen(false);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="ov-suit">Habitat suitability</Label>
            <Select id="ov-suit" value={override.habitatSuitability} onChange={(e) => setOverride((o) => ({ ...o, habitatSuitability: e.target.value as SuitabilityBand }))}>
              {(['Good', 'Moderate', 'Low'] as const).map((b) => <option key={b} value={b}>{b}</option>)}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ov-rec">Recommendation</Label>
            <Textarea id="ov-rec" value={override.recommendation} onChange={(e) => setOverride((o) => ({ ...o, recommendation: e.target.value }))} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ov-just">Justification *</Label>
            <Textarea id="ov-just" required value={justification} onChange={(e) => setJustification(e.target.value)} placeholder="Why does professional judgement differ from the engine?" />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOverrideOpen(false)}>Cancel</Button>
            <Button type="submit">Save override</Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Move to Phase B – Monitoring and Compliance?" maxWidthClass="max-w-lg">
        <div className="space-y-3 text-sm">
          <p>This will:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>lock the current baseline survey as the Year 0 record (it can no longer be edited);</li>
            <li>generate the 30-year obligation schedule from any confirmed instrument terms;</li>
            <li>create a new major version of the site record.</li>
          </ul>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Baseline</TableHead>
                <TableHead>Feasibility</TableHead>
                <TableHead>Regulatory</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell><StatusBadge status={selectedSite.baselineSurveyStatus} /></TableCell>
                <TableCell><StatusBadge status={selectedSite.feasibilityStatus} /></TableCell>
                <TableCell><StatusBadge status={selectedSite.regulatoryPathwayReviewed ? 'Reviewed' : 'Pending'} /></TableCell>
              </TableRow>
            </TableBody>
          </Table>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const res = await transitionToPhaseB(selectedSite.siteId);
                setBusy(false);
                setConfirmOpen(false);
                report(res);
              }}
            >
              {busy ? 'Moving…' : 'Confirm and move to Phase B'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
};
