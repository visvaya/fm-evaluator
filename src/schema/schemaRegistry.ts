/**
 * SchemaRegistry: the internal column IDs, independent of the export language. Each column has a
 * data type (attribute 1-20, statistic float, currency, enum, pass-through string), a category
 * for the global anchors and the English header that the rest of the app reads it by.
 */
import type { SchemaEntry } from './contracts';

interface ColumnDefinition {
  canBeNegative?: boolean;
  category: SchemaEntry['category'];
  legacyName: null | string;
  required?: boolean;
  supportsFrequency?: boolean;
  type: SchemaEntry['type'];
}

const column = (
  category: SchemaEntry['category'],
  type: SchemaEntry['type'],
  legacyName: null | string
): ColumnDefinition => ({ category, legacyName, type });

const COLUMNS: Readonly<Record<string, ColumnDefinition>> = {
  attribute_acceleration: column('physical', 'attribute', 'Acc'),
  attribute_aerial_reach: column('goalkeeper', 'attribute', 'Aer'),
  attribute_aggression: column('mental', 'attribute', 'Agg'),
  attribute_agility: column('physical', 'attribute', 'Agi'),
  attribute_anticipation: column('mental', 'attribute', 'Ant'),
  attribute_balance: column('physical', 'attribute', 'Bal'),
  attribute_bravery: column('mental', 'attribute', 'Bra'),
  attribute_command_of_area: column('goalkeeper', 'attribute', 'Cmd'),
  attribute_communication: column('goalkeeper', 'attribute', 'Com'),
  attribute_composure: column('mental', 'attribute', 'Cmp'),
  attribute_concentration: column('mental', 'attribute', 'Cnt'),
  attribute_corners: column('technical', 'attribute', 'Cor'),
  attribute_crossing: column('technical', 'attribute', 'Cro'),
  attribute_decisions: column('mental', 'attribute', 'Dec'),
  attribute_determination: column('mental', 'attribute', 'Det'),
  attribute_dribbling: column('technical', 'attribute', 'Dri'),
  attribute_eccentricity: column('goalkeeper', 'attribute', 'Ecc'),
  attribute_finishing: column('technical', 'attribute', 'Fin'),
  attribute_first_touch: column('technical', 'attribute', 'Fir'),
  attribute_flair: column('mental', 'attribute', 'Fla'),
  attribute_free_kicks: column('technical', 'attribute', 'Fre'),
  attribute_handling: column('goalkeeper', 'attribute', 'Han'),
  attribute_heading: column('technical', 'attribute', 'Hea'),
  attribute_jumping_reach: column('physical', 'attribute', 'Jum'),
  attribute_kicking: column('goalkeeper', 'attribute', 'Kic'),
  attribute_leadership: column('mental', 'attribute', 'Ldr'),
  attribute_long_shots: column('technical', 'attribute', 'Lon'),
  attribute_long_throws: column('technical', 'attribute', 'L Th'),
  attribute_marking: column('technical', 'attribute', 'Mar'),
  attribute_natural_fitness: column('physical', 'attribute', 'Nat'),
  attribute_off_the_ball: column('mental', 'attribute', 'OtB'),
  attribute_one_on_ones: column('goalkeeper', 'attribute', '1v1'),
  attribute_pace: column('physical', 'attribute', 'Pac'),
  attribute_passing: column('technical', 'attribute', 'Pas'),
  attribute_penalty_taking: column('technical', 'attribute', 'Pen'),
  attribute_positioning: column('mental', 'attribute', 'Pos'),
  attribute_reflexes: column('goalkeeper', 'attribute', 'Ref'),
  attribute_rushing_out: column('goalkeeper', 'attribute', 'TRO'),
  attribute_stamina: column('physical', 'attribute', 'Sta'),
  attribute_strength: column('physical', 'attribute', 'Str'),
  attribute_tackling: column('technical', 'attribute', 'Tck'),
  attribute_teamwork: column('mental', 'attribute', 'Tea'),
  attribute_technique: column('technical', 'attribute', 'Tec'),
  attribute_tendency_to_punch: column('goalkeeper', 'attribute', 'Pun'),
  attribute_throwing: column('goalkeeper', 'attribute', 'Thr'),
  attribute_vision: column('mental', 'attribute', 'Vis'),
  attribute_work_rate: column('mental', 'attribute', 'Wor'),
  basic_age: column('basic', 'integer', null),
  basic_asking_price: { ...column('basic', 'currency', 'Asking Price'), canBeNegative: false },
  basic_based_in: column('basic', 'string', 'Based In'),
  basic_club: column('basic', 'string', 'Club'),
  basic_contract_type: column('basic', 'enum', 'F/PT'),
  basic_contract_type_detail: column('basic', 'enum', 'Type'),
  basic_division: column('basic', 'string', 'Division'),
  basic_dob: column('basic', 'date', 'DoB'),
  basic_eu_national: column('basic', 'enum', 'EU National'),
  basic_expires: column('basic', 'date', 'Expires'),
  basic_home_grown_status: column('basic', 'enum', 'Home-Grown Status'),
  basic_left_foot: column('basic', 'enum', 'Left Foot'),
  basic_media_handling: column('basic', 'string_pass_through', 'Media Handling'),
  basic_name: { ...column('basic', 'string', 'Name'), required: true },
  basic_nationality: column('basic', 'string', 'Nationality'),
  basic_personality: column('basic', 'string_pass_through', 'Personality'),
  basic_position: column('basic', 'enum', 'Position'),
  basic_preferred_foot: column('basic', 'string', null),
  basic_right_foot: column('basic', 'enum', 'Right Foot'),
  basic_sec_position: column('basic', 'enum', 'Sec. Position'),
  basic_second_nationality: column('basic', 'string', '2nd Nat'),
  basic_style: column('basic', 'enum', 'Style'),
  basic_transfer_value: { ...column('basic', 'currency', 'Transfer Value'), canBeNegative: false },
  basic_uid: { ...column('basic', 'string', 'UID'), required: true },
  basic_wage: {
    ...column('basic', 'currency', 'Wage'),
    canBeNegative: false,
    supportsFrequency: true
  },
  statistic_apps: column('statistic', 'statistic', 'Apps'),
  statistic_assists: column('statistic', 'statistic', 'Ast'),
  statistic_average_rating: column('statistic', 'statistic', 'Av Rat'),
  statistic_blocks: column('statistic', 'statistic', 'Blk'),
  statistic_chances_created_per_90: column('statistic', 'statistic', 'Ch C/90'),
  statistic_clean_sheets: column('statistic', 'statistic', 'Clean Sheets'),
  statistic_clear_cut_chances: column('statistic', 'statistic', 'CCC'),
  statistic_clearances: column('statistic', 'statistic', 'Clear'),
  statistic_crosses_attempted: column('statistic', 'statistic', 'Cr A'),
  statistic_crosses_completed: column('statistic', 'statistic', 'Cr C'),
  statistic_distance: column('statistic', 'statistic', 'Distance'),
  statistic_dribbles: column('statistic', 'statistic', 'Drb'),
  statistic_fouls: column('statistic', 'statistic', 'Fls'),
  statistic_fouls_against: column('statistic', 'statistic', 'FA'),
  statistic_free_kick_shots: column('statistic', 'statistic', 'FK Shots'),
  statistic_goals: column('statistic', 'statistic', 'Gls'),
  statistic_goals_conceded: column('statistic', 'statistic', 'Conc'),
  statistic_goals_outside_box: column('statistic', 'statistic', 'Goals Outside Box'),
  statistic_headers_attempted: column('statistic', 'statistic', 'Hdrs A'),
  statistic_headers_won: column('statistic', 'statistic', 'Hdrs'),
  statistic_interceptions: column('statistic', 'statistic', 'Itc'),
  statistic_key_headers_per_90: column('statistic', 'statistic', 'K Hdrs/90'),
  statistic_key_passes: column('statistic', 'statistic', 'K Pas'),
  statistic_key_tackles: column('statistic', 'statistic', 'K Tck'),
  statistic_mins: column('statistic', 'statistic', 'Mins'),
  statistic_mistakes_leading_to_goal: column('statistic', 'statistic', 'Gl Mst'),
  statistic_offsides: column('statistic', 'statistic', 'Off'),
  statistic_open_play_crosses_attempted: column('statistic', 'statistic', 'OP-Crs A'),
  statistic_open_play_crosses_completed: column('statistic', 'statistic', 'OP-Crs C'),
  statistic_open_play_key_passes: column('statistic', 'statistic', 'OP-KP'),
  statistic_passes_attempted: column('statistic', 'statistic', 'Pas A'),
  statistic_passes_completed: column('statistic', 'statistic', 'Ps C'),
  statistic_penalties: column('statistic', 'statistic', 'Pens'),
  statistic_penalties_faced: column('statistic', 'statistic', 'Pens Faced'),
  statistic_penalties_saved: column('statistic', 'statistic', 'Pens Saved'),
  statistic_penalties_scored: column('statistic', 'statistic', 'Pens S'),
  statistic_player_of_match: column('statistic', 'statistic', 'PoM'),
  statistic_possession_lost_per_90: column('statistic', 'statistic', 'Poss Lost/90'),
  statistic_possession_won_per_90: column('statistic', 'statistic', 'Poss Won/90'),
  statistic_pressures_attempted: column('statistic', 'statistic', 'Pres A'),
  statistic_pressures_completed: column('statistic', 'statistic', 'Pres C'),
  statistic_progressive_passes: column('statistic', 'statistic', 'Pr Passes'),
  statistic_red_cards: column('statistic', 'statistic', 'Red'),
  statistic_saves_held: column('statistic', 'statistic', 'Svh'),
  statistic_saves_parried: column('statistic', 'statistic', 'Svp'),
  statistic_saves_tipped: column('statistic', 'statistic', 'Svt'),
  statistic_shots: column('statistic', 'statistic', 'Shots'),
  statistic_shots_blocked: column('statistic', 'statistic', 'Shts Blckd'),
  statistic_shots_on_target: column('statistic', 'statistic', 'ShT'),
  statistic_shots_outside_box_per_90: column('statistic', 'statistic', 'Shots Outside Box/90'),
  statistic_sprints_per_90: column('statistic', 'statistic', 'Sprints/90'),
  statistic_tackles_attempted: column('statistic', 'statistic', 'Tck A'),
  statistic_tackles_completed: column('statistic', 'statistic', 'Tck C'),
  statistic_xa: column('statistic', 'statistic', 'xA'),
  statistic_xg: column('statistic', 'statistic', 'xG'),
  statistic_xgp: column('statistic', 'statistic', 'xGP'),
  statistic_yellow_cards: column('statistic', 'statistic', 'Yel')
};

const ENTRIES: ReadonlyMap<string, SchemaEntry> = new Map(
  Object.entries(COLUMNS).map(([id, { legacyName: _legacyName, required = false, ...entry }]) => [
    id,
    { ...entry, id, required }
  ])
);

const ALL_IDS: readonly string[] = [...ENTRIES.keys()];

const getLegacyHeaderName = (schemaId: string): null | string =>
  Object.hasOwn(COLUMNS, schemaId) ? (COLUMNS[schemaId]?.legacyName ?? null) : null;

export const schemaRegistry = {
  get: (schemaId: string): null | SchemaEntry => ENTRIES.get(schemaId) ?? null,
  getAllIds: (): string[] => [...ALL_IDS],
  getByCategory: (category: string): string[] =>
    ALL_IDS.filter((id) => ENTRIES.get(id)?.category === category),
  getLegacyHeaderName,
  getSchemaIdFromLegacy: (legacyName: string): null | string =>
    ALL_IDS.find((id) => getLegacyHeaderName(id) === legacyName) ?? null,
  has: (schemaId: string): boolean => ENTRIES.has(schemaId)
};

export type SchemaRegistry = typeof schemaRegistry;
