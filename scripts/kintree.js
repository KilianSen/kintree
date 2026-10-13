#!/usr/bin/env node
// kintree.js – helper for the data model (no external dependencies).
//
//   node kintree.js init      [--project <dir>] [--empty] [--title <text>]   create data/ with the sample family (or an empty model)
//   node kintree.js check     [--project <dir>]                check the model for errors
//   node kintree.js backup    [--project <dir>]                copy data/kintree.json to data/backups/
//   node kintree.js inputs    [--project <dir>] [--all]        show new inputs from the web view
//   node kintree.js questions [--project <dir>] [--all]        show open questions
//   node kintree.js sections  [--project <dir>] [--write]      compare the notes files with the model
//   node kintree.js merge <keep-id> <drop-id> [--project <dir>] [--write]    combine two records of the same person
//   node kintree.js import <other kintree.json> [--project <dir>] [--prefix <text>] [--write]   add another model's records
//
// merge and import only show what they would do; --write makes a backup and applies it.
// The project folder is the folder that contains data/ (default: the current directory).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const D = require('./defaults');

const TEMPLATES = path.join(__dirname, '..', 'templates');
const VALUE_FLAGS = ['project', 'title', 'prefix'];

function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x.startsWith('--')) {
      const name = x.slice(2);
      if (VALUE_FLAGS.includes(name)) a[name] = argv[++i];
      else a[name] = true;
    } else a._.push(x);
  }
  return a;
}

function paths(project) {
  const root = path.resolve(project || process.cwd());
  const data = path.join(root, 'data');
  return {
    root,
    data,
    model: path.join(data, 'kintree.json'),
    inputs: path.join(data, 'inputs.jsonl'),
    backups: path.join(data, 'backups'),
  };
}

const readModel = (p) => JSON.parse(fs.readFileSync(p.model, 'utf8'));
const writeModel = (p, m) => fs.writeFileSync(p.model, JSON.stringify(m, null, 2) + '\n', 'utf8');
const clone = (x) => JSON.parse(JSON.stringify(x));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const arr = (x) => (Array.isArray(x) ? x : []);

function readInputs(p) {
  if (!fs.existsSync(p.inputs)) return [];
  const out = [];
  for (const line of fs.readFileSync(p.inputs, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* skip a broken line */ }
  }
  return out;
}

// Ids of inputs that have already been merged into the model (via the field inputId).
function mergedIds(m) {
  const ids = new Set();
  for (const q of m.questions || []) for (const a of q.answers || []) if (a.inputId) ids.add(a.inputId);
  for (const h of m.hints || []) if (h.inputId) ids.add(h.inputId);
  for (const x of m.persons || []) { if (x.inputId) ids.add(x.inputId); for (const i of arr(x.inputIds)) ids.add(i); }
  return ids;
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
function today() {
  const d = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

function backup(p) {
  fs.mkdirSync(p.backups, { recursive: true });
  let target = path.join(p.backups, `kintree-${stamp()}.json`);
  for (let i = 2; fs.existsSync(target); i++) target = path.join(p.backups, `kintree-${stamp()}-${i}.json`);
  fs.copyFileSync(p.model, target);
  return target;
}

// ---- notes files and sections ------------------------------------------------
// A notes path must be relative and stay inside the project folder.
function safeRelative(file) {
  if (typeof file !== 'string' || !file.trim()) return false;
  if (path.isAbsolute(file) || /^[a-zA-Z]:/.test(file) || file.startsWith('\\\\')) return false;
  return !file.split(/[\\/]+/).includes('..');
}

// All notes files a model names: meta.notes, lineages[].notes, sections[].file.
function notesFiles(m) {
  const files = new Set();
  for (const f of (m.meta && m.meta.notes) || []) files.add(f);
  for (const l of m.lineages || []) if (l.notes) files.add(l.notes);
  for (const s of m.sections || []) if (s.file) files.add(s.file);
  return [...files].filter(safeRelative).sort();
}

// A section runs from its heading to the next heading (of any level) or a "---" line.
function sectionText(md, heading) {
  const lines = md.split(/\r?\n/);
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = /^#{1,6}\s+(.*)$/.exec(lines[i]);
    if (t && t[1].trim().startsWith(heading)) { start = i + 1; break; }
  }
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start; i < lines.length; i++) {
    if (/^#{1,6}\s+/.test(lines[i]) || /^---\s*$/.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join('\n').trim();
}

const fileHash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16);

// Updates section texts in `m` (in memory) and reports what differs from the files.
function syncSections(m, p) {
  const report = { changed: [], missing: [], files: {} };
  const cache = {};
  const read = (file) => {
    if (!(file in cache)) {
      const full = path.join(p.root, file);
      cache[file] = safeRelative(file) && fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
    }
    return cache[file];
  };
  for (const s of m.sections || []) {
    if (!safeRelative(s.file)) { report.missing.push(`${s.id}: file path "${s.file}" must be relative and inside the project folder`); continue; }
    const md = read(s.file);
    if (md === null) { report.missing.push(`${s.id}: file ${s.file} is missing`); continue; }
    const text = sectionText(md, s.heading);
    if (text === null) { report.missing.push(`${s.id}: heading "${s.heading}" not found in ${s.file}`); continue; }
    if (text !== s.text) { report.changed.push(s.id); s.text = text; }
  }
  const old = (m.meta && m.meta.notesState) || {};
  for (const file of notesFiles(m)) {
    const full = path.join(p.root, file);
    if (!fs.existsSync(full)) { report.files[file] = { hash: null, changed: old[file] !== undefined, missing: true }; continue; }
    const h = fileHash(full);
    report.files[file] = { hash: h, changed: old[file] !== h };
  }
  return report;
}

function notesState(report) {
  return Object.fromEntries(Object.entries(report.files).filter(([, d]) => d.hash).map(([n, d]) => [n, d.hash]));
}

// ---- who counts as living ----------------------------------------------------
// living: true / false are taken as given. living: null (unknown) counts as living, unless the dates show
// the person must have been born PRESUMED_DEAD_AGE or more years ago: their own birth year, a death entry,
// a marriage, or a child (a parent is at least MIN_PARENT_AGE older than a child).
function lifeInfo(m) {
  const persons = arr(m.persons).filter((x) => x && x.id);
  const byId = Object.fromEntries(persons.map((x) => [x.id, x]));
  const kids = {};
  const wed = {};
  for (const x of persons) for (const k of ['father', 'mother']) if (x[k] && byId[x[k].id]) (kids[x[k].id] = kids[x[k].id] || []).push(x.id);
  for (const e of arr(m.marriages)) for (const pid of arr(e.partners)) (wed[pid] = wed[pid] || []).push(e);
  const now = new Date().getFullYear();
  const year = (f) => (f ? D.yearOf(f.value) : null);
  const memo = {};
  const latestBirth = (id, trail) => {
    if (id in memo) return memo[id];
    if (trail.has(id)) return Infinity;
    trail.add(id);
    let y = Infinity;
    const b = year(byId[id].birth);
    if (b !== null) y = b;
    for (const c of kids[id] || []) y = Math.min(y, latestBirth(c, trail) - D.MIN_PARENT_AGE);
    for (const e of wed[id] || []) { const my = D.yearOf(e.date); if (my !== null) y = Math.min(y, my - D.MIN_PARENT_AGE); }
    trail.delete(id);
    return (memo[id] = y);
  };
  const state = (x) => {
    if (x.living === true) return 'living';
    if (x.living === false) return 'deceased';
    return x.death || latestBirth(x.id, new Set()) <= now - D.PRESUMED_DEAD_AGE ? 'presumed-deceased' : 'unknown';
  };
  const treatedAsLiving = (x) => ['living', 'unknown'].includes(state(x));
  return { byId, kids, state, treatedAsLiving };
}

// ---- check -------------------------------------------------------------------
function check(m) {
  const errors = [];
  const warnings = [];
  const notes = [];
  const list = D.statusList(m);
  const statuses = list.filter((s) => !s.flag).map((s) => s.id);
  const research = new Set(list.filter((s) => s.research).map((s) => s.id));
  const seenStatus = new Set();
  for (const s of list) {
    if (seenStatus.has(s.id)) errors.push(`Status "${s.id}" is defined twice`);
    seenStatus.add(s.id);
    if (!s.label) warnings.push(`Status "${s.id}": label is missing`);
    if (s.color && !D.COLORS.includes(s.color)) warnings.push(`Status "${s.id}": color "${s.color}" is not one of ${D.COLORS.join(', ')}`);
    if (s.line && !D.LINES.includes(s.line)) warnings.push(`Status "${s.id}": line "${s.line}" is not one of ${D.LINES.join(', ')}`);
  }
  if (!statuses.length) errors.push('No status defined');
  const okStatus = (s) => statuses.includes(s);

  const lineages = new Set();
  if (m.lineages !== undefined && !Array.isArray(m.lineages)) errors.push('lineages must be a list');
  for (const l of arr(m.lineages)) {
    if (!l || !l.id) { errors.push('Lineage without id'); continue; }
    if (lineages.has(l.id)) errors.push(`Lineage "${l.id}" is defined twice`);
    lineages.add(l.id);
    if (!l.name) warnings.push(`Lineage "${l.id}": name is missing`);
    if (l.notes && !safeRelative(l.notes)) errors.push(`Lineage "${l.id}": notes path must be relative and inside the project folder`);
  }
  for (const f of (m.meta && m.meta.notes) || []) if (!safeRelative(f)) errors.push(`meta.notes: path "${f}" must be relative and inside the project folder`);

  const ids = new Set();
  const persons = arr(m.persons);
  const byId = {};
  for (const x of persons) {
    if (!x || !x.id) { errors.push('Person without id'); continue; }
    if (ids.has(x.id)) errors.push(`Person defined twice: ${x.id}`);
    ids.add(x.id);
    byId[x.id] = x;
  }
  for (const x of persons) for (const old of arr(x && x.mergedFrom)) if (ids.has(old)) errors.push(`Person ${x.id}: mergedFrom names "${old}", which is still a person of its own`);
  const fact = (f, where) => {
    if (f === null || f === undefined) return;
    if (typeof f !== 'object' || Array.isArray(f)) { errors.push(`${where}: fact is not an object`); return; }
    if (!okStatus(f.status)) errors.push(`${where}: unknown status "${f.status}"`);
    if (!f.citation || !String(f.citation).trim()) errors.push(`${where}: citation is missing`);
    if (f.value === undefined || f.value === null || f.value === '') errors.push(`${where}: value is missing`);
  };
  const year = (f) => (f ? D.yearOf(f.value) : null);
  const roots = persons.filter((x) => x && x.role === 'root');
  if (roots.length > 1) errors.push(`More than one root person: ${roots.map((x) => x.id).join(', ')}`);
  for (const x of persons) {
    if (!x || !x.id) continue;
    const where = `Person ${x.id}`;
    if (!x.name || !x.name.display) errors.push(`${where}: name.display is missing`);
    if (x.role !== undefined && x.role !== null && !D.ROLES.includes(x.role)) errors.push(`${where}: unknown role "${x.role}"`);
    if (!okStatus(x.status)) errors.push(`${where}: unknown status "${x.status}"`);
    if (![true, false, null].includes(x.living)) errors.push(`${where}: living must be true, false or null (unknown)`);
    if (x.sex !== undefined && !['m', 'f', null].includes(x.sex)) warnings.push(`${where}: sex should be "m", "f" or null`);
    for (const l of x.lineages || []) if (!lineages.has(l)) errors.push(`${where}: unknown lineage "${l}"`);
    for (const k of D.PRIMARY_FACTS) fact(x[k], `${where}.${k}`);
    arr(x.facts).forEach((f, i) => { fact(f, `${where}.facts[${i}]`); if (!f || !f.type) errors.push(`${where}.facts[${i}]: type is missing`); });
    for (const k of ['father', 'mother']) {
      if (!x[k]) continue;
      const par = byId[x[k].id];
      if (!par) errors.push(`${where}.${k}: person "${x[k].id}" does not exist`);
      if (!okStatus(x[k].status)) errors.push(`${where}.${k}: unknown status "${x[k].status}"`);
      if (!x[k].citation) errors.push(`${where}.${k}: citation is missing`);
      if (x[k].id === x.id) errors.push(`${where}.${k}: points to the person itself`);
      if (!par || par.id === x.id) continue;
      // Parent links that cannot be true.
      if ((k === 'father' && par.sex === 'f') || (k === 'mother' && par.sex === 'm')) warnings.push(`${where}.${k}: ${par.id} is recorded with sex "${par.sex}"`);
      const cb = year(x.birth), pb = year(par.birth), pd = year(par.death);
      if (cb !== null && pb !== null) {
        const exact = D.exactYear(x.birth.value) && D.exactYear(par.birth.value) && !x.birth.uncertain && !par.birth.uncertain;
        if (pb >= cb) (exact ? errors : warnings).push(`${where}.${k}: ${par.id} (born ${pb}) cannot be a parent of someone born ${cb}`);
        else if (cb - pb < D.MIN_PARENT_AGE) warnings.push(`${where}.${k}: ${par.id} would have been ${cb - pb} at the birth`);
      }
      if (cb !== null && pd !== null && pd < cb - (k === 'father' ? 1 : 0)) warnings.push(`${where}.${k}: ${par.id} died ${pd}, before the birth in ${cb}`);
    }
    if (x.father && x.mother && x.father.id === x.mother.id) errors.push(`${where}: father and mother are the same person`);
    if (x.role === 'context') {
      // A context person must never be linked as a parent into the researched family.
      for (const y of persons) {
        if (!y || y.role === 'context') continue;
        for (const k of ['father', 'mother']) if (y[k] && y[k].id === x.id) errors.push(`${y.id}.${k}: context person ${x.id} is linked as a parent – that is only a candidate`);
      }
    }
  }
  // Nobody can be their own ancestor. (The same ancestor reached by several paths is fine – that is not a cycle.)
  const mark = {};
  const reported = new Set();
  const walk = (id, trail) => {
    if (mark[id] === 2) return;
    if (mark[id] === 1) {
      const loop = trail.slice(trail.indexOf(id)).concat(id);
      const key = [...new Set(loop)].sort().join('|');
      if (!reported.has(key)) { reported.add(key); errors.push(`Cycle in the parent links: ${loop.join(' -> ')} (a person cannot be their own ancestor)`); }
      return;
    }
    mark[id] = 1;
    trail.push(id);
    for (const k of ['father', 'mother']) { const pid = byId[id][k] && byId[id][k].id; if (pid && byId[pid] && pid !== id) walk(pid, trail); }
    trail.pop();
    mark[id] = 2;
  };
  for (const id of ids) walk(id, []);

  const marriageIds = new Set();
  for (const e of arr(m.marriages)) {
    const where = `Marriage ${e.id}`;
    if (marriageIds.has(e.id)) errors.push(`${where}: defined twice`);
    marriageIds.add(e.id);
    if (!Array.isArray(e.partners) || e.partners.length !== 2) errors.push(`${where}: needs exactly two partners`);
    else if (e.partners[0] === e.partners[1]) errors.push(`${where}: both partners are the same person`);
    for (const pid of arr(e.partners)) if (!ids.has(pid)) errors.push(`${where}: person "${pid}" does not exist`);
    for (const pid of Object.keys(e.order || {})) if (!arr(e.partners).includes(pid)) errors.push(`${where}: order given for "${pid}", who is not a partner`);
    if (e.type !== undefined && e.type !== null && !D.MARRIAGE_TYPES.includes(e.type)) errors.push(`${where}: type must be one of ${D.MARRIAGE_TYPES.join(', ')}`);
    if (!okStatus(e.status)) errors.push(`${where}: unknown status "${e.status}"`);
    if (!e.citation) errors.push(`${where}: citation is missing`);
  }
  for (const b of arr(m.relationships)) {
    for (const pid of b.persons || []) if (!ids.has(pid)) errors.push(`Relationship ${b.id}: person "${pid}" does not exist`);
    if (!okStatus(b.status)) errors.push(`Relationship ${b.id}: unknown status "${b.status}"`);
    if (!b.citation) errors.push(`Relationship ${b.id}: citation is missing`);
  }
  for (const c of arr(m.candidates)) {
    for (const pid of c.for || []) if (!ids.has(pid)) errors.push(`Candidates ${c.id}: person "${pid}" does not exist`);
    for (const x of c.persons || []) if (!ids.has(x.id)) errors.push(`Candidates ${c.id}: person "${x.id}" does not exist`);
    if (c.role && !['father', 'mother'].includes(c.role)) errors.push(`Candidates ${c.id}: role must be "father" or "mother"`);
    if (ids.has(c.id)) errors.push(`Candidates ${c.id}: id is also used by a person`);
  }
  const questionIds = new Set();
  for (const q of arr(m.questions)) {
    if (questionIds.has(q.id)) errors.push(`Question defined twice: ${q.id}`);
    questionIds.add(q.id);
    if (!q.text) errors.push(`Question ${q.id}: text is missing`);
    if (!D.QUESTION_STATUSES.includes(q.status)) errors.push(`Question ${q.id}: unknown status "${q.status}"`);
    if (q.lineage && !lineages.has(q.lineage)) errors.push(`Question ${q.id}: unknown lineage "${q.lineage}"`);
    for (const pid of q.persons || []) if (!ids.has(pid)) errors.push(`Question ${q.id}: person "${pid}" does not exist`);
    if (q.status === 'answered' && !(q.answers || []).length) errors.push(`Question ${q.id}: marked answered, but no answer is recorded`);
  }
  const hintIds = new Set();
  for (const h of arr(m.hints)) {
    if (hintIds.has(h.id)) errors.push(`Hint defined twice: ${h.id}`);
    hintIds.add(h.id);
    if (!h.text) errors.push(`Hint ${h.id}: text is missing`);
    if (h.person && !ids.has(h.person)) errors.push(`Hint ${h.id}: person "${h.person}" does not exist`);
    if (h.lineage && !lineages.has(h.lineage)) errors.push(`Hint ${h.id}: unknown lineage "${h.lineage}"`);
    if (!D.HINT_STATUSES.includes(h.status)) errors.push(`Hint ${h.id}: unknown status "${h.status}"`);
  }
  for (const s of arr(m.sections)) {
    if (!safeRelative(s.file)) errors.push(`Section ${s.id}: file path must be relative and inside the project folder`);
    if (s.lineage && !lineages.has(s.lineage)) errors.push(`Section ${s.id}: unknown lineage "${s.lineage}"`);
  }
  const rootId = m.meta && m.meta.root;
  if (rootId) {
    if (!ids.has(rootId)) errors.push('meta.root does not point to a person');
    else if (roots.length && roots[0].id !== rootId) errors.push(`meta.root is "${rootId}", but the person with role "root" is "${roots[0].id}"`);
    else if (byId[rootId].role === 'context') errors.push('meta.root points to a context person');
  } else if (persons.length) warnings.push('meta.root is not set – the tree view has no starting person');

  // Living people: only what the family says, nothing taken from records.
  const life = lifeInfo({ ...m, persons: persons.filter((x) => x && x.id) });
  let unknown = 0;
  for (const x of persons) {
    if (!x || !x.id) continue;
    const where = `Person ${x.id}`;
    const st = life.state(x);
    if (st === 'unknown') unknown++;
    if (x.living === true && x.death) warnings.push(`${where}: living person with a death entry`);
    if (life.treatedAsLiving(x)) {
      const researched = [...D.PRIMARY_FACTS.map((k) => x[k]), ...arr(x.facts)].filter((f) => f && research.has(f.status));
      if (x.living === true && researched.length) warnings.push(`${where}: living person with ${researched.length} fact(s) taken from records – enter only what the family says`);
    }
  }
  if (unknown) notes.push(`${unknown} person(s) have living: null and no date that shows they have died – ask the family, or look for a death in records, and set living to true or false.`);
  return { errors, warnings, notes };
}

// ---- merge two records of the same person --------------------------------------
// Returns { ok, refuse: [...], plan: [...], conflicts: [...], model } – `model` is a changed copy; nothing is written here.
// Every fact of both records is kept with its status and citation; where the two records differ, both
// versions stay side by side.
function mergePersons(original, keepId, dropId) {
  const m = clone(original);
  const refuse = [], plan = [], conflicts = [];
  const persons = arr(m.persons);
  const K = persons.find((x) => x.id === keepId), X = persons.find((x) => x.id === dropId);
  if (!K) refuse.push(`Person "${keepId}" does not exist`);
  if (!X) refuse.push(`Person "${dropId}" does not exist`);
  if (K && X && K === X) refuse.push('Both ids are the same person');
  if (refuse.length) return { ok: false, refuse, plan, conflicts, model: null };

  const byId = Object.fromEntries(persons.map((x) => [x.id, x]));
  const ancestors = (id, seen = new Set()) => { for (const k of ['father', 'mother']) { const pid = byId[id] && byId[id][k] && byId[id][k].id; if (pid && byId[pid] && !seen.has(pid)) { seen.add(pid); ancestors(pid, seen); } } return seen; };
  if (ancestors(keepId).has(dropId) || ancestors(dropId).has(keepId)) refuse.push(`${dropId} and ${keepId} are ancestor and descendant of each other – they cannot be the same person`);
  if (arr(m.marriages).some((e) => arr(e.partners).includes(keepId) && arr(e.partners).includes(dropId))) refuse.push('The two are recorded as partners of each other');
  if (K.sex && X.sex && K.sex !== X.sex) refuse.push(`Different sex recorded (${keepId}: ${K.sex}, ${dropId}: ${X.sex})`);
  if (typeof K.living === 'boolean' && typeof X.living === 'boolean' && K.living !== X.living) refuse.push(`One is recorded as living, the other as deceased – settle that first`);
  for (const k of ['father', 'mother']) if (K[k] && X[k] && K[k].id !== X[k].id) conflicts.push(`Different ${k}: ${keepId} has ${K[k].id}, ${dropId} has ${X[k].id}. ${keepId}'s link stays; the other is kept as a fact. If those two are also the same person, merge them next.`);
  if (refuse.length) return { ok: false, refuse, plan, conflicts, model: null };

  const from = `record ${dropId}, merged ${today()}`;
  K.facts = arr(K.facts);
  const addFact = (f, why) => { if (!K.facts.some((g) => same(g, f))) { K.facts.push(f); plan.push(why); } };
  const title = (k) => k.charAt(0).toUpperCase() + k.slice(1);

  // name
  const kn = K.name || {}, xn = X.name || {};
  if (xn.display && xn.display !== kn.display) {
    addFact({ type: 'Also recorded as', value: xn.display, status: X.status, citation: `Name in ${from}` }, `name "${xn.display}" kept as a fact "Also recorded as"`);
    kn.variants = [...new Set([...arr(kn.variants), ...arr(xn.variants)])];
  } else if (arr(xn.variants).length) kn.variants = [...new Set([...arr(kn.variants), ...xn.variants])];
  if (!arr(kn.variants).length) delete kn.variants;
  for (const f of ['given', 'surname', 'birthName']) if (!kn[f] && xn[f]) { kn[f] = xn[f]; plan.push(`name.${f} taken from ${dropId}`); }
  if (xn.uncertain && !kn.uncertain) kn.uncertain = true;
  K.name = kn;

  // simple fields
  if (!K.sex && X.sex) { K.sex = X.sex; plan.push(`sex taken from ${dropId}`); }
  if (K.living === null || K.living === undefined) { if (typeof X.living === 'boolean') plan.push(`living: ${X.living} taken from ${dropId}`); K.living = X.living === undefined ? null : X.living; }
  const lin = [...new Set([...arr(K.lineages), ...arr(X.lineages)])];
  if (lin.length !== arr(K.lineages).length) plan.push(`lineages now: ${lin.join(', ')}`);
  K.lineages = lin;
  if (K.status !== X.status) conflicts.push(`Status of the person differs (${keepId}: ${K.status}, ${dropId}: ${X.status}). Kept: ${K.status}.`);
  if (K.role === 'context' && X.role !== 'context') { if (X.role) K.role = X.role; else delete K.role; conflicts.push(`${keepId} was a context person and now becomes part of the family through ${dropId} – make sure the descent is documented.`); }
  else if (X.role === 'context' && K.role !== 'context') conflicts.push(`${dropId} was a context person and is merged into the family – make sure the descent is documented.`);

  // primary facts
  for (const k of D.PRIMARY_FACTS) {
    if (!X[k]) continue;
    if (!K[k]) { K[k] = X[k]; plan.push(`${k} taken from ${dropId}`); }
    else if (!same(K[k], X[k])) { addFact({ type: `${title(k)} (from ${from})`, ...X[k] }, `${k} differs – ${dropId}'s version kept beside it as a fact`); conflicts.push(`${title(k)} differs: "${K[k].value}" (${K[k].status}) and "${X[k].value}" (${X[k].status}). Both are kept.`); }
  }
  for (const f of arr(X.facts)) addFact(f, `fact "${f.type}" taken from ${dropId}`);
  // parent links
  for (const k of ['father', 'mother']) {
    if (!X[k]) continue;
    if (!K[k]) { K[k] = X[k]; plan.push(`${k} link (${X[k].id}) taken from ${dropId}`); }
    else if (!same(K[k], X[k])) {
      const par = byId[X[k].id];
      const { id, ...rest } = X[k];
      addFact({ type: `${title(k)} link (from ${from})`, value: `${par && par.name ? par.name.display : id} [${id}]`, ...rest }, `${k} link of ${dropId} kept as a fact`);
    }
  }
  // inputs and history
  const inputIds = [...new Set([...arr(K.inputIds), ...arr(X.inputIds), ...(X.inputId ? [X.inputId] : [])])].filter((i) => i !== K.inputId);
  if (!K.inputId && inputIds.length) K.inputId = inputIds.shift();
  if (inputIds.length) K.inputIds = inputIds;
  K.mergedFrom = [...new Set([...arr(K.mergedFrom), ...arr(X.mergedFrom), dropId])];
  // anything else the dropped record carries
  const known = ['id', 'name', 'sex', 'lineages', 'role', 'living', 'status', 'facts', 'father', 'mother', 'inputId', 'inputIds', 'mergedFrom', ...D.PRIMARY_FACTS];
  for (const [k, v] of Object.entries(X)) {
    if (known.includes(k)) continue;
    if (K[k] === undefined) { K[k] = v; plan.push(`field "${k}" taken from ${dropId}`); }
    else if (!same(K[k], v)) conflicts.push(`Field "${k}" differs; ${keepId}'s value was kept, ${dropId}'s was: ${JSON.stringify(v)}`);
  }
  if (!K.facts.length) delete K.facts;

  // rewire references
  let n = 0;
  const swap = (id) => (id === dropId ? (n++, keepId) : id);
  for (const x of persons) for (const k of ['father', 'mother']) if (x[k]) x[k].id = swap(x[k].id);
  if (n) plan.push(`${n} parent link(s) of children now point to ${keepId}`);
  n = 0;
  for (const e of arr(m.marriages)) {
    e.partners = arr(e.partners).map(swap);
    if (e.order && dropId in e.order) { if (!(keepId in e.order)) e.order[keepId] = e.order[dropId]; delete e.order[dropId]; }
  }
  if (n) plan.push(`${n} marriage/partnership entr${n === 1 ? 'y' : 'ies'} now name ${keepId}`);
  const pairs = {};
  for (const e of arr(m.marriages)) { const key = [...arr(e.partners)].sort().join('|'); (pairs[key] = pairs[key] || []).push(e.id); }
  for (const idsOfPair of Object.values(pairs)) if (idsOfPair.length > 1 && idsOfPair.some((id) => arr(m.marriages).find((e) => e.id === id).partners.includes(keepId))) conflicts.push(`The same couple now has ${idsOfPair.length} entries (${idsOfPair.join(', ')}). Both are kept – combine them by hand if they describe one marriage.`);
  n = 0;
  for (const b of arr(m.relationships)) b.persons = [...new Set(arr(b.persons).map(swap))];
  for (const c of arr(m.candidates)) {
    c.for = [...new Set(arr(c.for).map(swap))];
    const seen = new Set();
    c.persons = arr(c.persons).map((x) => ({ ...x, id: swap(x.id) })).filter((x) => !seen.has(x.id) && seen.add(x.id));
    if (c.for.some((id) => c.persons.some((x) => x.id === id))) conflicts.push(`Candidates ${c.id}: ${keepId} is now both the person sought for and a candidate – review the entry.`);
  }
  for (const q of arr(m.questions)) q.persons = [...new Set(arr(q.persons).map(swap))];
  for (const h of arr(m.hints)) if (h.person) h.person = swap(h.person);
  if (n) plan.push(`${n} reference(s) in relationships, candidates, questions and hints now point to ${keepId}`);
  for (const b of arr(m.relationships)) if (arr(b.persons).length < 2) conflicts.push(`Relationship ${b.id} now names only one person – remove it by hand if it is no longer needed.`);
  if (m.meta && m.meta.root === dropId) { m.meta.root = keepId; plan.push(`meta.root now points to ${keepId}`); }
  if (K.father && K.mother && K.father.id === K.mother.id) refuse.push('After the merge father and mother would be the same person');

  m.persons = persons.filter((x) => x !== X);
  if (m.meta) m.meta.updated = today();
  plan.push(`record ${dropId} removed; ${keepId}.mergedFrom remembers the old id`);

  // The merged model must not have errors the original did not have.
  const before = new Set(check(original).errors);
  const fresh = check(m).errors.filter((e) => !before.has(e));
  for (const e of fresh) refuse.push('The merge would cause: ' + e);
  return { ok: !refuse.length, refuse, plan, conflicts, model: refuse.length ? null : m };
}

// ---- import another model -------------------------------------------------------
// Adds the records of another kintree model without touching existing ones. Every imported id gets a prefix,
// so nothing can collide; the imported people stay unlinked until matching persons are merged one by one.
function importModel(original, other, prefixArg) {
  const m = clone(original);
  const refuse = [], plan = [], hints = [];
  if (!other || typeof other !== 'object' || !Array.isArray(other.persons)) return { ok: false, refuse: ['The file is not a kintree model (no persons list)'], plan, hints, model: null };
  const used = new Set();
  for (const k of ['persons', 'marriages', 'relationships', 'candidates', 'questions', 'hints', 'sources']) for (const x of arr(m[k])) if (x && x.id) used.add(x.id);
  let prefix = String(prefixArg || 'imp').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'imp';
  const clash = (pre) => ['persons', 'marriages', 'relationships', 'candidates', 'questions', 'hints', 'sources'].some((k) => arr(other[k]).some((x) => x && used.has(`${pre}-${x.id}`)));
  if (clash(prefix)) { let i = 2; while (clash(`${prefix}${i}`)) i++; prefix = `${prefix}${i}`; }
  const id = (x) => `${prefix}-${x}`;
  const title = (other.meta && other.meta.title) || 'another model';

  // statuses the imported facts use but this project does not know
  const have = new Set(D.statusList(m).map((s) => s.id));
  const theirs = D.statusList(other);
  const usedStatus = new Set();
  JSON.stringify(other, (k, v) => { if (k === 'status' && typeof v === 'string') usedStatus.add(v); return v; });
  for (const s of theirs) if (!s.flag && usedStatus.has(s.id) && !have.has(s.id)) {
    if (!Array.isArray(m.statuses) || !m.statuses.length) m.statuses = D.statusList(m);
    m.statuses.push(s); have.add(s.id); plan.push(`status "${s.id}" added to this project's vocabulary`);
  }
  // lineages: same id keeps its meaning only if the name matches; otherwise the imported one gets the prefix
  m.lineages = arr(m.lineages);
  const lineageMap = {};
  for (const l of arr(other.lineages)) {
    if (!l || !l.id) continue;
    const mine = m.lineages.find((x) => x.id === l.id);
    if (mine && mine.name === l.name) lineageMap[l.id] = l.id;
    else if (!mine) { m.lineages.push({ id: l.id, name: l.name }); lineageMap[l.id] = l.id; plan.push(`lineage "${l.id}" added`); }
    else { m.lineages.push({ id: id(l.id), name: l.name }); lineageMap[l.id] = id(l.id); plan.push(`lineage "${l.id}" imported as "${id(l.id)}" (this project uses that id for "${mine.name}")`); }
  }
  const lin = (x) => (x && lineageMap[x] ? lineageMap[x] : null);

  const theirIds = new Set(arr(other.persons).map((x) => x && x.id));
  const ref = (x) => (theirIds.has(x) ? id(x) : null);
  for (const k of ['persons', 'marriages', 'relationships', 'candidates', 'questions', 'hints', 'sources']) m[k] = arr(m[k]);
  for (const x of arr(other.persons)) {
    if (!x || !x.id) continue;
    const y = clone(x);
    y.id = id(x.id);
    y.lineages = arr(x.lineages).map(lin).filter(Boolean);
    if (y.role !== 'context') delete y.role; // relation to this project's root is derived once the trees are joined
    for (const k of ['father', 'mother']) if (y[k]) { const r = ref(y[k].id); if (r) y[k].id = r; else delete y[k]; }
    if (y.mergedFrom) y.mergedFrom = arr(y.mergedFrom).map(id);
    y.importedFrom = title;
    m.persons.push(y);
  }
  for (const e of arr(other.marriages)) { const y = clone(e); y.id = id(e.id); y.partners = arr(e.partners).map(ref); y.order = Object.fromEntries(Object.entries(e.order || {}).map(([k, v]) => [id(k), v])); if (y.partners.every(Boolean)) m.marriages.push(y); }
  for (const b of arr(other.relationships)) { const y = clone(b); y.id = id(b.id); y.persons = arr(b.persons).map(ref).filter(Boolean); if (y.persons.length > 1) m.relationships.push(y); }
  for (const c of arr(other.candidates)) { const y = clone(c); y.id = id(c.id); y.for = arr(c.for).map(ref).filter(Boolean); y.persons = arr(c.persons).filter((x) => ref(x.id)).map((x) => ({ ...x, id: id(x.id) })); m.candidates.push(y); }
  for (const q of arr(other.questions)) { const y = clone(q); y.id = id(q.id); y.lineage = lin(q.lineage); y.persons = arr(q.persons).map(ref).filter(Boolean); y.origin = [q.origin, `imported from "${title}"`].filter(Boolean).join('; '); m.questions.push(y); }
  for (const h of arr(other.hints)) { const y = clone(h); y.id = id(h.id); y.lineage = lin(h.lineage); y.person = h.person ? ref(h.person) : null; m.hints.push(y); }
  for (const s of arr(other.sources)) { if (!s || !s.id) continue; const y = clone(s); y.id = id(s.id); m.sources.push(y); }
  plan.push(`${arr(other.persons).length} persons, ${arr(other.marriages).length} marriages, ${arr(other.questions).length} questions, ${arr(other.hints).length} hints and ${arr(other.sources).length} sources imported with the id prefix "${prefix}-"`);
  if (arr(other.sections).length) plan.push(`${other.sections.length} section(s) of notes files were NOT imported – copy the notes files yourself if you want them`);
  if (m.meta) m.meta.updated = today();

  // Possible matches are only hints for a person to decide – nothing is merged here.
  const key = (x) => String((x.name && x.name.display) || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const year = (x) => (x.birth ? D.yearOf(x.birth.value) : null);
  for (const x of arr(other.persons)) for (const mine of arr(original.persons)) {
    if (!x || !mine || !key(x) || key(x) !== key(mine)) continue;
    const a = year(x), b = year(mine);
    if (a !== null && b !== null && Math.abs(a - b) > 2) continue;
    hints.push(`${id(x.id)} and ${mine.id} have the same name${a !== null && b !== null ? ` and birth years ${a} / ${b}` : ' (birth year missing on at least one)'}`);
  }
  const before = new Set(check(original).errors);
  for (const e of check(m).errors.filter((x) => !before.has(x))) refuse.push('The import would cause: ' + e);
  return { ok: !refuse.length, refuse, plan, hints, model: refuse.length ? null : m, prefix };
}

// ---- init --------------------------------------------------------------------
// Creates data/kintree.json from a template. Never overwrites anything that exists.
function init(p, opts) {
  if (fs.existsSync(p.model)) {
    return { ok: false, message: `A data model already exists: ${p.model}\nNothing was changed. kintree init never overwrites existing data.` };
  }
  const created = [];
  const skipped = [];
  const m = JSON.parse(fs.readFileSync(path.join(TEMPLATES, opts.empty ? 'empty.json' : path.join('sample', 'kintree.json')), 'utf8'));
  m.meta = m.meta || {};
  if (opts.title) m.meta.title = String(opts.title);
  m.meta.updated = today();
  if (!Array.isArray(m.statuses) || !m.statuses.length) m.statuses = D.DEFAULT_STATUSES.map((s) => ({ ...s }));
  fs.mkdirSync(p.data, { recursive: true });
  if (!opts.empty) {
    const from = path.join(TEMPLATES, 'sample', 'notes');
    const to = path.join(p.data, 'notes');
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from).sort()) {
      const target = path.join(to, name);
      try { fs.writeFileSync(target, fs.readFileSync(from + path.sep + name), { flag: 'wx' }); created.push(target); } catch (e) {
        if (e.code === 'EEXIST') skipped.push(target); else throw e;
      }
    }
    m.meta.notesState = notesState(syncSections(m, p));
  }
  // Ordered like the documentation: meta first, statuses second.
  const { meta, statuses, ...rest } = m;
  try {
    fs.writeFileSync(p.model, JSON.stringify({ meta, statuses, ...rest }, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') return { ok: false, message: `A data model already exists: ${p.model}\nNothing was overwritten.` };
    throw e;
  }
  created.push(p.model);
  return { ok: true, created, skipped, model: m };
}

const summary = (m) => `${(m.persons || []).length} persons, ${(m.marriages || []).length} marriages, ${(m.questions || []).length} questions, ${(m.hints || []).length} hints`;

function main() {
  const a = parseArgs(process.argv.slice(2));
  const command = a._[0];
  const p = paths(a.project);
  if (!command || a.help) {
    console.log('Usage: node kintree.js <init|check|backup|inputs|questions|sections|merge|import> [--project <dir>]\n  init [--empty] [--title <text>]\n  inputs|questions [--all]\n  sections [--write]\n  merge <keep-id> <drop-id> [--write]\n  import <other kintree.json> [--prefix <text>] [--write]');
    return;
  }
  if (command === 'init') {
    const r = init(p, { empty: !!a.empty, title: a.title });
    if (!r.ok) { console.error(r.message); process.exit(3); }
    for (const f of r.created) console.log('created  ' + f);
    for (const f of r.skipped) console.log('kept     ' + f + ' (already existed)');
    console.log(`${a.empty ? 'Empty model' : 'Sample family (invented)'}: ${summary(r.model)}`);
    console.log('This folder now holds family data. Do not commit or publish data/ if it contains real people.');
    return;
  }
  if (!fs.existsSync(p.model)) {
    console.error(`No data model found: ${p.model}\nGive the project folder with --project, or create one with: node kintree.js init`);
    process.exit(2);
  }
  const m = readModel(p);
  if (command === 'check') {
    const r = check(m);
    for (const n of r.notes) console.log('NOTE     ' + n);
    for (const w of r.warnings) console.log('WARNING  ' + w);
    for (const e of r.errors) console.log('ERROR    ' + e);
    console.log(`${summary(m)} – ${r.errors.length} errors, ${r.warnings.length} warnings`);
    process.exit(r.errors.length ? 1 : 0);
  } else if (command === 'backup') {
    console.log('Backup: ' + backup(p));
  } else if (command === 'inputs') {
    const done = mergedIds(m);
    const all = readInputs(p);
    const fresh = all.filter((e) => !done.has(e.id));
    console.log(JSON.stringify({ total: all.length, new: fresh.length, inputs: a.all ? all : fresh }, null, 2));
  } else if (command === 'questions') {
    const done = mergedIds(m);
    const fresh = readInputs(p).filter((e) => e.type === 'answer' && !done.has(e.id));
    for (const q of m.questions || []) {
      if (!a.all && q.status === 'answered') continue;
      const waiting = fresh.filter((e) => e.question === q.id).length;
      console.log(`[${q.id}] (${q.lineage || 'general'}, ${q.status}${waiting ? `, ${waiting} new answer(s) from the web view` : ''}) ${q.text}`);
      if (q.reason) console.log(`      Why: ${q.reason}`);
    }
  } else if (command === 'sections') {
    const r = syncSections(m, p);
    if (a.write) {
      const target = backup(p);
      m.meta = m.meta || {};
      m.meta.notesState = notesState(r);
      writeModel(p, m);
      console.log('Backup: ' + target);
    }
    console.log(JSON.stringify(r, null, 2));
    if (!a.write && (r.changed.length || Object.values(r.files).some((d) => d.changed))) console.log('Nothing written. Use --write to update the section texts and remember the state of the notes files.');
  } else if (command === 'merge' || command === 'import') {
    let r;
    if (command === 'merge') {
      if (a._.length !== 3) { console.error('Usage: node kintree.js merge <keep-id> <drop-id> [--project <dir>] [--write]'); process.exit(2); }
      r = mergePersons(m, a._[1], a._[2]);
    } else {
      if (a._.length !== 2) { console.error('Usage: node kintree.js import <other kintree.json> [--project <dir>] [--prefix <text>] [--write]'); process.exit(2); }
      const file = path.resolve(a._[1]);
      if (file === p.model) { console.error('That is this project\'s own model.'); process.exit(2); }
      let other;
      try { other = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error(`Cannot read ${file}: ${e.message}`); process.exit(2); }
      r = importModel(m, other, a.prefix);
    }
    for (const t of r.plan) console.log('PLAN      ' + t);
    for (const t of r.conflicts || []) console.log('CONFLICT  ' + t);
    for (const t of r.hints || []) console.log('POSSIBLE MATCH  ' + t + ' – check with the user, then merge if they are the same person');
    for (const t of r.refuse) console.log('REFUSED   ' + t);
    if (!r.ok) { console.log('Nothing written.'); process.exit(1); }
    if (!a.write) { console.log(`Nothing written. This was a preview: ${summary(m)} -> ${summary(r.model)}. Run again with --write once the user has confirmed.`); return; }
    const target = backup(p);
    writeModel(p, r.model);
    console.log('Backup: ' + target);
    console.log(`Written: ${summary(r.model)}`);
  } else {
    console.error('Unknown command: ' + command);
    process.exit(2);
  }
}

module.exports = { check, init, mergePersons, importModel, lifeInfo, syncSections, sectionText, fileHash, mergedIds, readInputs, paths, notesFiles, safeRelative };
if (require.main === module) main();
