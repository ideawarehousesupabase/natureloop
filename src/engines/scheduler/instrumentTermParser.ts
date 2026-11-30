import type { ExtractedTerm, InstrumentTerms } from '@/types/ecological';
import { makeResult, type EngineResult } from '../engineTypes';

/**
 * Rule-based reader for monitoring clauses in S106 agreements, conservation covenants,
 * HMMPs and licences. Imitates AI document extraction with transparent regex rules.
 * Results are suggestions only: a person must confirm them before any schedule is generated.
 */

export const PARSER_ENGINE_ID = 'instrument-term-parser';
export const PARSER_ENGINE_VERSION = '1.0.0';

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, 'twenty-five': 25, thirty: 30, sixty: 60, ninety: 90,
};
const NUM = `(\\d{1,3}|${Object.keys(NUMBER_WORDS).join('|')})`;

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];
const MONTH = `(${MONTHS.join('|')})`;

function toNumber(text: string): number {
  const t = text.toLowerCase();
  return NUMBER_WORDS[t] ?? Number(t);
}

function monthIndex(name: string): number {
  return MONTHS.indexOf(name.toLowerCase()) + 1;
}

export interface ParsedInstrument {
  terms: ExtractedTerm[];
  suggested: InstrumentTerms;
}

export function parseInstrumentText(text: string, now = new Date()): EngineResult<ParsedInstrument> {
  const terms: ExtractedTerm[] = [];
  const warnings: string[] = [];
  const reasons: string[] = [];
  const source = text ?? '';

  let termYears: number | undefined;
  const surveyYears = new Set<number>();

  // Term length: "for a period of 30 years", "for not less than thirty years", "30-year monitoring period"
  const termRe = new RegExp(
    `(?:for\\s+(?:a\\s+(?:minimum\\s+)?period\\s+of|not\\s+less\\s+than|a\\s+minimum\\s+of|at\\s+least)\\s+${NUM}\\s+years)|(?:${NUM}[-\\s]year\\s+(?:monitoring\\s+|management\\s+)?(?:period|term))`,
    'i'
  );
  const termMatch = termRe.exec(source);
  if (termMatch) {
    termYears = toNumber(termMatch[1] ?? termMatch[2]);
    terms.push({ field: 'termYears', value: String(termYears), matchedText: termMatch[0], startIndex: termMatch.index, confidence: 'High' });
  }

  // Explicit list: "in years 1, 2, 3, 5, 10, 15, 20, 25 and 30"
  const listRe = /\byears?\s+((?:\d{1,2}\s*(?:,|and|&)\s*)+\d{1,2})\b/gi;
  for (const m of source.matchAll(listRe)) {
    const nums = m[1].split(/\s*(?:,|and|&)\s*/).map(Number).filter((n) => n > 0 && n <= 60);
    if (nums.length >= 2) {
      nums.forEach((n) => surveyYears.add(n));
      terms.push({ field: 'surveyYears', value: nums.join(', '), matchedText: m[0], startIndex: m.index ?? 0, confidence: 'High' });
    }
  }

  // "annually for the first five years" / "every year for the first 5 years"
  const annualRe = new RegExp(`(?:annually|every\\s+year|each\\s+year)\\s+(?:for|during)\\s+(?:the\\s+)?first\\s+${NUM}\\s+years`, 'i');
  const annual = annualRe.exec(source);
  let lastAnnual = 0;
  if (annual) {
    lastAnnual = toNumber(annual[1]);
    for (let y = 1; y <= lastAnnual; y++) surveyYears.add(y);
    terms.push({ field: 'frequency', value: `Annual, years 1–${lastAnnual}`, matchedText: annual[0], startIndex: annual.index, confidence: 'High' });
  }

  // "every two years thereafter" / "every 5 years until year 30"
  const everyRe = new RegExp(`every\\s+${NUM}\\s+years(?:\\s+(?:thereafter|after\\s+that|until\\s+(?:year\\s+)?(\\d{1,2})))?`, 'i');
  const every = everyRe.exec(source);
  if (every) {
    const step = toNumber(every[1]);
    const until = every[2] ? Number(every[2]) : termYears ?? 30;
    const from = lastAnnual || (surveyYears.size ? Math.max(...surveyYears) : 0);
    if (step > 0) {
      for (let y = from + step; y <= until; y += step) surveyYears.add(y);
      terms.push({
        field: 'frequency',
        value: `Every ${step} years after year ${from} until year ${until}`,
        matchedText: every[0],
        startIndex: every.index,
        confidence: every[2] || /thereafter/i.test(every[0]) ? 'High' : 'Medium',
      });
    }
  }

  // Report deadline: "within 3 months of each survey"
  const withinRe = new RegExp(`within\\s+${NUM}\\s+(days|weeks|months)\\s+of\\s+(?:each|the|every|completion\\s+of\\s+(?:each|the))?\\s*(?:monitoring\\s+)?(?:survey|visit|monitoring)`, 'i');
  const within = withinRe.exec(source);
  let reportWithinDays: number | undefined;
  if (within) {
    const n = toNumber(within[1]);
    const unit = within[2].toLowerCase();
    reportWithinDays = unit === 'days' ? n : unit === 'weeks' ? n * 7 : n * 30;
    terms.push({ field: 'reportDeadline', value: `${n} ${unit} after each survey`, matchedText: within[0], startIndex: within.index, confidence: 'High' });
  }

  // Fixed report date: "by 31 March" / "no later than the 31st of March"
  const byRe = new RegExp(`(?:by|no\\s+later\\s+than|before)\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}`, 'i');
  const by = byRe.exec(source);
  let reportByDayMonth: InstrumentTerms['reportByDayMonth'];
  if (by) {
    reportByDayMonth = { day: Number(by[1]), month: monthIndex(by[2]) };
    terms.push({ field: 'reportDeadline', value: `By ${by[1]} ${by[2]} each reporting year`, matchedText: by[0], startIndex: by.index, confidence: 'Medium' });
  }

  // Season: "between April and September" / "during May to August"
  const seasonRe = new RegExp(`(?:between|during|from)\\s+${MONTH}\\s+(?:and|to|–|-)\\s+${MONTH}`, 'i');
  const season = seasonRe.exec(source);
  let seasonStartMonth: number | undefined;
  let seasonEndMonth: number | undefined;
  if (season) {
    seasonStartMonth = monthIndex(season[1]);
    seasonEndMonth = monthIndex(season[2]);
    terms.push({ field: 'surveySeason', value: `${season[1]} to ${season[2]}`, matchedText: season[0], startIndex: season.index, confidence: 'High' });
  }

  // Notice period (informational): "14 days' notice"
  const noticeRe = new RegExp(`${NUM}\\s+(days|weeks|months)'?\\s+(?:prior\\s+)?(?:written\\s+)?notice`, 'i');
  const notice = noticeRe.exec(source);
  if (notice) {
    terms.push({ field: 'noticePeriod', value: `${notice[1]} ${notice[2]} notice`, matchedText: notice[0], startIndex: notice.index, confidence: 'Medium' });
  }

  if (!termYears) {
    warnings.push('No monitoring term length found; 30 years (the BNG minimum) is assumed until you confirm.');
  }
  if (surveyYears.size === 0) {
    warnings.push('No monitoring years were recognised — enter the survey years manually.');
  }
  if (/monitor/i.test(source) && terms.length === 0) {
    warnings.push('The text mentions monitoring but no clause matched a known pattern — manual entry required.');
  }
  if (!within && !by) warnings.push('No report deadline found.');

  const finalTerm = termYears ?? 30;
  const years = Array.from(surveyYears).filter((y) => y <= finalTerm).sort((a, b) => a - b);
  if (years.length) reasons.push(`Recognised ${years.length} monitoring year(s): ${years.join(', ')}.`);
  if (reportWithinDays) reasons.push(`Reports due ${reportWithinDays} days after each survey.`);
  if (reportByDayMonth) reasons.push(`Reports due by ${reportByDayMonth.day}/${reportByDayMonth.month} each year.`);

  const high = terms.filter((t) => t.confidence === 'High').length;
  return makeResult(
    PARSER_ENGINE_ID,
    PARSER_ENGINE_VERSION,
    { text: source },
    {
      output: {
        terms: terms.sort((a, b) => a.startIndex - b.startIndex),
        suggested: { surveyYears: years, termYears: finalTerm, reportWithinDays, reportByDayMonth, seasonStartMonth, seasonEndMonth },
      },
      band: years.length ? 'Terms found' : 'Manual entry required',
      confidence: years.length && high >= 2 ? 'High' : years.length ? 'Medium' : 'Low',
      reasons,
      warnings,
    },
    now
  );
}
