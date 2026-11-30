import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Scale } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Banner, EmptyState, EngineResultPanel, NoSiteSelected, type BannerMessage } from '@/components/ui/feedback';
import { Select } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { useSiteContext } from '@/context/SiteContext';
import { REGULATORY_ENGINE_VERSION } from '@/engines/regulatory/regulatoryPathwayEngine';
import { can } from '@/services/accessControl';
import type { RegulatoryStatus } from '@/types/ecological';
import { formatDateUK } from '@/utils/dateUtils';

const STATUSES: RegulatoryStatus[] = ['Pending', 'Under Review', 'Recorded', 'Completed', 'Not Applicable'];

export const RegulatoryPathway: React.FC = () => {
  const { user } = useAuth();
  const { selectedSite, regulatoryRequirements, regulatoryMeta, updateRegulatoryStatus, markRegulatoryReviewed } = useSiteContext();
  const [message, setMessage] = useState<BannerMessage | null>(null);

  if (!selectedSite) return <NoSiteSelected canCreate={can(user, 'site.create')} />;
  const items = regulatoryRequirements.filter((r) => r.siteId === selectedSite.siteId);
  const meta = regulatoryMeta[selectedSite.siteId];
  const canReview = can(user, 'regulatory.review', selectedSite);
  const report = (res: { success: boolean; message: string }) => setMessage({ kind: res.success ? 'success' : 'error', text: res.message });

  return (
    <div className="space-y-6">
      <Banner message={message} onDismiss={() => setMessage(null)} />
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Regulatory Pathway &amp; Compliance Roadmap</CardTitle>
            <CardDescription>
              Worked out by the rule-based regulatory engine from the site&apos;s scoping facts, habitats and recorded instruments. It
              updates automatically whenever those change; your status decisions are kept.
            </CardDescription>
          </div>
          {canReview && !selectedSite.regulatoryPathwayReviewed && items.length > 0 && (
            <Button onClick={async () => report(await markRegulatoryReviewed(selectedSite.siteId))}>
              <CheckCircle2 className="h-4 w-4" /> Mark pathway reviewed
            </Button>
          )}
          {selectedSite.regulatoryPathwayReviewed && <StatusBadge status="Reviewed" />}
        </CardHeader>
        <CardContent className="space-y-4">
          {meta && (
            <EngineResultPanel
              result={{
                engineName: 'Regulatory Pathway',
                engineVersion: REGULATORY_ENGINE_VERSION,
                band: `Metric: ${meta.metricApplied}`,
                confidence: meta.confidence,
                reasons: [`${items.length} step(s) identified for this site.`],
                warnings: meta.missing.map((m) => `Missing fact: ${m}`),
              }}
            />
          )}
          {meta && meta.missing.length > 0 && can(user, 'site.edit', selectedSite) && (
            <p className="text-xs text-[#64748B]">
              Add the missing facts in{' '}
              <Link to="/sites" className="font-semibold text-[#245C42] underline">
                Site Records → Edit Site Details
              </Link>{' '}
              to firm up the pathway.
            </p>
          )}

          {items.length === 0 ? (
            <EmptyState
              icon={Scale}
              title="No statutory BNG steps identified"
              description="From the recorded facts this is a voluntary nature-recovery project. If the site is a development or supplies off-site units, record that on the site."
            />
          ) : (
            <ol className="space-y-3">
              {items.map((r) => (
                <li key={r.id} className="rounded-md border border-[#E2E8E3] p-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#245C42] text-xs font-bold text-white">{r.roadmapOrder}</span>
                        <span className="text-sm font-semibold text-[#173C2B]">{r.framework}</span>
                        <span className="text-xs text-[#64748B]">{r.instrumentReference}</span>
                      </div>
                      <p className="text-sm">{r.requirementDescription}</p>
                      <div className="grid gap-x-6 gap-y-0.5 text-xs text-[#64748B] sm:grid-cols-2">
                        <span>Authority: {r.applicableAuthority}</span>
                        <span>Submission: {r.submissionRequirement}</span>
                        <span>Frequency: {r.monitoringFrequency}</span>
                        <span>Indicative deadline: {formatDateUK(r.relevantDeadline)}</span>
                      </div>
                      <details className="text-xs">
                        <summary className="cursor-pointer text-[#245C42]">Why this step</summary>
                        <ul className="mt-1 list-disc pl-5">{r.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul>
                      </details>
                    </div>
                    <div className="w-full shrink-0 sm:w-44">
                      {canReview ? (
                        <Select aria-label={`Status of ${r.framework}`} value={r.status} onChange={async (e) => report(await updateRegulatoryStatus(r.id, e.target.value as RegulatoryStatus))}>
                          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                        </Select>
                      ) : (
                        <StatusBadge status={r.status} />
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
