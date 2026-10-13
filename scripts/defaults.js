// Defaults shared by the CLI and the local server. A project overrides them in data/kintree.json.
'use strict';

// Palette slots the view knows (each has a light and a dark value in web/style.css).
const COLORS = ['green', 'blue', 'amber', 'grey', 'purple', 'orange', 'teal', 'rose'];
const LINES = ['solid', 'dashed', 'dotted'];

// Default status vocabulary: how a fact is known. Used when a model has no `statuses` of its own.
// - `research: true` marks statuses that come from looking a person up in records.
// - `flag: true` marks an entry that is not a status but describes the `uncertain` marker.
const DEFAULT_STATUSES = [
  { id: 'documented', label: 'documented', description: 'Read in an original record (register entry, certificate, census page, deed).', color: 'green', line: 'solid', strong: true, research: true },
  { id: 'family', label: 'family', description: 'Statement by the family, or a gravestone.', color: 'blue', line: 'solid' },
  { id: 'inferred', label: 'inferred', description: 'Concluded from other facts; the citation says from which.', color: 'amber', line: 'dashed' },
  { id: 'index', label: 'index only', description: 'Seen only in an index or transcript; the entry itself has not been read.', color: 'grey', line: 'dotted', research: true },
  { id: 'obituary', label: 'obituary', description: 'Taken from an obituary or death notice.', color: 'purple', line: 'solid', research: true },
  { id: 'uncertain', flag: true, label: 'uncertain (?)', description: 'Reading uncertain – can be added to a fact of any status.', color: 'orange', line: 'dashed' },
];

// `role` is optional. Only `context` has to be set by hand; the others are kept for models made with 0.1.
const ROLES = ['root', 'ancestor', 'spouse', 'collateral', 'context'];
const QUESTION_STATUSES = ['open', 'partial', 'answered'];
const HINT_STATUSES = ['new', 'incorporated', 'dismissed'];
const PRIMARY_FACTS = ['birth', 'death', 'occupation', 'alias', 'residence'];
const MARRIAGE_TYPES = ['marriage', 'partnership'];
const RELATIONS = ['child', 'parent', 'partner', 'sibling']; // relation of a suggested relative to an existing person
const PRESUMED_DEAD_AGE = 110; // living: null counts as living unless the dates show a birth at least this long ago
const ADULT_AGE = 18;
const MIN_PARENT_AGE = 12;

const YEAR = new RegExp('[0-9]{4}', 'g');
const APPROXIMATE = new RegExp('about|around|circa|ca[.]|before|after|between|roughly|approx|[~?]', 'i');

// Last four-digit year in a free-text date ("3 Jun 1898", "1898-06-03", "about 1902"), or null.
function yearOf(text) {
  const m = String(text === null || text === undefined ? '' : text).match(YEAR);
  if (!m) return null;
  const y = Number(m[m.length - 1]);
  return y >= 1000 && y <= new Date().getFullYear() + 1 ? y : null;
}
// True when the text is a plain date with exactly one year: digits and separators, at most a month name.
// Anything else ("about 1902", "before 1921", words in another language) counts as approximate.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function exactYear(text) {
  const t = String(text === null || text === undefined ? '' : text);
  const m = t.match(YEAR);
  if (!m || m.length !== 1 || APPROXIMATE.test(t)) return false;
  const words = t.toLowerCase().match(new RegExp('[^0-9 .,/-]+', 'g')) || [];
  return words.every((w) => MONTHS.includes(w.slice(0, 3)) && new RegExp('^[a-z]+$').test(w));
}

// The status list of a model (falls back to the defaults), as a fresh array.
function statusList(model) {
  const own = model && Array.isArray(model.statuses) ? model.statuses.filter((s) => s && typeof s.id === 'string') : [];
  return (own.length ? own : DEFAULT_STATUSES).map((s) => ({ ...s }));
}

module.exports = {
  COLORS, LINES, DEFAULT_STATUSES, ROLES, QUESTION_STATUSES, HINT_STATUSES, PRIMARY_FACTS, MARRIAGE_TYPES, RELATIONS,
  PRESUMED_DEAD_AGE, ADULT_AGE, MIN_PARENT_AGE, yearOf, exactYear, statusList,
};
