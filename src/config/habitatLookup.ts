import habitatsConfig from './ukhabHabitats.json';
import type { HabitatCategory, HabitatDistinctiveness, MetricModule } from '@/types/ecological';

export type Difficulty = 'Low' | 'Medium' | 'High' | 'Very High';

export interface UkHabHabitat {
  code: string;
  name: string;
  broadHabitat: string;
  category: HabitatCategory;
  module: MetricModule;
  distinctiveness: HabitatDistinctiveness;
  conditionAssessed: boolean;
  creationDifficulty: Difficulty;
  yearsToModerate: number;
  yearsToGood: number;
}

export const UKHAB_CONFIG_VERSION: string = habitatsConfig.version;
export const UKHAB_HABITATS = habitatsConfig.habitats as UkHabHabitat[];

const BY_CODE = new Map(UKHAB_HABITATS.map((h) => [h.code.toLowerCase(), h]));

/** Finds a habitat by code ("g3c"), by "code – name" label, or by exact name (case-insensitive). */
export function findHabitat(codeOrLabel: string | undefined | null): UkHabHabitat | undefined {
  if (!codeOrLabel) return undefined;
  const text = codeOrLabel.trim().toLowerCase();
  const direct = BY_CODE.get(text);
  if (direct) return direct;
  const codePart = text.split(/\s+[–-]\s+/)[0]?.trim();
  if (codePart && BY_CODE.has(codePart)) return BY_CODE.get(codePart);
  return UKHAB_HABITATS.find((h) => h.name.toLowerCase() === text);
}

export function habitatLabel(h: UkHabHabitat): string {
  return `${h.code} – ${h.name}`;
}

export function habitatsForCategory(category: HabitatCategory): UkHabHabitat[] {
  return UKHAB_HABITATS.filter((h) => h.category === category);
}

export function moduleForCategory(category: HabitatCategory): MetricModule {
  if (category === 'Hedgerow') return 'hedgerow';
  if (category === 'Watercourse') return 'watercourse';
  return 'area';
}
