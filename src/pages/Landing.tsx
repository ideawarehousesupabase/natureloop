import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarClock,
  Database,
  FileCheck2,
  GitCompareArrows,
  History,
  Layers,
  Leaf,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';

/**
 * Single-page landing. Every figure below is taken from the NatureLoop business plan
 * (Sept 2026): Ch.1 market figures, Ch.3 problem, Ch.4 workflow, Ch.5 six elements,
 * Ch.8 segments, Ch.13 pricing, Ch.23 founder.
 */

const STATS = [
  { value: '£93M', label: 'UK BNG market value (2026)' },
  { value: '315,900', label: 'Planning applications in England per year' },
  { value: '30 years', label: 'Minimum habitat monitoring obligation' },
  { value: '~1 in 3', label: 'LPAs with an in-house ecologist' },
];

const PROBLEMS = [
  {
    title: 'Provider fragmentation',
    text: 'Feasibility and 30-year monitoring are usually delivered by different providers, so data and methods are lost at each handover.',
  },
  {
    title: 'Data fragmentation',
    text: 'Baseline surveys sit in spreadsheets, shapefiles and PDFs, and often have to be re-collected (£3,000–£8,000 per site) when monitoring starts.',
  },
  {
    title: 'Standards fragmentation',
    text: 'Defra Metric, ELM and Natural England licensing each need the same data in a different format (£1,500–£4,000 per site per year).',
  },
];

const PHASES = [
  {
    phase: 'Phase A – Feasibility',
    price: 'One-time project fee',
    points: [
      'Persistent GIS site record created at first engagement',
      'Baseline ecological survey and biodiversity metric calculation',
      'GIS habitat suitability and species reintroduction feasibility',
      'Regulatory pathway: metric, S106 / covenant, licences, ELM',
    ],
  },
  {
    phase: 'Phase B – Monitoring & Compliance',
    price: 'Recurring annual fee, up to 30 years',
    points: [
      'Baseline carried forward automatically as Year 0 — no re-collection',
      'Condition surveys scheduled from the site’s legal instrument',
      'Metric recalculated after every survey',
      'Compliance reports for the LPA, Defra, ELM and Natural England',
    ],
  },
];

const ELEMENTS = [
  { code: 'A', title: 'Persistent GIS site record', text: 'One record from first scoping to Year 30.', icon: Database },
  { code: 'B', title: 'Automatic baseline carry-forward', text: 'Feasibility baseline becomes the Year 0 monitoring baseline.', icon: Layers },
  { code: 'C', title: 'Bidirectional data loop', text: 'Monitoring outcomes refine future feasibility assumptions.', icon: GitCompareArrows },
  { code: 'D', title: 'Multi-standard export', text: 'Defra Metric, ELM and Natural England outputs from one dataset.', icon: FileCheck2 },
  { code: 'E', title: 'Instrument-aware scheduling', text: 'Survey dates taken from S106, covenant and licence terms.', icon: CalendarClock },
  { code: 'F', title: 'Versioned audit trail', text: 'Every change attributed and preserved, with multi-party access.', icon: History },
];

const SEGMENTS = [
  { name: 'Habitat bank operators', note: 'Primary focus' },
  { name: 'Farm estates (ELM / SFI)', note: '' },
  { name: 'Housebuilders & developers', note: '' },
  { name: 'Community land trusts', note: '' },
  { name: 'LPA ecology officers', note: 'Read-only verification' },
];

const PRICING: { service: string; scope: string; price: string }[] = [
  { service: 'Standard Feasibility', scope: 'Sites up to 50 ha, single species or habitat type', price: '£10,000–£15,000' },
  { service: 'Enhanced Feasibility', scope: 'Sites 50–200 ha, multi-species, habitat bank registration support', price: '£15,000–£20,000' },
  { service: 'Comprehensive Feasibility', scope: 'Sites over 200 ha, landscape connectivity, revenue modelling', price: '£20,000–£25,000' },
  { service: 'Monitoring — Establishment', scope: 'Years 1–5, annual condition surveys', price: '£5,000–£8,000 / year' },
  { service: 'Monitoring — Maintenance', scope: 'Years 6–30, biennial or triennial surveys', price: '£3,000–£5,000 / year' },
  { service: 'Multi-standard export', scope: 'Each additional format (ELM, Natural England…)', price: '£500–£1,500 / format / year' },
  { service: 'Ad hoc advisory', scope: 'Ecological, licensing or regulatory support', price: '£600–£1,200 / day' },
];

export const Landing: React.FC = () => {
  const { isAuthenticated } = useAuth();

  return (
    <div className="min-h-screen bg-[#F7F9F6] text-[#24332B]">
      <header className="sticky top-0 z-30 border-b border-[#E2E8E3] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#245C42] text-white">
              <Leaf className="h-4 w-4" />
            </div>
            <span className="text-lg font-bold text-[#173C2B]">NatureLoop</span>
          </div>
          <div className="flex items-center gap-2">
            {isAuthenticated ? (
              <Link to="/dashboard">
                <Button size="sm">Open workspace</Button>
              </Link>
            ) : (
              <>
                <Link to="/login">
                  <Button size="sm" variant="outline">Sign in</Button>
                </Link>
                <Link to="/register" className="hidden sm:block">
                  <Button size="sm">Create account</Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-14 px-4 py-12 sm:px-6">
        {/* Hero */}
        <section className="grid grid-cols-1 items-center gap-8 lg:grid-cols-2">
          <div className="space-y-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#245C42]">
              Biodiversity Gain and Species Recovery Platform
            </p>
            <h1 className="text-3xl font-bold leading-tight text-[#173C2B] sm:text-4xl">
              One provider and one site record, from feasibility to Year 30 of monitoring.
            </h1>
            <p className="text-base text-[#64748B]">
              NatureLoop combines biodiversity net gain compliance monitoring with species reintroduction feasibility, so baseline data
              collected at the start carries straight into the 30-year monitoring obligation under the Environment Act 2021.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to={isAuthenticated ? '/dashboard' : '/login'}>
                <Button size="lg">
                  {isAuthenticated ? 'Open workspace' : 'Sign in to the platform'} <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              {!isAuthenticated && (
                <Link to="/register">
                  <Button size="lg" variant="outline">Create account</Button>
                </Link>
              )}
            </div>
          </div>
          <img
            src="/images/hero-habitat.jpg"
            alt="Restored wildflower meadow and hedgerow habitat"
            className="h-72 w-full rounded-xl border border-[#E2E8E3] object-cover sm:h-80"
          />
        </section>

        <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Market context">
          {STATS.map((s) => (
            <div key={s.label} className="rounded-lg border border-[#E2E8E3] bg-white p-4">
              <div className="text-2xl font-bold text-[#173C2B]">{s.value}</div>
              <div className="text-xs text-[#64748B]">{s.label}</div>
            </div>
          ))}
        </section>

        {/* Problem */}
        <section className="space-y-4">
          <h2 className="text-2xl font-bold text-[#173C2B]">The problem</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {PROBLEMS.map((p) => (
              <div key={p.title} className="rounded-lg border border-[#E2E8E3] bg-white p-5">
                <h3 className="text-sm font-semibold text-[#173C2B]">{p.title}</h3>
                <p className="mt-1 text-sm text-[#64748B]">{p.text}</p>
              </div>
            ))}
          </div>
          <p className="text-sm text-[#64748B]">
            For a typical 10-hectare habitat bank, fragmentation can add <strong className="text-[#173C2B]">£30,000–£80,000</strong> over
            the 30-year term compared with an integrated service.
          </p>
        </section>

        {/* Solution */}
        <section className="space-y-4">
          <h2 className="text-2xl font-bold text-[#173C2B]">How NatureLoop works</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {PHASES.map((p) => (
              <div key={p.phase} className="rounded-lg border border-[#E2E8E3] bg-white p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-base font-semibold text-[#173C2B]">{p.phase}</h3>
                  <span className="text-xs text-[#64748B]">{p.price}</span>
                </div>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                  {p.points.map((pt) => (
                    <li key={pt}>{pt}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ELEMENTS.map((e) => {
              const Icon = e.icon;
              return (
                <div key={e.code} className="flex gap-3 rounded-lg border border-[#E2E8E3] bg-white p-4">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#E8F3E9] text-[#245C42]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[#173C2B]">
                      {e.code}. {e.title}
                    </div>
                    <div className="text-xs text-[#64748B]">{e.text}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Who it's for */}
        <section className="space-y-4">
          <h2 className="text-2xl font-bold text-[#173C2B]">Who it is for</h2>
          <div className="flex flex-wrap gap-2">
            {SEGMENTS.map((s) => (
              <span key={s.name} className="rounded-full border border-[#E2E8E3] bg-white px-3 py-1.5 text-sm">
                {s.name}
                {s.note && <span className="ml-1.5 text-xs text-[#245C42]">· {s.note}</span>}
              </span>
            ))}
          </div>
        </section>

        {/* Pricing */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-2xl font-bold text-[#173C2B]">Pricing</h2>
            <p className="text-sm text-[#64748B]">
              47–52% lower 30-year cost than separate feasibility and monitoring providers.
            </p>
          </div>
          <div className="overflow-x-auto rounded-lg border border-[#E2E8E3] bg-white">
            <table className="w-full text-sm">
              <thead className="bg-[#F7F9F6] text-left text-xs uppercase tracking-wide text-[#64748B]">
                <tr>
                  <th className="px-4 py-2.5">Service</th>
                  <th className="px-4 py-2.5">Scope</th>
                  <th className="px-4 py-2.5 text-right">Price</th>
                </tr>
              </thead>
              <tbody>
                {PRICING.map((p) => (
                  <tr key={p.service} className="border-t border-[#E2E8E3]">
                    <td className="px-4 py-2.5 font-medium text-[#173C2B]">{p.service}</td>
                    <td className="px-4 py-2.5 text-[#64748B]">{p.scope}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold">{p.price}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[#64748B]">
            Feasibility: 50% on engagement, 50% on delivery. Monitoring: invoiced annually in advance, with a 3% annual inflation
            adjustment and no other increase in the first five years. Community land trusts: community rate of £8,000–£12,000
            for feasibility and £3,000–£4,000 per year for monitoring, with quarterly payments available.
          </p>
        </section>

        {/* Founder */}
        <section className="flex flex-col gap-4 rounded-lg border border-[#E2E8E3] bg-white p-5 sm:flex-row sm:items-center">
          <img
            src="/images/butterfly-habitat.jpg"
            alt="Black-veined White butterfly on hawthorn blossom"
            className="h-28 w-full rounded-md object-cover sm:w-40"
          />
          <div>
            <h2 className="text-base font-semibold text-[#173C2B]">Founder — Arathi Nair</h2>
            <p className="mt-1 text-sm text-[#64748B]">
              MSc, Royal Holloway, University of London (with the Royal Botanic Gardens, Kew): GIS habitat suitability modelling
              for reintroducing the Black-veined White butterfly (<em>Aporia crataegi</em>) in Normandy. This method underpins
              NatureLoop&apos;s Phase A feasibility service. BSc Botany, University of Kerala.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E2E8E3] bg-[#173C2B] py-6 text-xs text-[#E8F3E9]/80">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-center gap-2 px-4 sm:px-6">
          <span>&copy; 2026 NatureLoop · United Kingdom</span>
        </div>
      </footer>
    </div>
  );
};

export default Landing;
