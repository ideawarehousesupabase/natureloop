import { findHabitat } from '@/config/habitatLookup';
import type { ClientType, InstrumentType, RegulatoryFramework } from '@/types/ecological';
import { findSpecies } from '../feasibility/habitatSuitabilityEngine';
import { makeResult, type EngineResult } from '../engineTypes';

export const REGULATORY_ENGINE_ID = 'regulatory-pathway';
export const REGULATORY_ENGINE_VERSION = '1.0.0';

export interface RegulatoryInput {
  clientType: ClientType;
  projectObjective: string;
  areaHectares: number;
  projectStartDate: string;
  isDevelopment?: boolean;
  deliversOffSiteUnits?: boolean;
  elmParticipant?: boolean;
  targetSpecies?: string;
  lpaName?: string;
  region?: string;
  habitatCodes: string[];
  instrumentTypes: InstrumentType[];
  instrumentReferences: string[];
}

export interface RoadmapItem {
  ruleId: string;
  framework: RegulatoryFramework;
  instrumentReference: string;
  applicableAuthority: string;
  requirementDescription: string;
  submissionRequirement: string;
  monitoringFrequency: string;
  relevantDeadline: string;
  roadmapOrder: number;
  reasons: string[];
}

export interface RegulatoryOutput {
  items: RoadmapItem[];
  missingInformation: string[];
  metricApplied: 'Statutory' | 'Small Sites' | 'Not applicable';
}

function addMonths(iso: string, months: number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** Small Sites Metric: minor development (< 0.5 ha here) with no High / Very High distinctiveness habitat. */
export function isSmallSite(input: Pick<RegulatoryInput, 'isDevelopment' | 'areaHectares' | 'habitatCodes'>): boolean {
  if (!input.isDevelopment) return false;
  if (!(input.areaHectares > 0 && input.areaHectares < 0.5)) return false;
  return !input.habitatCodes.some((c) => {
    const d = findHabitat(c)?.distinctiveness;
    return d === 'High' || d === 'Very High';
  });
}

export function runRegulatoryPathway(input: RegulatoryInput, now = new Date()): EngineResult<RegulatoryOutput> {
  const items: RoadmapItem[] = [];
  const missing: string[] = [];
  const reasons: string[] = [];
  const start = input.projectStartDate || now.toISOString().slice(0, 10);
  const lpa = input.lpaName || 'Local Planning Authority';
  const ref = (types: InstrumentType[], fallback: string) => {
    const idx = input.instrumentTypes.findIndex((t) => types.includes(t));
    return idx >= 0 ? input.instrumentReferences[idx] || fallback : fallback;
  };

  if (input.isDevelopment === undefined) missing.push('Is this site a development that must deliver BNG?');
  if (input.deliversOffSiteUnits === undefined) missing.push('Will the site supply off-site biodiversity units?');
  if (input.elmParticipant === undefined) missing.push('Is the land in an ELM / SFI agreement?');
  if (!input.lpaName) missing.push('Local planning authority name');
  if (!input.region) missing.push('Region');

  const habitatBank = input.clientType === 'Habitat Bank Operator' || input.deliversOffSiteUnits === true;
  const bngApplies = input.isDevelopment === true || habitatBank;
  const small = isSmallSite(input);
  const metricApplied: RegulatoryOutput['metricApplied'] = bngApplies ? (small ? 'Small Sites' : 'Statutory') : 'Not applicable';
  let order = 1;

  if (bngApplies) {
    items.push({
      ruleId: 'R1-metric',
      framework: small ? 'Defra Small Sites Metric' : 'Defra Statutory Biodiversity Metric',
      instrumentReference: 'Baseline metric calculation',
      applicableAuthority: `${lpa} / Natural England`,
      requirementDescription: small
        ? 'Calculate baseline and post-development units with the Small Sites Metric.'
        : 'Calculate baseline and post-intervention units with the Statutory Biodiversity Metric.',
      submissionRequirement: 'Completed metric calculation (exported from NatureLoop)',
      monitoringFrequency: 'At baseline, then at each monitoring survey',
      relevantDeadline: addMonths(start, 2),
      roadmapOrder: order++,
      reasons: [
        input.isDevelopment ? 'Site is a development subject to mandatory 10% BNG.' : 'Site supplies biodiversity units, which must be measured with the metric.',
        small ? `Site is under 0.5 ha with no High/Very High distinctiveness habitat, so the Small Sites Metric can be used.` : 'Statutory metric applies.',
      ],
    });
  }

  if (input.isDevelopment) {
    items.push({
      ruleId: 'R2-gain-plan',
      framework: 'Biodiversity Gain Plan',
      instrumentReference: 'Biodiversity Gain Plan',
      applicableAuthority: lpa,
      requirementDescription: 'Submit a Biodiversity Gain Plan showing at least 10% net gain; it must be approved before development starts.',
      submissionRequirement: 'Biodiversity Gain Plan with metric and habitat plans',
      monitoringFrequency: 'Once, before commencement',
      relevantDeadline: addMonths(start, 4),
      roadmapOrder: order++,
      reasons: ['Developments in England need an approved gain plan (Environment Act 2021).'],
    });
  }

  if (habitatBank || input.isDevelopment) {
    items.push({
      ruleId: 'R3-hmmp',
      framework: 'Habitat Management and Monitoring Plan',
      instrumentReference: ref(['HMMP'], 'HMMP (to be prepared)'),
      applicableAuthority: lpa,
      requirementDescription: 'Prepare a 30-year Habitat Management and Monitoring Plan setting out management, survey years and reporting.',
      submissionRequirement: 'HMMP approved by the LPA / responsible body',
      monitoringFrequency: 'Sets the monitoring schedule for 30 years',
      relevantDeadline: addMonths(start, 4),
      roadmapOrder: order++,
      reasons: ['Significant on-site and all off-site gains must be secured and managed for at least 30 years.'],
    });
  }

  if (habitatBank) {
    const hasCovenant = input.instrumentTypes.includes('ConservationCovenant');
    items.push({
      ruleId: 'R4-legal-agreement',
      framework: hasCovenant ? 'Conservation Covenants' : 'Section 106 Agreements',
      instrumentReference: ref(['S106', 'ConservationCovenant'], 'Legal agreement (to be completed)'),
      applicableAuthority: hasCovenant ? 'Responsible body' : lpa,
      requirementDescription: 'Secure the habitat for at least 30 years with a Section 106 agreement or conservation covenant.',
      submissionRequirement: 'Signed legal agreement',
      monitoringFrequency: 'Monitoring reports as set out in the agreement',
      relevantDeadline: addMonths(start, 6),
      roadmapOrder: order++,
      reasons: ['Off-site gains must be legally secured before they can be registered.'],
    });
    items.push({
      ruleId: 'R5-register',
      framework: 'Biodiversity Gain Site Register',
      instrumentReference: 'Natural England gain site register',
      applicableAuthority: 'Natural England',
      requirementDescription: 'Register the site on the biodiversity gain site register before any units are allocated to a development.',
      submissionRequirement: 'Register application with legal agreement, metric and HMMP',
      monitoringFrequency: 'Update when units are allocated',
      relevantDeadline: addMonths(start, 7),
      roadmapOrder: order++,
      reasons: ['Off-site units can only be sold once the site is on the register.'],
    });
  }

  const species = findSpecies(input.targetSpecies);
  if (input.targetSpecies && (!species || species.licenceRequired)) {
    items.push({
      ruleId: 'R6-licence',
      framework: 'Natural England Species Licensing',
      instrumentReference: ref(['SpeciesLicence'], 'Species licence application'),
      applicableAuthority: 'Natural England',
      requirementDescription: species
        ? species.licenceNote
        : `Check whether work involving ${input.targetSpecies} needs a Natural England licence.`,
      submissionRequirement: 'Licence application with method statement',
      monitoringFrequency: 'Licence returns as specified in the licence',
      relevantDeadline: addMonths(start, 6),
      roadmapOrder: order++,
      reasons: [species ? `${species.commonName}: ${species.status}` : 'Species not in library — licence need must be confirmed.'],
    });
  }

  if (input.elmParticipant) {
    items.push({
      ruleId: 'R7-elm',
      framework: 'Environmental Land Management requirements',
      instrumentReference: ref(['ELM'], 'SFI / ELM agreement'),
      applicableAuthority: 'Rural Payments Agency',
      requirementDescription:
        'Check that BNG or habitat works do not double-fund the same actions already paid for under the SFI agreement, and keep ELM evidence for the same parcels.',
      submissionRequirement: 'ELM-aligned parcel summary (exported from NatureLoop)',
      monitoringFrequency: 'Per agreement year',
      relevantDeadline: addMonths(start, 3),
      roadmapOrder: order++,
      reasons: ['Land is in an ELM agreement; additionality rules apply where BNG is also delivered.'],
    });
  }

  if (habitatBank || input.isDevelopment) {
    items.push({
      ruleId: 'R8-monitoring',
      framework: 'Habitat Management and Monitoring Plan',
      instrumentReference: 'Monitoring reports',
      applicableAuthority: lpa,
      requirementDescription: 'Submit monitoring reports to the LPA in the years set out in the HMMP / legal agreement for 30 years.',
      submissionRequirement: 'LPA Annual Monitoring Report (generated in NatureLoop)',
      monitoringFrequency: 'Typically years 1, 2, 3, 5, then every 5 years to year 30',
      relevantDeadline: addMonths(start, 18),
      roadmapOrder: order++,
      reasons: ['Gains must be shown to be delivered and maintained across the 30-year period.'],
    });
  }

  if (items.length === 0) {
    reasons.push('No statutory BNG pathway applies from the recorded facts; voluntary nature recovery project.');
  } else {
    reasons.push(`${items.length} regulatory step(s) identified; metric: ${metricApplied}.`);
  }
  if (missing.length) reasons.push(`${missing.length} fact(s) are missing and may add or remove steps.`);

  return makeResult(
    REGULATORY_ENGINE_ID,
    REGULATORY_ENGINE_VERSION,
    input,
    {
      output: { items, missingInformation: missing, metricApplied },
      band: metricApplied,
      confidence: missing.length === 0 ? 'High' : missing.length <= 2 ? 'Medium' : 'Low',
      reasons,
      warnings: missing.map((m) => `Missing: ${m}`),
    },
    now
  );
}
