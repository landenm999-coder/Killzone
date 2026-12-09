/** Mistake tags: the legacy list first (his history uses these exact strings), then model-specific ones. */
export const MISTAKES = [
  'FOMO entry', 'Chased', 'No stop', 'Moved stop', 'Oversized', 'Early exit', 'Held loser', 'Revenge trade', 'Broke daily limit', 'No plan',
  'Outside killzone', 'Against bias', 'No MSS', 'Skipped valid setup',
];

/** Legacy mood chips. */
export const MOODS = ['Focused', 'Calm', 'Patient', 'Confident', 'Impatient', 'FOMO', 'Tilted', 'Tired'];

/** Setup tag suggestions in TJR vocabulary (the datalist also includes every tag already used). */
export const SETUP_SUGGESTIONS = [
  'Asia sweep + MSS', 'London sweep + MSS', 'PDH/PDL sweep', 'EQH/EQL sweep', 'FVG retrace', 'IFVG', 'BOS retest', 'SMT divergence', 'NY open reversal',
];

/** Instruments offered first in the symbol field. */
export const COMMON_SYMBOLS = ['NQ', 'MNQ', 'ES', 'MES'];

/** Trades whose id starts with this were created by "Load sample trades". */
export const SAMPLE_PREFIX = 't-sample-';
export const isSample = (t: { id: string }) => t.id.startsWith(SAMPLE_PREFIX);
