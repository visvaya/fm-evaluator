import * as z from 'zod';

import { t } from '@/i18n';

export const LDC_ALPHA_RANGE = {
  basket: { max: 10, min: 0.1 },
  simple: { max: 20, min: 0.1 }
} as const;

/** The nearest star value storage accepts: 0.5 to 5 in half steps. */
export function normalizeLdcStars(value: number): number {
  return Math.max(0.5, Math.min(5, Math.round(value * 2) / 2));
}

const finiteNumberSchema = z.number();
const starsSchema = finiteNumberSchema
  .min(0.5)
  .max(5)
  .refine((value) => Number.isInteger(value * 2), {
    error: () => t('ldc_validation_stars_step')
  });

const leagueSchema = z.object({
  id: z.string().trim().min(1).optional(),
  inputScore: finiteNumberSchema.default(0),
  ldcRaw: finiteNumberSchema.default(0),
  multiplier: finiteNumberSchema.default(1),
  name: z.string().trim().min(1),
  nation: z.string().trim().default(''),
  rank: z.int().positive(),
  stars: starsSchema.nullable()
});

const mappingTargetSchema = z.union([
  z.string().trim().min(1),
  z.object({
    name: z.string().trim().min(1),
    nation: z.string().trim().default('')
  })
]);

export const ldcSettingsPayloadSchema = z.object({
  alphaBasket: finiteNumberSchema
    .min(LDC_ALPHA_RANGE.basket.min)
    .max(LDC_ALPHA_RANGE.basket.max)
    .optional(),
  alphaSimple: finiteNumberSchema
    .min(LDC_ALPHA_RANGE.simple.min)
    .max(LDC_ALPHA_RANGE.simple.max)
    .optional(),
  baseLeague: z.string().trim().min(1).optional(),
  baseLeagueNation: z.string().trim().optional(),
  enabled: z.boolean().optional(),
  leagues: z.array(leagueSchema),
  mappings: z.record(z.string(), mappingTargetSchema).optional(),
  model: z.enum(['basket', 'simple']).optional(),
  sortColumn: z
    .enum(['inputScore', 'ldcRaw', 'multiplier', 'name', 'nation', 'rank', 'stars'])
    .optional(),
  sortDirection: z.enum(['asc', 'desc']).optional()
});

/** Saved mapping templates: template name to mappings, in the same shapes as saved mappings. */
export const ldcMappingTemplatesSchema = z.record(
  z.string().trim().min(1),
  z.record(z.string(), mappingTargetSchema)
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The fields that pass their own schema; a key the shape does not know stays. */
function keepValidFields(record: Record<string, unknown>, shape: Record<string, z.ZodType>) {
  return Object.fromEntries(
    Object.entries(record).filter(([key, value]) => shape[key]?.safeParse(value).success ?? true)
  );
}

// The rank is rewritten from the list order anyway; a league without a usable name is dropped.
function salvageLeague(league: unknown, index: number): unknown[] {
  if (!isRecord(league)) return [];
  const salvaged = { rank: index + 1, stars: null, ...keepValidFields(league, leagueSchema.shape) };
  return leagueSchema.safeParse(salvaged).success ? [salvaged] : [];
}

/**
 * Saved settings without their invalid values, leagues and mappings, so that one bad entry does
 * not cost the rest. A payload without a league list is returned as it is.
 */
export function salvageLdcSettingsPayload(payload: unknown): unknown {
  if (!isRecord(payload)) return payload;
  const { leagues, mappings, ...settings } = payload;
  if (!Array.isArray(leagues)) return payload;

  return {
    ...keepValidFields(settings, ldcSettingsPayloadSchema.shape),
    leagues: leagues.flatMap(salvageLeague),
    // Without a list here the separately stored mappings apply, so none is made up.
    ...(isRecord(mappings) && {
      mappings: Object.fromEntries(
        Object.entries(mappings).filter(
          ([, target]) => mappingTargetSchema.safeParse(target).success
        )
      )
    })
  };
}

export function parseLdcSettingsPayload(payload: unknown) {
  return ldcSettingsPayloadSchema.safeParse(payload);
}

export function formatLdcValidationError(error: z.ZodError) {
  return error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join('.') || t('ldc_validation_file')}: ${issue.message}`)
    .join('; ');
}
