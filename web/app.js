// kintree view. All data is inserted as text only (textContent / text nodes) – never as HTML.
'use strict';
(() => {
  const LEGACY_ROLES = { ancestor: 'ancestor', spouse: 'further marriage of an ancestor', collateral: 'collateral line' };
  const CONTEXT_LABEL = 'context – no documented descent';
  const TABS = [['tree', 'Tree'], ['questions', 'Open questions'], ['persons', 'Persons'], ['hints', 'Hints'], ['research', 'Research notes']];
  const MODES = [['family', 'Family'], ['ancestors', 'Ancestors'], ['descendants', 'Descendants']];
  const PRIMARY = [['birth', 'Birth'], ['death', 'Death'], ['occupation', 'Occupation'], ['alias', 'Also known as'], ['residence', 'Residence']];
  const COLORS = ['green', 'blue', 'amber', 'grey', 'purple', 'orange', 'teal', 'rose'];
  const LINES = ['solid', 'dashed', 'dotted'];
  const RELATIONS = [['child', 'Child'], ['parent', 'Parent'], ['partner', 'Partner'], ['sibling', 'Sibling']];
  const UNCERTAIN = 'uncertain';
  const CW = 216, CH = 80, GAP = 64, ROW = 96, TOP = 30;
  const LANE = 19; // lines to children run nearer to the parent than the lines between an ancestor and their parents
  const NOW = new Date().getFullYear();
  const PRESUMED_DEAD_AGE = 110, ADULT_AGE = 18, MIN_PARENT_AGE = 12;
  const DESCENDANT_DEPTH = 2; // generations of descendants open by default
  const SIBLING_MAX = 6; // siblings shown before "more"
  const SMALL_FAMILY = 40; // up to this many people every side branch is open by default
  const SIDE = [['none', 'Off'], ['siblings', 'Siblings'], ['all', 'All']];
  const PENDING_NOTE = 'suggested – not merged yet';
  const MORE = '~more';

  const recall = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* does not matter */ } };

  const Z = {
    model: null, inputs: [], tab: 'tree', selected: null, lineages: new Set(), statuses: new Set(), search: '',
    onlyOpen: true, view: { x: 20, y: 10, k: 1 }, fitted: false, drafts: {},
    focus: null, mode: 'family', open: {}, privacy: recall('kintree.privacy') === 'on',
    side: ['none', 'siblings', 'all'].includes(recall('kintree.side')) ? recall('kintree.side') : null,
  };
  let P = {}; // persons by id (ids merged into another record lead to that record)
  let S = {}; // status definitions by id (from the model)
  let statusOrder = []; // ids of real statuses, in the order of the model
  let flag = null; // definition of the "uncertain" marker
  let lineages = []; // [{id, name}]
  let merged = new Set();
  let KIDS = {}, WED = {}, REL = {}, BIRTH_BOUND = {};

  // ---------- small helpers ----------
  const $ = (id) => document.getElementById(id);
  function el(tag, attr, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attr || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'on') for (const [n, f] of Object.entries(v)) e.addEventListener(n, f);
      else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      e.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return e;
  }
  const clear = (e) => { while (e.firstChild) e.removeChild(e.firstChild); };
  const list = (x) => (Array.isArray(x) ? x : []);

  let toastTimer = null;
  function toast(text, error) {
    const m = $('toast');
    m.textContent = text;
    m.className = 'toast' + (error ? ' error' : '');
    m.setAttribute('role', error ? 'alert' : 'status');
    m.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { m.hidden = true; }, (error ? 6000 : 2500) + String(text).length * 45); // time to read it
  }
  function timeText(iso) {
    const d = new Date(iso);
    return isNaN(d) ? String(iso || '') : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  // ---------- statuses (data-driven) ----------
  // Class names are built only from the fixed palette and line lists, never from model text.
  function look(def) {
    const d = def || {};
    return 'c-' + (COLORS.includes(d.color) ? d.color : 'grey') + ' l-' + (LINES.includes(d.line) ? d.line : 'solid') + (d.strong ? ' strong' : '');
  }
  const statusDef = (id) => (id === UNCERTAIN ? flag : S[id]);
  const statusLabel = (id) => { if (id === null || id === undefined) return 'suggested'; const d = statusDef(id); return (d && d.label) || String(id); };
  const badge = (id, text) => el('span', { class: 'badge ' + look(statusDef(id)) }, text || statusLabel(id));
  const mark = (kind, text) => el('span', { class: 'badge b-' + kind }, text);
  const lineageName = (id) => { const l = lineages.find((x) => x.id === id); return l ? l.name || l.id : null; };

  // ---------- data ----------
  // One request to the server. Says in plain words what went wrong: the server stopped, or (LAN mode) the key ran out.
  async function ask(route, options) {
    let r;
    try { r = await fetch(route, options); } catch { throw new Error('The family tree on the computer is not answering – the view may have been stopped there. Start it again (/kintree:view) and try once more.'); }
    if (r.status === 401) throw new Error('This device has no access any more. Open the full link with the key again – it is shown on the computer the tree runs on.');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || r.statusText || 'Error ' + r.status);
    return d;
  }
  async function load(quiet) {
    try {
      const d = await ask('/api/data', { cache: 'no-store' });
      const m = d.model || {};
      m.meta = m.meta || {};
      for (const k of ['persons', 'marriages', 'relationships', 'candidates', 'questions', 'hints', 'sections', 'sources', 'statuses', 'lineages']) m[k] = list(m[k]);
      m.persons = m.persons.filter((p) => p && typeof p.id === 'string');
      for (const p of m.persons) if (!p.name || typeof p.name !== 'object') p.name = { display: p.id };
      m.marriages = m.marriages.filter((e) => e && list(e.partners).length === 2);
      Z.model = m;
      Z.inputs = list(d.inputs);
      // Link to the plugin's project page (from the plugin manifest).
      const about = d.about || {}, link = $('about');
      if (typeof about.repository === 'string' && about.repository.startsWith('https://')) {
        link.href = about.repository;
        link.textContent = 'GitHub';
        link.title = `${about.name || 'kintree'}${about.version ? ' ' + about.version : ''} – source code, documentation and issues on GitHub`;
        link.hidden = false;
      } else link.hidden = true;
      P = {};
      for (const p of m.persons) for (const old of list(p.mergedFrom)) P[old] = p;
      for (const p of m.persons) P[p.id] = p;
      S = {}; statusOrder = []; flag = { id: UNCERTAIN, label: 'uncertain (?)', description: 'Reading uncertain.', color: 'orange', line: 'dashed' };
      for (const s of m.statuses) {
        if (!s || typeof s.id !== 'string') continue;
        if (s.flag) { if (s.id === UNCERTAIN) flag = { ...flag, ...s }; continue; }
        S[s.id] = s; statusOrder.push(s.id);
      }
      lineages = m.lineages.filter((l) => l && typeof l.id === 'string');
      merged = new Set();
      for (const q of m.questions) for (const a of q.answers || []) if (a.inputId) merged.add(a.inputId);
      for (const h of m.hints) if (h.inputId) merged.add(h.inputId);
      for (const p of m.persons) { if (p.inputId) merged.add(p.inputId); for (const i of list(p.inputIds)) merged.add(i); }
      for (const p of m.persons) for (const i of [p.inputId, ...list(p.inputIds)]) if (i && !P['~' + i]) P['~' + i] = p; // people made from a suggestion keep answering to it
      addPending(m);
      KIDS = {}; WED = {}; BIRTH_BOUND = {};
      for (const p of m.persons) for (const k of ['father', 'mother']) if (p[k] && P[p[k].id]) (KIDS[P[p[k].id].id] = KIDS[P[p[k].id].id] || []).push(p);
      for (const e of m.marriages) for (const pid of e.partners) if (P[pid]) (WED[P[pid].id] = WED[P[pid].id] || []).push(e);
      computeRelations();
      if (Z.selected && !P[Z.selected] && !candidateEntry(Z.selected)) Z.selected = null;
      if (Z.focus && !P[Z.focus]) Z.focus = null;
      document.title = m.meta.title || 'Family tree';
      $('title').textContent = m.meta.title || 'Family tree';
      drawAll();
      if (!quiet) toast('Data loaded');
    } catch (e) {
      if (Z.model) { toast('The data could not be reloaded – you still see the last state. ' + e.message, true); return; }
      // nothing to show yet: say so on the page, where it stays, with a way to try again
      const f = $('area');
      clear(f);
      f.append(el('div', { class: 'state', role: 'alert' }, el('h2', {}, 'The family tree could not be loaded'), el('p', {}, e.message),
        el('p', {}, el('button', { type: 'button', class: 'primary', on: { click: () => load(true) } }, 'Try again'))));
    }
  }
  // Relatives suggested in the view are shown at once, as clearly marked cards, before Claude has put them
  // into the model. This is a preview in the browser only; nothing is written anywhere.
  function addPending(m) {
    for (const e of Z.inputs) {
      if (!e || e.type !== 'relative' || merged.has(e.id) || !e.person || !P[e.person]) continue;
      const x = P[e.person], n = e.name || {}, id = '~' + e.id;
      const link = (to) => ({ id: to, status: null, citation: PENDING_NOTE });
      const q = { id, pending: e, status: null, lineages: [], sex: e.sex === 'm' || e.sex === 'f' ? e.sex : null, living: e.living === true ? true : e.living === false ? false : null,
        name: { display: [n.given, n.surname].filter(Boolean).join(' ') || '(no name)', given: String(n.given || ''), surname: String(n.surname || ''), birthName: String(n.birthName || '') } };
      for (const [k, v] of [['birth', e.birth], ['death', e.death]]) if (v && (v.date || v.place)) q[k] = { value: String(v.date || '?'), place: v.place ? String(v.place) : undefined, status: null, citation: PENDING_NOTE };
      if (e.relation === 'child') {
        const o = e.otherParent && P[e.otherParent] ? P[e.otherParent] : null;
        const role = x.sex === 'f' ? 'mother' : x.sex === 'm' ? 'father' : o && o.sex === 'm' ? 'mother' : 'father';
        q[role] = link(x.id);
        if (o && o.id !== x.id) q[role === 'father' ? 'mother' : 'father'] = link(o.id);
      } else if (e.relation === 'sibling') {
        const roles = e.shared === 'father' || e.shared === 'mother' ? [e.shared] : ['father', 'mother'];
        for (const r of roles) if (x[r] && P[x[r].id]) q[r] = link(P[x[r].id].id);
        if (!q.father && !q.mother) m.relationships.push({ id: '~r' + e.id, type: 'siblings', persons: [x.id, id], status: null, citation: PENDING_NOTE });
      } else if (e.relation === 'partner') {
        m.marriages.push({ id: '~m' + e.id, partners: [x.id, id], type: e.union === 'marriage' ? 'marriage' : 'partnership', status: null, citation: PENDING_NOTE });
      } else if (e.relation === 'parent') {
        const role = q.sex === 'f' ? 'mother' : q.sex === 'm' ? 'father' : !x.father ? 'father' : 'mother';
        if (x[role]) continue; // that parent is already recorded: Claude has to ask, nothing is previewed
        x[role] = link(id);
      } else continue;
      m.persons.push(q);
      P[id] = q;
    }
  }
  async function post(route, data) {
    return ask(route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  }

  // ---------- queries on the model ----------
  const candidateEntry = (id) => Z.model.candidates.find((c) => c.id === id);
  const parentId = (p, k) => (p[k] && P[p[k].id] ? P[p[k].id].id : null);
  const childrenOf = (id) => KIDS[id] || [];
  const marriagesOf = (id) => (WED[id] || []).slice().sort((a, b) => ((a.order || {})[id] || 0) - ((b.order || {})[id] || 0));
  const otherPartner = (e, id) => { const o = e.partners.find((x) => P[x] && P[x].id !== id); return o ? P[o].id : null; };
  const yearOf = (text) => { const m = String(text === null || text === undefined ? '' : text).match(/[0-9]{4}/g); if (!m) return null; const y = Number(m[m.length - 1]); return y >= 1000 && y <= NOW + 1 ? y : null; };
  const birthYear = (p) => (p.birth ? yearOf(p.birth.value) : null);
  const byBirth = (a, b) => (birthYear(a) === null ? 9999 : birthYear(a)) - (birthYear(b) === null ? 9999 : birthYear(b));

  // Partners of a person: recorded marriages and partnerships first, then other parents of their children.
  function partnersOf(id) {
    const out = [];
    for (const e of marriagesOf(id)) { const o = otherPartner(e, id); if (o && !out.some((x) => x.id === o)) out.push({ id: o, marriage: e }); }
    for (const c of childrenOf(id)) for (const k of ['father', 'mother']) { const o = parentId(c, k); if (o && o !== id && !out.some((x) => x.id === o)) out.push({ id: o, marriage: null }); }
    return out;
  }
  // Children grouped by the other parent. Group 0 holds children whose other parent is not known.
  function familyGroups(id) {
    const groups = [{ partner: null, marriage: null, kids: [] }, ...partnersOf(id).map((x) => ({ partner: x.id, marriage: x.marriage, kids: [] }))];
    for (const c of childrenOf(id)) {
      const o = ['father', 'mother'].map((k) => parentId(c, k)).find((x) => x && x !== id);
      (groups.find((g) => g.partner === (o || null)) || groups[0]).kids.push(c);
    }
    for (const g of groups) g.kids.sort(byBirth);
    return groups;
  }
  function siblingsOf(id) {
    const p = P[id], out = new Map();
    const pf = parentId(p, 'father'), pm = parentId(p, 'mother');
    for (const q of Z.model.persons) {
      if (q.id === id) continue;
      const qf = parentId(q, 'father'), qm = parentId(q, 'mother');
      const f = pf && pf === qf, m = pm && pm === qm;
      if (f || m) out.set(q.id, { person: q, kind: f && m ? 'full' : pf && pm && qf && qm ? 'half' : 'one', via: q[f ? 'father' : 'mother'].status });
    }
    for (const b of Z.model.relationships) {
      if (b.type === 'siblings' && list(b.persons).some((x) => P[x] && P[x].id === id)) for (const o of b.persons) if (P[o] && P[o].id !== id && !out.has(P[o].id)) out.set(P[o].id, { person: P[o], kind: 'stated', rel: b });
    }
    return [...out.values()].sort((a, b) => byBirth(a.person, b.person));
  }
  const questionsOf = (id) => Z.model.questions.filter((q) => list(q.persons).some((x) => P[x] && P[x].id === id));
  const fresh = (e) => !merged.has(e.id);
  const about = (e, pid) => pid === undefined || (e.person && P[e.person] ? P[e.person].id : null) === pid;
  const newAnswers = (qid) => Z.inputs.filter((e) => e.type === 'answer' && e.question === qid && fresh(e));
  const newHints = (pid) => Z.inputs.filter((e) => (e.type === 'hint' || e.type === 'relative') && fresh(e) && about(e, pid));
  const modelHints = (pid) => Z.model.hints.filter((h) => h.status !== 'dismissed' && about(h, pid));
  const isOpen = (q) => q.status !== 'answered';
  const candidatesFor = (id) => Z.model.candidates.filter((c) => list(c.for).some((x) => P[x] && P[x].id === id));
  // A candidate entry stands in for a parent only while that parent is not linked.
  function candidateApplies(c, p) {
    if (c.role === 'father' || c.role === 'mother') return !p[c.role];
    return !p.father && !p.mother;
  }
  const unknownParent = (c) => (c.role === 'father' ? 'Father unknown' : c.role === 'mother' ? 'Mother unknown' : 'Parent unknown');
  const parentWord = (c) => (c.role === 'father' ? 'Father' : c.role === 'mother' ? 'Mother' : 'Parent');

  // ---------- living people and privacy ----------
  // living: true / false are taken as given. Unknown counts as living unless the dates show a birth at least
  // PRESUMED_DEAD_AGE years ago (own birth, a death entry, a marriage, or a child).
  function birthBound(id, trail) {
    if (id in BIRTH_BOUND) return BIRTH_BOUND[id];
    if (trail.has(id)) return Infinity;
    trail.add(id);
    let y = Infinity;
    const b = birthYear(P[id]);
    if (b !== null) y = b;
    for (const c of childrenOf(id)) y = Math.min(y, birthBound(c.id, trail) - MIN_PARENT_AGE);
    for (const e of WED[id] || []) { const my = yearOf(e.date); if (my !== null) y = Math.min(y, my - MIN_PARENT_AGE); }
    trail.delete(id);
    return (BIRTH_BOUND[id] = y);
  }
  function lifeState(p) {
    if (p.living === true) return 'living';
    if (p.living === false) return 'deceased';
    return p.death || birthBound(p.id, new Set()) <= NOW - PRESUMED_DEAD_AGE ? 'presumed-deceased' : 'unknown';
  }
  const isLiving = (p) => { const s = lifeState(p); return s === 'living' || s === 'unknown'; };
  const isMinor = (p) => isLiving(p) && birthYear(p) !== null && NOW - birthYear(p) < ADULT_AGE;
  const hidden = (p) => Z.privacy && isLiving(p);
  const fullName = (p) => String(p.name.display || p.id);
  const shownName = (p) => (!hidden(p) ? fullName(p) : isMinor(p) ? 'Living child' : String(p.name.given || 'Living person'));

  function factsOf(p) {
    const out = [];
    for (const [k] of PRIMARY) if (p[k]) out.push(p[k]);
    for (const f of list(p.facts)) out.push(f);
    for (const k of ['father', 'mother']) if (p[k]) out.push(p[k]);
    for (const e of marriagesOf(p.id)) out.push(e);
    return out;
  }
  function statusSet(p) {
    const s = new Set([p.status]);
    if (p.name.uncertain) s.add(UNCERTAIN);
    for (const f of factsOf(p)) { s.add(f.status); if (f.uncertain) s.add(UNCERTAIN); }
    return s;
  }
  function matches(p) {
    if (Z.lineages.size && !list(p.lineages).some((l) => Z.lineages.has(l))) return false;
    if (Z.statuses.size) { const s = statusSet(p); if (![...Z.statuses].some((x) => s.has(x))) return false; }
    return true;
  }
  const MARKS = new RegExp('[' + String.fromCharCode(0x300) + '-' + String.fromCharCode(0x36f) + ']', 'g'); // combining accents
  const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(MARKS, '').split(String.fromCharCode(0xdf)).join('ss');
  function searchHits(p, q) {
    if (!q) return false;
    if (hidden(p)) return norm(shownName(p)).includes(q);
    const n = p.name;
    return norm([n.display, n.given, n.surname, n.birthName, (p.alias || {}).value, ...list(n.variants)].join(' ')).includes(q);
  }
  function lifeLine(p) {
    if (hidden(p)) return '';
    const t = [];
    if (p.birth) t.push('b. ' + p.birth.value + (p.birth.place ? ' ' + p.birth.place : ''));
    if (p.death) t.push('d. ' + p.death.value);
    return t.join(' · ');
  }
  function sideLine(p) {
    if (hidden(p)) return '';
    const t = [];
    if (p.alias) t.push('“' + p.alias.value + '”');
    if (p.occupation) t.push(p.occupation.value);
    else if (p.residence) t.push(p.residence.value);
    return t.join(' · ');
  }
  const bornAs = (p) => (!hidden(p) && p.name.birthName && !fullName(p).includes(p.name.birthName) ? 'born ' + p.name.birthName : '');
  const livingTag = (p) => { const s = lifeState(p); return s === 'living' ? 'living' : s === 'unknown' ? 'living?' : null; };

  // ---------- relation to the root person (derived, never stored) ----------
  function upMap(id, parents) {
    const dist = new Map([[id, 0]]);
    const queue = [id];
    while (queue.length) {
      const x = queue.shift();
      for (const y of parents[x] || []) if (!dist.has(y)) { dist.set(y, dist.get(x) + 1); queue.push(y); }
    }
    return dist;
  }
  const times = (n, word) => (n <= 0 ? word : n === 1 ? 'great-' + word : n + '× great-' + word);
  const ordinal = (n) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
  function kinName(a, b, p, half) {
    const g = (m, f, x) => (p.sex === 'm' ? m : p.sex === 'f' ? f : x);
    if (b === 0) return a === 1 ? g('father', 'mother', 'parent') : times(a - 2, g('grandfather', 'grandmother', 'grandparent'));
    if (a === 0) return b === 1 ? g('son', 'daughter', 'child') : times(b - 2, g('grandson', 'granddaughter', 'grandchild'));
    if (a === 1 && b === 1) return (half ? 'half-' : '') + g('brother', 'sister', 'sibling');
    if (a === 1) return times(b - 2, g('nephew', 'niece', 'niece or nephew'));
    if (b === 1) return times(a - 2, g('uncle', 'aunt', 'aunt or uncle'));
    const degree = Math.min(a, b) - 1, removed = Math.abs(a - b);
    return (degree === 1 ? 'cousin' : ordinal(degree) + ' cousin') + (removed ? ', ' + removed + '× removed' : '');
  }
  function computeRelations() {
    REL = {};
    const root = Z.model.meta.root && P[Z.model.meta.root] ? P[Z.model.meta.root].id : null;
    const parents = {};
    for (const p of Z.model.persons) parents[p.id] = ['father', 'mother'].map((k) => parentId(p, k)).filter(Boolean);
    // People stated to be siblings share a parent we do not know by name.
    for (const b of Z.model.relationships) if (b.type === 'siblings') for (const x of list(b.persons)) if (P[x]) parents[P[x].id].push('~' + b.id);
    const ups = {};
    const up = (id) => ups[id] || (ups[id] = upMap(id, parents));
    const nearest = (x, y) => { let best = null; const my = up(y); for (const [c, a] of up(x)) { const b = my.get(c); if (b !== undefined && (!best || a + b < best.a + best.b)) best = { a, b }; } return best; };
    for (const p of Z.model.persons) {
      if (p.role === 'context') { REL[p.id] = { label: CONTEXT_LABEL, group: 'context' }; continue; }
      if (!root) continue;
      if (p.id === root) { REL[p.id] = { label: 'root person', group: 'ancestors', blood: true }; continue; }
      const r = nearest(root, p.id);
      if (!r) continue;
      const shared = parents[root].filter((x) => parents[p.id].includes(x)).length;
      const half = r.a === 1 && r.b === 1 && shared === 1 && parents[root].length > 1 && parents[p.id].length > 1;
      REL[p.id] = { label: kinName(r.a, r.b, p, half), blood: true, group: r.b === 0 ? 'ancestors' : r.a === r.b ? 'same' : r.a > r.b ? 'older' : 'younger' };
    }
    if (!root) return;
    const loose = () => Z.model.persons.filter((p) => !REL[p.id]);
    for (const p of loose()) {
      const mine = partnersOf(p.id);
      const withRoot = mine.find((x) => x.id === root);
      if (withRoot) { const wed = withRoot.marriage && withRoot.marriage.type !== 'partnership'; REL[p.id] = { label: wed ? (p.sex === 'm' ? 'husband' : p.sex === 'f' ? 'wife' : 'spouse') : 'partner', group: 'same', partner: true }; continue; }
      const kin = mine.map((x) => REL[x.id]).find((r) => r && r.blood);
      if (kin) REL[p.id] = { label: 'partner of a relative (' + kin.label + ')', group: 'inlaw', partner: true };
    }
    const rootPartners = partnersOf(root).map((x) => x.id);
    for (const p of loose()) if (rootPartners.some((x) => nearest(x, p.id))) REL[p.id] = { label: 'relative of the partner', group: 'inlaw' };
  }
  function relationLabel(p) {
    const r = REL[p.id];
    if (r) return r.label;
    return LEGACY_ROLES[p.role] || 'not linked to the root person';
  }
  const relationGroup = (p) => (REL[p.id] ? REL[p.id].group : 'unlinked');

  // ---------- frame ----------
  function drawAll() { const m = focusMark(); drawTabs(); drawFilter(); drawArea(); drawDetail(); drawPrivacy(); refocus(m); }

  // A redraw builds the controls anew. Whoever works with the keyboard stays on the control they were on:
  // it is found again by its first data attribute.
  function focusMark() {
    const a = document.activeElement;
    const box = a && a.closest ? a.closest('#tabs, #filter, #area, #detail') : null;
    const attr = box ? [...a.attributes].find((x) => x.name.startsWith('data-')) : null;
    return attr ? { box: box.id, find: '[' + attr.name + '="' + CSS.escape(attr.value) + '"]' } : null;
  }
  function refocus(m) {
    if (!m || (document.activeElement && document.activeElement !== document.body)) return;
    const t = $(m.box).querySelector(m.find);
    if (t) t.focus({ preventScroll: true });
  }

  function drawPrivacy() {
    const b = $('privacy');
    b.setAttribute('aria-pressed', String(Z.privacy));
    b.textContent = 'Privacy: ' + (Z.privacy ? 'on' : 'off');
  }

  function drawTabs() {
    const n = $('tabs');
    clear(n);
    const open = Z.model.questions.filter(isOpen).length;
    const news = Z.inputs.filter(fresh).length;
    for (const [id, name] of TABS) {
      const b = el('button', { type: 'button', 'data-tab': id, 'aria-current': Z.tab === id ? 'page' : null, on: { click: () => { Z.tab = id; drawAll(); } } }, name);
      if (id === 'questions' && open) b.append(el('span', { class: 'count', title: 'open questions', 'aria-label': open + ' open' }, open));
      if (id === 'hints' && news) b.append(el('span', { class: 'count', title: 'new inputs, not yet merged by Claude', 'aria-label': news + ' new' }, news));
      n.append(b);
    }
  }

  function drawFilter() {
    const f = $('filter');
    clear(f);
    f.hidden = Z.tab === 'research' || Z.tab === 'hints';
    const chip = (set, value, name, def) => {
      const b = el('button', { type: 'button', class: 'chip', 'data-filter': value, 'aria-pressed': String(set.has(value)), on: { click: () => { set.has(value) ? set.delete(value) : set.add(value); drawAll(); } } });
      if (def) b.append(el('span', { class: 'dot ' + look(def) }));
      b.append(name);
      return b;
    };
    if (lineages.length) {
      f.append(el('span', { class: 'group' }, 'Lineage:'));
      for (const l of lineages) f.append(chip(Z.lineages, l.id, l.name || l.id));
    }
    f.append(el('span', { class: 'group' }, 'Status:'));
    for (const k of [...statusOrder, UNCERTAIN]) f.append(chip(Z.statuses, k, statusLabel(k), statusDef(k)));
    if (Z.lineages.size || Z.statuses.size) f.append(el('button', { type: 'button', class: 'chip', 'data-filter-clear': true, on: { click: () => { Z.lineages.clear(); Z.statuses.clear(); drawAll(); } } }, 'Clear filters'));
  }

  function drawArea() {
    const f = $('area');
    const mark = focusMark();
    saveDrafts();
    const scroll = f.scrollTop;
    clear(f);
    f.className = 'area' + (Z.tab === 'tree' ? ' tree' : '');
    f.setAttribute('aria-label', TABS.find(([id]) => id === Z.tab)[1]);
    if (Z.tab === 'tree') drawTree(f);
    else if (Z.tab === 'questions') questionsPage(f);
    else if (Z.tab === 'persons') personsPage(f);
    else if (Z.tab === 'hints') hintsPage(f);
    else researchPage(f);
    f.scrollTop = scroll;
    refocus(mark);
  }

  function select(id, show) {
    if (P[id]) id = P[id].id;
    Z.selected = id;
    if (show && Z.tab === 'tree') { if (Z.view.k < 0.7) Z.view.k = 1; centerOn(id); } // a person someone asked for is shown readable
    for (const c of document.querySelectorAll('.card')) c.classList.toggle('selected', c.dataset.id === id);
    drawDetail();
    showDetail(true);
    $('detail').scrollTop = 0;
    // The panel is where things go on: the keyboard and screen readers follow. Esc leads back to the card.
    const h = $('detail').querySelector('h2');
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }
  // On a narrow screen the panel covers the page; what lies under it is then out of reach of keyboard and screen reader.
  const narrow = matchMedia('(max-width: 900px)');
  function showDetail(on) {
    const d = $('detail');
    if (on !== undefined) d.classList.toggle('open', on);
    const over = d.classList.contains('open') && narrow.matches;
    for (const e of [document.querySelector('header'), $('tabs'), $('filter'), $('area')]) e.inert = over;
  }
  narrow.addEventListener('change', () => showDetail());
  function closeDetail() {
    const d = $('detail'), inside = d.contains(document.activeElement);
    showDetail(false);
    const back = Z.selected && [...$('area').querySelectorAll('[data-id]')].find((c) => c.dataset.id === Z.selected);
    if (inside && back) back.focus({ preventScroll: true });
  }
  // Makes a person the centre of the tree.
  function recentre(id, mode) {
    if (!P[id]) return;
    Z.focus = P[id].id;
    if (mode) Z.mode = mode;
    Z.selected = Z.focus;
    Z.tab = 'tree';
    Z.fitted = false;
    showDetail(false);
    drawAll();
    const c = $('area').querySelector('.card.k-focus');
    if (c) c.focus({ preventScroll: true }); // the new centre is where the keyboard goes on
  }
  const personLink = (id, text) => el('button', { type: 'button', class: 'link', 'data-person': P[id] ? P[id].id : id, on: { click: () => select(id, true) } }, text || (P[id] ? shownName(P[id]) : id));

  // ---------- tree ----------
  // One person is the focus. Ancestors run to the right, descendants to the left; partners sit below the
  // person they belong to, siblings of the focus above it. Any card can become the new focus.
  let nodes = [], links = [], bounds = null, focusNode = null, sideIds = new Set();
  const focusId = () => (Z.focus && P[Z.focus] ? Z.focus : Z.model.meta.root && P[Z.model.meta.root] ? P[Z.model.meta.root].id : null);
  const nodeOpen = (kind, id, depth) => { const o = Z.open[kind + ':' + id]; return o !== undefined ? o : kind === 'a' ? true : depth < DESCENDANT_DEPTH; };
  const linkStatus = (child, parent) => { for (const k of ['father', 'mother']) if (parentId(child, k) === parent) return child[k].status; return null; };
  // Side branches: the siblings of the centre person and of every ancestor, and the families of those
  // siblings. "all" opens both, "siblings" shows the siblings with their families folded, "none" folds
  // everything. Without a choice by the user a small family is shown in full.
  const sideMode = () => Z.side || (Z.model.persons.filter((p) => p.role !== 'context' && !p.pending).length <= SMALL_FAMILY ? 'all' : 'siblings');
  const branchOpen = (id) => { const o = Z.open['b:' + id]; return o !== undefined ? o : sideMode() !== 'none'; };
  const unitOpen = (id, depth, side) => { const o = Z.open['d:' + id]; return o !== undefined ? o : side ? sideMode() === 'all' : depth < DESCENDANT_DEPTH; };
  // The centre person and all their ancestors, whether currently drawn or not.
  function mainLine(fid) {
    const via = new Map([[fid, null]]); // ancestor -> the child through whom the line runs
    const queue = [fid];
    while (queue.length) {
      const x = queue.shift();
      for (const r of ['father', 'mother']) { const y = parentId(P[x], r); if (y && !via.has(y)) { via.set(y, x); queue.push(y); } }
    }
    return via;
  }

  function layoutTree() {
    nodes = []; links = []; sideIds = new Set();
    const fid = focusId();
    const mode = Z.mode;
    const main = mainLine(fid);
    const first = {}; // person id -> first card; later cards for the same person only point to it
    const add = (k) => { if (P[k.id]) { if (first[k.id]) k.repeat = true; else first[k.id] = k; } nodes.push(k); return k; };

    // A unit is a person with their partners below them and the children of each couple to the left.
    // Where lines converge (cousins marrying, two siblings marrying two siblings) a person or a child could
    // come up twice: everyone is laid out once, later occurrences become "same person" cards.
    const walked = new Set(), claimed = new Set();
    const measure = (id, depth, side) => {
      const again = walked.has(id);
      walked.add(id);
      let groups = again ? [{ partner: null, marriage: null, kids: [] }] : familyGroups(id);
      for (const g of groups) g.kids = g.kids.filter((c) => !claimed.has(c.id));
      const n = groups.reduce((s, g) => s + g.kids.length, 0), partners = groups.length - 1;
      const has = side ? n + partners > 0 : n > 0;
      const open = has && unitOpen(id, depth, side);
      if (side && !open) groups = [{ partner: null, marriage: null, kids: [] }]; // a folded side branch hides the partners too
      else for (const g of groups) if (g.partner) walked.add(g.partner);
      if (open) for (const g of groups) for (const c of g.kids) claimed.add(c.id);
      let h = 0;
      for (const g of groups) { g.units = open ? g.kids.map((c) => measure(c.id, depth + 1, side)) : []; g.h = Math.max(ROW, g.units.reduce((s, u) => s + u.h, 0)); h += g.h; }
      if (side) sideIds.add(id);
      return { id, depth, groups, n, partners, has, open, h, again, side };
    };
    let low = 0; // lowest generation a unit reaches while it is placed
    const assign = (u, top, base, make) => {
      let cursor = top, me = null, prev = null;
      const gen = base - u.depth;
      low = Math.min(low, gen);
      for (const g of u.groups) {
        const y = cursor + (g.h - ROW) / 2;
        let k;
        if (g.partner === null) {
          k = u.depth === 0 ? make(y) : add({ id: u.id, gen, kind: 'descendant', y });
          if (u.again) k.repeat = true;
          if (u.has) k.down = { key: 'd:' + u.id, open: u.open, n: u.n, partners: u.side ? u.partners : 0 };
          me = k;
        } else {
          k = add({ id: g.partner, gen, kind: 'partner', y, of: u.id, marriage: g.marriage });
          links.push({ kind: 'pair', from: prev, to: k, marriage: g.marriage });
        }
        prev = k;
        let cc = cursor;
        for (const cu of g.units) {
          const child = assign(cu, cc, base);
          links.push({ kind: 'child', from: k, to: child, status: linkStatus(P[cu.id], g.partner === null ? u.id : g.partner) || linkStatus(P[cu.id], u.id) });
          cc += cu.h;
        }
        cursor += g.h;
      }
      return me;
    };
    // The centre person's own unit is measured first, so that their children belong to them.
    const own = mode !== 'ancestors' ? measure(fid, 0, false) : null;

    // Ancestors (and candidates for an unknown parent). Every block of rows belongs to one family: the
    // father's ancestors, then the children of the couple – the ancestor among them, each sibling with their
    // own unit – then the mother's ancestors. Rows are handed out once, so nothing can overlap.
    let cur = 0;
    const up = (id, gen, status) => {
      const p = P[id];
      const k = add({ id, gen, kind: !p ? 'candidate' : gen === 0 ? 'focus' : 'ancestor', parents: [] });
      if (gen > 0) k.inStatus = status;
      k.reach = gen;
      const found = [];
      let open = false;
      if (p && !k.repeat && mode !== 'descendants') {
        for (const role of ['father', 'mother']) { const pid = parentId(p, role); if (pid) found.push([pid, p[role].status]); }
        for (const c of candidatesFor(id)) if (candidateApplies(c, p)) found.push([c.id, null]);
        if (found.length) { open = nodeOpen('a', id, gen); k.up = { key: 'a:' + id, open, n: found.length }; }
      }
      const before = [], after = [];
      let more = null;
      if (p && !k.repeat && mode === 'family') {
        const sibs = siblingsOf(id).filter((s) => !main.has(s.person.id));
        if (sibs.length) {
          const o = branchOpen(id);
          k.side = { key: 'b:' + id, open: o, n: sibs.length };
          if (o) {
            const capped = sibs.length > SIBLING_MAX + 1, all = !!Z.open['m:' + id];
            const shown = capped && !all ? sibs.slice(0, SIBLING_MAX) : sibs;
            if (capped) more = { n: sibs.length - shown.length };
            const mine = birthYear(p);
            for (const s of shown) { const y = birthYear(s.person); (mine !== null && y !== null && y < mine ? before : after).push(s); }
          }
        }
      }
      const unit = gen === 0 ? own : null;
      let parentReach = Infinity;
      const parent = (i) => {
        const [pid, st] = found[i];
        const q = up(pid, gen + 1, st);
        k.parents.push(q);
        links.push({ kind: 'parent', from: k, to: q, status: st });
        parentReach = Math.min(parentReach, q.reach);
      };
      const sibling = (s) => {
        const u = measure(s.person.id, 0, true);
        low = gen;
        const half = s.kind === 'half';
        const node = assign(u, cur, gen, (y) => add({ id: s.person.id, gen, kind: 'sibling', sib: s, anchor: id, y }));
        cur += u.h;
        k.reach = Math.min(k.reach, low);
        links.push({ kind: 'sibling', from: node, to: k, status: s.via || null, stated: s.kind === 'stated', half });
      };
      const self = () => {
        if (unit) { low = gen; assign(unit, cur, gen, (y) => { k.y = y; return k; }); cur += unit.h; k.reach = Math.min(k.reach, low); } else { k.y = cur; cur += ROW; }
      };
      const n = open ? found.length : 0;
      if (n) parent(0);
      if (before.length || after.length || more || (unit && (unit.h > ROW || unit.has))) {
        before.forEach(sibling);
        self();
        after.forEach(sibling);
        if (more) { add({ id: MORE, gen, kind: 'more', n: more.n, anchor: id, y: cur }); cur += ROW; }
        for (let i = 1; i < n; i++) parent(i);
      } else if (n && parentReach <= gen) {
        // something in the first parent's block reaches this column: take a row of our own
        self();
        for (let i = 1; i < n; i++) parent(i);
      } else {
        for (let i = 1; i < n; i++) parent(i);
        if (!n || parentReach <= gen) self();
        else k.y = (k.parents[0].y + k.parents[n - 1].y) / 2;
      }
      k.reach = Math.min(k.reach, parentReach);
      return k;
    };
    focusNode = up(fid, 0, null);

    const minGen = Math.min(...nodes.map((k) => k.gen)), maxGen = Math.max(...nodes.map((k) => k.gen));
    const minY = Math.min(...nodes.map((k) => k.y));
    for (const k of nodes) { k.x = (k.gen - minGen) * (CW + GAP); k.y = k.y - minY + TOP; k.first = first[k.id]; }
    bounds = { minGen, maxGen, width: (maxGen - minGen + 1) * (CW + GAP) - GAP, height: Math.max(...nodes.map((k) => k.y)) + ROW };
  }

  // Opens whatever is folded between the chart and a person: the ancestors up to the family they belong to,
  // that family's siblings, and the units down to them. False if the person has no place on this chart.
  function reveal(id) {
    const fid = focusId();
    if (!fid || !P[id]) return false;
    const main = mainLine(fid);
    const done = (anchor, keys) => {
      for (let a = main.get(anchor); a; a = main.get(a)) Z.open['a:' + a] = true;
      for (const k of keys) Z.open[k] = true;
      Z.mode = 'family';
      return true;
    };
    const group = (anchor) => { Z.open['b:' + anchor] = true; Z.open['m:' + anchor] = true; };
    const seen = new Set([id]);
    const queue = [{ x: id, keys: [], via: 'start' }];
    while (queue.length) {
      const { x, keys, via } = queue.shift();
      if (x === fid) return done(x, keys);
      if (main.has(x)) {
        if (via === 'partner') continue; // a further partner of an ancestor has no card of their own
        if (via === 'child') for (const c of childrenOf(x)) if (main.has(c.id)) group(c.id);
        return done(x, keys);
      }
      for (const s of siblingsOf(x)) if (s.kind === 'stated' && main.has(s.person.id)) { group(s.person.id); return done(s.person.id, keys); }
      const next = [];
      for (const r of ['father', 'mother']) { const y = parentId(P[x], r); if (y) next.push({ x: y, keys: [...keys, 'd:' + y], via: 'child' }); }
      for (const o of partnersOf(x)) next.push({ x: o.id, keys: [...keys, 'd:' + o.id], via: 'partner' });
      for (const q of next) if (!seen.has(q.x)) { seen.add(q.x); queue.push(q); }
    }
    return false;
  }
  function generationName(g) {
    if (g === 0) return 'Centre';
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    if (g > 0) return g === 1 ? 'Parents' : cap(times(g - 2, 'grandparents'));
    return g === -1 ? 'Children' : cap(times(-g - 2, 'grandchildren'));
  }

  let world = null, canvas = null;
  function applyView() { if (world) world.style.transform = `translate(${Z.view.x}px, ${Z.view.y}px) scale(${Z.view.k})`; }
  function fitAll() {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const k = Math.max(0.05, Math.min(1, (r.width - 30) / bounds.width, (r.height - 30) / bounds.height));
    return { k, x: (r.width - bounds.width * k) / 2, y: (r.height - bounds.height * k) / 2, r };
  }
  function fit() {
    const all = fitAll();
    if (!all) return;
    // Stay readable: if the whole chart would get too small, start at the centre person instead.
    const least = all.r.width < 700 ? 0.7 : 0.8;
    if (all.k >= least) { Z.view = { k: all.k, x: all.x, y: all.y }; applyView(); return; }
    Z.view = { k: all.r.width < 700 ? 0.85 : 1, x: 0, y: 0 }; // names and dates at a size that can be read
    centerOn(focusNode.id);
  }
  function zoom(factor, cx, cy) {
    const r = canvas.getBoundingClientRect();
    if (cx === undefined) { cx = r.width / 2; cy = r.height / 2; }
    const k = Math.max(Math.min(0.2, Z.view.k), Math.min(2.5, Z.view.k * factor)); // below 0.2 only after "All" on a very large chart
    Z.view.x = cx - (cx - Z.view.x) * (k / Z.view.k);
    Z.view.y = cy - (cy - Z.view.y) * (k / Z.view.k);
    Z.view.k = k;
    applyView();
  }
  function centerOn(id) {
    const k = nodes.find((n) => n.id === id && !n.repeat) || nodes.find((n) => n.id === id);
    if (!k || !canvas) return;
    const r = canvas.getBoundingClientRect();
    Z.view.x = r.width / 2 - (k.x + CW / 2) * Z.view.k;
    Z.view.y = r.height / 2 - (k.y + CH / 2) * Z.view.k;
    applyView();
  }

  function treeBar() {
    const fid = focusId(), root = Z.model.meta.root && P[Z.model.meta.root] ? P[Z.model.meta.root].id : null;
    const bar = el('div', { class: 'treebar' });
    for (const [id, name] of MODES) bar.append(el('button', { type: 'button', class: 'chip', 'data-mode': id, 'aria-pressed': String(Z.mode === id), on: { click: () => { Z.mode = id; Z.fitted = false; drawArea(); } } }, name));
    bar.append(el('span', { class: 'centre-name', id: 'centre-name' }, 'Centre: ' + shownName(P[fid])));
    if (Z.mode === 'family') {
      const now = sideMode();
      const group = el('span', { class: 'side-group', role: 'group', 'aria-label': 'Side branches' });
      bar.append(group);
      group.append(el('span', { class: 'group', title: 'Siblings of the centre person and of every ancestor, with their partners and descendants' }, 'Side branches:'));
      for (const [id, name] of SIDE) group.append(el('button', { type: 'button', class: 'chip', 'data-side': id, 'aria-pressed': String(now === id), title: id === 'none' ? 'Only the direct line; siblings open from the button below a card' : id === 'siblings' ? 'Siblings shown, their families folded' : 'Siblings with their partners and descendants', on: { click: () => {
        Z.side = id; remember('kintree.side', id);
        for (const k of Object.keys(Z.open)) if (k.startsWith('b:') || k.startsWith('m:') || (k.startsWith('d:') && sideIds.has(k.slice(2)))) delete Z.open[k];
        Z.fitted = false; drawArea();
      } } }, name));
    }
    if (root && fid !== root) bar.append(el('button', { type: 'button', class: 'chip', 'data-to-root': true, on: { click: () => recentre(root) } }, 'Back to ' + shownName(P[root])));
    return bar;
  }

  function drawTree(f) {
    canvas = null; world = null;
    const fid = focusId();
    if (!fid) {
      f.append(el('div', { class: 'empty-tree' },
        el('h2', {}, 'No tree yet'),
        el('p', {}, Z.model.persons.length ? 'No root person is set (meta.root). Open the “Persons” tab, pick someone and choose “Centre the tree here”.' : 'This project has no persons yet. Tell Claude in Claude Code who the tree should start from and what you know about their parents and grandparents (for example with /kintree:add), then choose “Reload” at the top.')));
      return;
    }
    layoutTree();
    canvas = el('div', { class: 'canvas' });
    world = el('div', { class: 'world', role: 'group', 'aria-label': 'Family tree around ' + shownName(P[fid]) + '. Tab moves from person to person, Enter opens one, C puts them in the centre.' });
    world.style.width = bounds.width + 'px';
    world.style.height = bounds.height + 'px';
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', bounds.width);
    svg.setAttribute('height', bounds.height);
    world.append(svg);
    for (let g = bounds.minGen; g <= bounds.maxGen; g++) {
      const t = el('div', { class: 'gen-title' }, generationName(g));
      t.style.left = (g - bounds.minGen) * (CW + GAP) + 'px';
      t.style.width = CW + 'px';
      world.append(t);
    }
    const line = (d, cls) => { const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); path.setAttribute('class', 'edge ' + cls); svg.append(path); };
    const mid = (k) => k.y + CH / 2;
    for (const l of links) {
      const a = l.from, b = l.to;
      if (l.kind === 'parent') line(`M ${a.x + CW} ${mid(a)} H ${a.x + CW + GAP / 2} V ${mid(b)} H ${b.x}`, l.status === null ? 'candidate' : look(S[l.status]));
      else if (l.kind === 'child') line(`M ${a.x} ${mid(a)} H ${a.x - LANE} V ${mid(b)} H ${b.x + CW}`, look(S[l.status]) + (P[b.id] && P[b.id].pending ? ' pending' : ''));
      else if (l.kind === 'pair') line(`M ${a.x + 22} ${a.y + CH} V ${b.y}`, 'pair' + (l.marriage && l.marriage.type !== 'partnership' ? '' : ' loose'));
      else if (l.kind === 'sibling') line(`M ${a.x + CW} ${mid(a)} H ${a.x + CW + GAP / 2} V ${mid(b)}` + (b.parents.length ? '' : ` H ${b.x + CW}`), l.stated ? 'stated' : look(S[l.status]) + (l.half ? ' half' : '') + (P[a.id] && P[a.id].pending ? ' pending' : ''));
    }
    const q = norm(Z.search.trim());
    for (const k of nodes) {
      if (k.parents && k.parents.length === 2 && P[k.parents[0].id] && P[k.parents[1].id]) {
        const marriage = (WED[k.parents[0].id] || []).find((e) => otherPartner(e, k.parents[0].id) === k.parents[1].id);
        if (marriage) {
          const quiet = hidden(P[k.parents[0].id]) || hidden(P[k.parents[1].id]);
          const m = el('div', { class: 'marriage-mark', title: marriage.type === 'partnership' ? 'Partnership of the parents' : 'Marriage of the parents' }, (marriage.type === 'partnership' ? 'p.' : 'm.') + (!quiet && yearOf(marriage.date) ? ' ' + yearOf(marriage.date) : ''));
          m.style.left = k.x + CW + GAP / 2 + 'px';
          m.style.top = mid(k) + 'px';
          world.append(m);
        }
      }
      world.append(card(k, q));
      const toggle = (t, x, word) => {
        const label = t.open ? 'Hide ' + word : 'Show ' + word;
        const b = el('button', { type: 'button', class: 'toggle', 'data-toggle': t.key, 'aria-expanded': String(t.open), title: label, 'aria-label': label, on: { click: () => { Z.open[t.key] = !t.open; drawArea(); } } }, t.open ? '−' : '+');
        b.style.left = x - 11 + 'px';
        b.style.top = mid(k) - 11 + 'px';
        world.append(b);
      };
      const count = (n, one, many) => (n ? n + ' ' + (n === 1 ? one : many) : '');
      if (k.up) toggle(k.up, k.x + CW, count(k.up.n, 'parent', 'parents'));
      if (k.down) toggle(k.down, k.x, [count(k.down.partners, 'partner', 'partners'), count(k.down.n, 'child', 'children')].filter(Boolean).join(' and '));
      if (k.side) {
        const t = k.side, word = count(t.n, 'sibling', 'siblings');
        const b = el('button', { type: 'button', class: 'toggle side', 'data-toggle': t.key, 'aria-expanded': String(t.open), title: (t.open ? 'Hide ' : 'Show ') + word, on: { click: () => { Z.open[t.key] = !t.open; drawArea(); } } }, t.open ? '− siblings' : '+ ' + word);
        b.style.left = k.x + 40 + 'px';
        b.style.top = k.y + CH - 9 + 'px';
        world.append(b);
      }
    }
    canvas.append(world);
    f.append(canvas, treeBar(), el('div', { class: 'zoom' },
      el('button', { type: 'button', title: 'Zoom in', 'aria-label': 'Zoom in', on: { click: () => zoom(1.25) } }, '+'),
      el('button', { type: 'button', title: 'Zoom out', 'aria-label': 'Zoom out', on: { click: () => zoom(0.8) } }, '−'),
      el('button', { type: 'button', title: 'Show the whole chart', 'aria-label': 'Show the whole chart', on: { click: () => { const a = fitAll(); if (a) { Z.view = { k: a.k, x: a.x, y: a.y }; applyView(); } } } }, 'All'),
      el('button', { type: 'button', title: 'Go to the centre person', 'aria-label': 'Go to the centre person', on: { click: () => { Z.view.k = 1; centerOn(focusNode.id); } } }, 'Centre')));
    canvas.style.top = Math.max(38, f.querySelector('.treebar').offsetHeight + 12) + 'px'; // the bar wraps on narrow screens
    panAndZoom(canvas);
    if (!Z.fitted) { fit(); Z.fitted = true; } else applyView();
  }

  function partnerNote(k) {
    const quiet = hidden(P[k.id]) || hidden(P[k.of]);
    if (!k.marriage) return 'other parent';
    if (k.marriage.type === 'partnership') return 'partner';
    return 'married' + (!quiet && yearOf(k.marriage.date) ? ' ' + yearOf(k.marriage.date) : '');
  }
  function card(k, q) {
    const c = candidateEntry(k.id);
    if (k.kind === 'more') {
      const d = el('div', { class: 'card more', 'data-id': MORE, 'data-anchor': k.anchor, role: 'button', tabindex: '0' },
        el('div', { class: 'name' }, k.n ? `+ ${k.n} more sibling${k.n === 1 ? '' : 's'}` : 'Show fewer siblings'),
        el('div', { class: 'line' }, 'tap to ' + (k.n ? 'show them' : 'collapse')));
      place(d, k);
      return d;
    }
    if (c && !P[k.id]) {
      const n = list(c.persons).length;
      const d = el('div', { class: 'card candidate' + (Z.selected === k.id ? ' selected' : ''), 'data-id': k.id, role: 'button', tabindex: '0', title: 'Show the candidates' },
        el('div', { class: 'name' }, unknownParent(c)),
        el('div', { class: 'line' }, `${n} candidate${n === 1 ? '' : 's'} – not documented`),
        el('div', { class: 'line' }, 'tap for details'));
      place(d, k);
      return d;
    }
    const p = P[k.id];
    if (k.repeat) {
      // The same person is reached by a second path: shown once in full, here only as a pointer.
      const d = el('div', { class: 'card repeat ' + look(S[p.status]) + (Z.selected === p.id ? ' selected' : ''), 'data-id': p.id, 'data-repeat': 'true', role: 'button', tabindex: '0', title: 'Same person as the other card – tap to go there' },
        el('div', { class: 'name' }, shownName(p)),
        el('div', { class: 'line' }, 'same person – shown once elsewhere'),
        el('div', { class: 'line' }, 'tap to go there'));
      place(d, k);
      return d;
    }
    const hide = hidden(p);
    const open = hide ? 0 : questionsOf(p.id).filter(isOpen).length;
    const hints = hide ? 0 : modelHints(p.id).length + newHints(p.id).length;
    const marriages = partnersOf(p.id).length;
    const tags = el('div', { class: 'tags' });
    const said = []; // the tags in words, for the spoken name of the card
    const tag = (cls, text, title) => { tags.append(el('span', { class: 'tag' + cls, title }, text)); said.push(title || text); };
    const half = k.kind === 'sibling' && k.sib.kind === 'half';
    if (half) tag('', '½', 'half-sibling: one parent in common');
    if (p.pending) tag(' pending', 'suggested', 'Suggested in the view. Claude adds this person to the family data with /kintree:inputs.');
    if (livingTag(p)) tag('', livingTag(p));
    if (marriages > 1 && k.kind !== 'focus' && k.kind !== 'descendant') tag('', marriages + ' partners');
    if (hints) tag('', '✎ ' + hints, hints + (hints === 1 ? ' hint' : ' hints'));
    if (open) tag(' question', '? ' + open, open + (open === 1 ? ' open question' : ' open questions'));
    const cls = ['card', look(S[p.status]), 'k-' + k.kind];
    if (Z.selected === p.id) cls.push('selected');
    if (half) cls.push('half');
    if (p.pending) cls.push('pending');
    if (!matches(p)) cls.push('dimmed');
    if (q && searchHits(p, q)) cls.push('hit');
    const of = k.kind === 'sibling' && k.anchor !== focusId() && P[k.anchor] ? ' of ' + (hidden(P[k.anchor]) ? shownName(P[k.anchor]) : String(P[k.anchor].name.given || fullName(P[k.anchor]))) : '';
    const note = k.kind === 'partner' ? partnerNote(k) : k.kind === 'sibling' ? (half ? 'half-sibling' : 'sibling') + of : '';
    const first = [bornAs(p), lifeLine(p)].filter(Boolean).join(' · ') || (hide ? 'details hidden' : ''), second = [note, sideLine(p)].filter(Boolean).join(' · ');
    const label = [shownName(p), k.kind === 'focus' ? 'centre of the tree' : null, relationLabel(p), first, second, 'status: ' + statusLabel(p.status), ...said].filter(Boolean).join(', ');
    const d = el('div', { class: cls.join(' '), 'data-id': p.id, role: 'button', tabindex: '0', 'aria-label': label, 'aria-keyshortcuts': k.kind !== 'focus' ? 'C' : null, title: shownName(p) + ' – ' + relationLabel(p) + ' – ' + statusLabel(p.status) },
      el('div', { class: 'name' }, shownName(p)),
      el('div', { class: 'line' }, first || ' '),
      el('div', { class: 'line' }, second || ' '),
      tags);
    // Pointer and touch only; with the keyboard it is the C key, and the panel has "Centre the tree here".
    if (k.kind !== 'focus') d.append(el('span', { class: 'recentre', 'aria-hidden': 'true', 'data-focus': p.id, title: 'Centre the tree on this person' }, '◎'));
    place(d, k);
    return d;
  }
  // What a tap on a card does.
  function activate(cardEl, target) {
    const f = target && target.closest ? target.closest('[data-focus]') : null;
    if (f) return recentre(f.dataset.focus);
    const id = cardEl.dataset.id;
    if (id === MORE) { const key = 'm:' + cardEl.dataset.anchor; Z.open[key] = !Z.open[key]; drawArea(); return; }
    select(id, cardEl.dataset.repeat === 'true');
  }
  function place(d, k) {
    d.style.left = k.x + 'px'; d.style.top = k.y + 'px'; d.style.width = CW + 'px'; d.style.height = CH + 'px';
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(d, null); } else if ((e.key === 'c' || e.key === 'C') && P[k.id]) { e.preventDefault(); recentre(k.id); }
    });
  }

  // Panning, zooming (mouse wheel, two fingers) and tapping. A tap without dragging activates the card.
  function panAndZoom(cv) {
    const pointers = new Map();
    let dragged = false, start = null, dist0 = 0;
    cv.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) { start = { x: e.clientX, y: e.clientY, vx: Z.view.x, vy: Z.view.y, target: e.target }; dragged = false; }
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; dist0 = Math.hypot(a.x - b.x, a.y - b.y); dragged = true; }
    });
    cv.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      const old = pointers.get(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1 && start) {
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!dragged && Math.hypot(dx, dy) > 5) { dragged = true; cv.classList.add('dragging'); try { cv.setPointerCapture(e.pointerId); } catch { /* does not matter */ } }
        if (dragged) { Z.view.x = start.vx + dx; Z.view.y = start.vy + dy; applyView(); }
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const r = cv.getBoundingClientRect();
        if (dist0 > 0) zoom(dist / dist0, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        dist0 = dist;
        Z.view.x += (e.clientX - old.x) / 2; Z.view.y += (e.clientY - old.y) / 2; applyView();
      }
    });
    const end = (e) => {
      const was = pointers.size;
      pointers.delete(e.pointerId);
      cv.classList.remove('dragging');
      if (was === 1 && !dragged && start && e.type === 'pointerup') {
        const c = start.target && start.target.closest ? start.target.closest('.card') : null;
        if (c) activate(c, start.target);
      }
      if (pointers.size === 0) start = null;
      else { const [a] = [...pointers.values()]; start = { x: a.x, y: a.y, vx: Z.view.x, vy: Z.view.y, target: null }; dragged = true; }
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    // A card or button reached with the Tab key is brought into view. (The browser would scroll the canvas
    // instead, which shifts the whole chart against the view – undone here.)
    cv.addEventListener('focusin', (e) => {
      cv.scrollLeft = 0; cv.scrollTop = 0;
      const t = e.target.closest ? e.target.closest('.card, .toggle') : null;
      if (!t || !t.matches(':focus-visible')) return;
      const r = cv.getBoundingClientRect(), b = t.getBoundingClientRect(), pad = 16;
      const dx = b.left < r.left + pad ? r.left + pad - b.left : b.right > r.right - pad ? r.right - pad - b.right : 0;
      const dy = b.top < r.top + pad ? r.top + pad - b.top : b.bottom > r.bottom - pad ? r.bottom - pad - b.bottom : 0;
      if (dx || dy) { Z.view.x += dx; Z.view.y += dy; applyView(); }
    });
    cv.addEventListener('scroll', () => { cv.scrollLeft = 0; cv.scrollTop = 0; });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
  }

  // ---------- forms ----------
  // What someone has started typing survives a redraw.
  function saveDrafts() {
    for (const t of document.querySelectorAll('[data-draft]')) Z.drafts[t.dataset.draft] = t.value;
    for (const t of document.querySelectorAll('details[data-fold]')) Z.drafts['fold:' + t.dataset.fold] = t.open ? '1' : '';
  }
  const drafted = (e, key) => { e.setAttribute('data-draft', key); if (Z.drafts[key] !== undefined) e.value = Z.drafts[key]; return e; };
  function fromField() {
    const from = el('input', { type: 'text', placeholder: 'your name (optional)', maxlength: '80', 'aria-label': 'Entered by', title: 'Who is typing this. Remembered on this device – change it when someone else takes over.' });
    from.value = recall('kintree.from') || '';
    return from;
  }
  // The name of whoever is typing is remembered, so it needs a label: without one a pre-filled name looks like
  // part of the entry.
  const fromRow = (from, b) => el('div', { class: 'row' }, el('label', { class: 'from' }, el('span', {}, 'Entered by'), from), b);
  function form(key, placeholder, buttonText, submit) {
    const text = drafted(el('textarea', { placeholder, maxlength: '5000', 'aria-label': placeholder }), key);
    const from = fromField();
    const b = el('button', { type: 'submit', class: 'primary' }, buttonText);
    return el('form', { class: 'form', on: { submit: async (e) => {
      e.preventDefault();
      const t = text.value.trim();
      if (!t) { toast('Please write something first.', true); return; }
      b.disabled = true;
      try {
        remember('kintree.from', from.value.trim());
        await submit(t, from.value.trim());
        delete Z.drafts[key];
        text.value = '';
        toast('Saved – thank you!');
        await load(true);
      } catch (err) {
        toast('Not saved: ' + err.message, true);
        b.disabled = false;
      }
    } } }, text, fromRow(from, b));
  }
  const answerForm = (q, where) => form(where + ':question:' + q.id, 'Write your answer …', 'Save answer', (text, from) => post('/api/answer', { question: q.id, text, from }));
  const hintForm = (pid, where) => form(where + ':hint:' + (pid || 'general'), pid ? 'What do you know about this person? (dates, places, stories, where papers are kept …)' : 'General hint (about a place, a house, old papers …)', 'Save hint', (text, from) => post('/api/hint', { person: pid || null, text, from }));

  // Add a relative of an existing person. It is saved as an input and previewed as a "suggested" card; Claude adds the person to the model after checking.
  function relativeForm(p) {
    const key = (f) => 'relative:' + p.id + ':' + f;
    // A visible label for every field: a placeholder is gone as soon as something is typed.
    const labels = new Map();
    const field = (f, label, max) => { const i = drafted(el('input', { type: 'text', maxlength: String(max || 120), 'data-field': f }), key(f)); labels.set(i, label); return i; };
    const lab = (i) => el('label', { class: 'field' }, el('span', {}, labels.get(i)), i);
    const choice = (f, label, options) => { const s = el('select', { 'aria-label': label, 'data-field': f }, options.map(([v, t]) => el('option', { value: v }, t))); return drafted(s, key(f)); };
    const relation = choice('relation', 'Relation to ' + shownName(p), RELATIONS.map(([v, t]) => [v, t + ' of ' + shownName(p)]));
    // How the new person hangs in the tree: the other parent of a child, which parents a sibling shares,
    // whether partners are married. Without it a child would get one parent only and show up as a half-sibling.
    const link = el('select', { 'aria-label': 'How they are linked', 'data-field': 'link', 'data-draft': key('link') });
    const known = ['father', 'mother'].map((k) => [k, parentId(p, k)]).filter(([, id]) => id && P[id]);
    const linkOptions = () => {
      if (relation.value === 'child') {
        const others = partnersOf(p.id).filter((x) => P[x.id]);
        return [...others.map((x) => ['parent:' + x.id, 'Other parent: ' + shownName(P[x.id])]), ['', others.length ? 'Other parent: someone else, or not known' : 'Other parent: not in the tree yet']];
      }
      if (relation.value === 'sibling') {
        return [['both', known.length ? 'Same parents as ' + shownName(p) + ' (' + known.map(([, id]) => shownName(P[id])).join(' and ') + ')' : 'Same parents as ' + shownName(p)],
          ...known.map(([k, id]) => [k, 'Half-sibling: shares only the ' + k + ', ' + shownName(P[id])])];
      }
      if (relation.value === 'partner') return [['partnership', 'Not married, or not known'], ['marriage', 'Married']];
      return [];
    };
    const fillLink = (keep) => {
      const options = linkOptions();
      link.replaceChildren(...options.map(([v, t]) => el('option', { value: v }, t)));
      link.hidden = !options.length;
      if (keep !== undefined && options.some(([v]) => v === keep)) link.value = keep;
    };
    fillLink(Z.drafts[key('link')]);
    relation.addEventListener('change', () => { fillLink(); Z.drafts[key('link')] = link.value; });
    const given = field('given', 'First name(s)'), surname = field('surname', 'Surname'), birthName = field('birthName', 'Surname at birth, if different');
    const sex = choice('sex', 'Sex', [['', 'Sex: not stated'], ['f', 'female'], ['m', 'male']]);
    const living = choice('living', 'Living?', [['unknown', 'Living: not known'], ['yes', 'Living: yes'], ['no', 'Living: no']]);
    const born = field('born', 'Born (date or year)'), bornPlace = field('bornPlace', 'Place of birth');
    const died = field('died', 'Died (date or year)'), diedPlace = field('diedPlace', 'Place of death');
    const note = drafted(el('textarea', { maxlength: '5000', placeholder: 'Other parent, marriage, where this is known from …', 'data-field': 'note' }), key('note'));
    labels.set(note, 'Anything else (optional)');
    const from = fromField();
    const b = el('button', { type: 'submit', class: 'primary' }, 'Add this relative');
    const f = el('form', { class: 'form relative-form', 'data-relative-form': p.id, on: { submit: async (e) => {
      e.preventDefault();
      if (!given.value.trim() && !surname.value.trim()) { toast('Please give at least a first name or a surname.', true); return; }
      b.disabled = true;
      try {
        remember('kintree.from', from.value.trim());
        const done = await post('/api/relative', {
          person: p.id, relation: relation.value, name: { given: given.value, surname: surname.value, birthName: birthName.value }, sex: sex.value || null, living: living.value,
          birth: { date: born.value, place: bornPlace.value }, death: { date: died.value, place: diedPlace.value }, note: note.value, from: from.value.trim(),
          otherParent: relation.value === 'child' && link.value.startsWith('parent:') ? link.value.slice(7) : null,
          shared: relation.value === 'sibling' ? link.value : null,
          union: relation.value === 'partner' ? link.value : null,
        });
        // Keep the form open with relation, link, surname and living as they are, so that the next brother
        // or sister is a first name and a date away.
        for (const t of [given, birthName, born, bornPlace, died, diedPlace, note, sex]) t.value = '';
        toast('Saved – shown as “suggested”. Add the next one, or run /kintree:inputs so that Claude puts them into the family data.');
        await load(true);
        // make sure the new card is not folded away
        const made = done && done.saved ? '~' + done.saved.id : null;
        if (made && P[made] && Z.tab === 'tree' && !nodes.some((k) => k.id === made) && reveal(made)) drawArea();
        const next = document.querySelector('[data-relative-form] [data-field="given"]');
        if (next) next.focus(); // ready for the next one
      } catch (err) {
        toast('Not saved: ' + err.message, true);
        b.disabled = false;
      }
    } } },
      relation, link, el('div', { class: 'row' }, lab(given), lab(surname)), lab(birthName), el('div', { class: 'row' }, sex, living),
      el('div', { class: 'row' }, lab(born), lab(bornPlace)), el('div', { class: 'row' }, lab(died), lab(diedPlace)), lab(note),
      fromRow(from, b));
    const fold = el('details', { class: 'panel fold', 'data-fold': 'relative:' + p.id }, el('summary', {}, 'Add a relative of ' + shownName(p)), f);
    fold.open = !!Z.drafts['fold:relative:' + p.id];
    return fold;
  }

  // Inputs are shown as plain text, whatever they contain.
  function relativeText(e) {
    const n = e.name || {};
    const who = e.person && P[e.person] ? shownName(P[e.person]) : String(e.person || '?');
    const parts = [`Suggested ${e.relation || 'relative'} of ${who}: ${[n.given, n.surname].filter(Boolean).join(' ') || '(no name)'}`];
    if (n.birthName) parts.push('born ' + n.birthName);
    if (e.sex) parts.push(e.sex === 'f' ? 'female' : 'male');
    const b = e.birth || {}, d = e.death || {};
    if (b.date || b.place) parts.push('b. ' + [b.date, b.place].filter(Boolean).join(' '));
    if (d.date || d.place) parts.push('d. ' + [d.date, d.place].filter(Boolean).join(' '));
    parts.push('living: ' + (e.living === true ? 'yes' : e.living === false ? 'no' : 'not known'));
    if (e.relation === 'child') parts.push('other parent: ' + (e.otherParent && P[e.otherParent] ? shownName(P[e.otherParent]) : 'not given'));
    if (e.relation === 'sibling' && e.shared) parts.push(e.shared === 'both' ? 'same parents' : 'shares only the ' + e.shared);
    if (e.relation === 'partner' && e.union) parts.push(e.union === 'marriage' ? 'married' : 'not married or not known');
    return parts.join(' · ') + (e.note ? '\n' + e.note : '');
  }
  function inputEntry(e) {
    return el('div', { class: 'entry new' }, e.type === 'relative' ? relativeText(e) : e.text,
      el('span', { class: 'meta' }, mark('new', 'new – not merged yet'), ' ', [e.from, timeText(e.time)].filter(Boolean).join(' · ')));
  }
  function modelEntry(text, meta) {
    return el('div', { class: 'entry' }, text, el('span', { class: 'meta' }, meta.filter(Boolean).join(' · ')));
  }

  function questionPanel(q, where) {
    const news = newAnswers(q.id);
    const open = isOpen(q);
    const t = el('div', { class: 'panel', 'data-question': q.id },
      el('div', { class: 'head' },
        el('span', { class: 'ident' }, q.id),
        el('span', { class: 'tag' }, lineageName(q.lineage) || 'general'),
        !open ? mark('done', 'answered') : news.length ? mark('new', 'answer received') : mark('open', q.status === 'partial' ? 'partly answered' : 'open')),
      el('p', { class: 'question-text' }, q.text),
      q.reason ? el('p', { class: 'sub' }, 'Why: ' + q.reason) : null);
    if (list(q.persons).length && where !== 'detail') {
      const z = el('p', { class: 'sub' }, 'About: ');
      q.persons.forEach((id, i) => { if (i) z.append(', '); z.append(personLink(id)); });
      t.append(z);
    }
    for (const a of list(q.answers)) t.append(modelEntry(a.text, [a.from, a.date, a.source || 'Family', a.effect ? 'Effect: ' + a.effect : null]));
    for (const e of news) t.append(inputEntry(e));
    t.append(answerForm(q, where));
    return t;
  }
  // In privacy mode nothing that was written about a living person is shown.
  const questionHidden = (q) => Z.privacy && list(q.persons).some((id) => P[id] && isLiving(P[id]));

  // ---------- detail ----------
  const valueClass = (f) => 'value ' + look(S[f.status]) + (f.uncertain ? ' uncertain' : '');
  function factRow(type, f) {
    return el('div', { class: 'fact' },
      el('span', { class: 'type' }, type),
      el('span', { class: valueClass(f) }, f.value + (f.place ? ' in ' + f.place : '')), ' ',
      badge(f.status), f.uncertain ? [' ', badge(UNCERTAIN)] : null,
      f.note ? el('span', { class: 'note' }, f.note) : null,
      el('span', { class: 'citation' }, 'Citation: ' + f.citation));
  }
  function linkRow(type, id, v, quiet) {
    return el('div', { class: 'fact' },
      el('span', { class: 'type' }, type),
      personLink(id), ' ', badge(v.status), v.uncertain ? [' ', badge(UNCERTAIN)] : null,
      !quiet && v.note ? el('span', { class: 'note' }, v.note) : null,
      !quiet ? el('span', { class: 'citation' }, 'Citation: ' + v.citation) : null);
  }
  const nameList = (target, people, extra) => people.forEach((x, i) => { if (i) target.append(', '); target.append(personLink(x.id), extra ? extra(x) : ''); });

  function drawDetail() { const m = focusMark(); fillDetail(); refocus(m); }
  function fillDetail() {
    const d = $('detail');
    saveDrafts();
    clear(d);
    d.append(el('button', { type: 'button', class: 'close', 'data-close': true, on: { click: closeDetail } }, '✕ Close'));
    const p = Z.selected && P[Z.selected];
    const c = !p && Z.selected && candidateEntry(Z.selected);
    if (c) return candidateDetail(d, c);
    if (!p) return introDetail(d);
    if (p.pending) return pendingDetail(d, p);
    const hide = hidden(p);

    d.append(el('h2', {}, shownName(p)));
    const sub = [bornAs(p), relationLabel(p), list(p.lineages).map((l) => lineageName(l)).filter(Boolean).map((n) => 'Lineage ' + n).join(', ')].filter(Boolean).join(' · ');
    d.append(el('p', { class: 'sub' }, sub, ' ', badge(p.status), !hide && p.name.uncertain ? [' ', badge(UNCERTAIN, 'name uncertain (?)')] : null));
    d.append(el('p', {}, el('button', { type: 'button', 'data-centre': p.id, on: { click: () => recentre(p.id) } }, 'Centre the tree here'), ' ',
      childrenOf(p.id).length ? el('button', { type: 'button', 'data-descendants': p.id, on: { click: () => recentre(p.id, 'descendants') } }, 'Show descendants') : null));
    if (!hide) d.lastChild.append(' ', el('button', { type: 'button', 'data-add-relative': p.id, on: { click: () => { const f = d.querySelector('details[data-fold]'); if (f) { f.open = true; f.scrollIntoView({ block: 'start' }); const i = f.querySelector('input'); if (i) i.focus(); } } } }, 'Add a relative'));
    if (!hide && list(p.name.variants).length) d.append(el('p', { class: 'sub' }, 'Readings: ' + p.name.variants.join(' / ')));
    if (p.role === 'context') d.append(el('div', { class: 'warning' }, 'Context: a person from the records who may or may not be related. Descent of the researched family from this person is NOT documented.'));
    const state = lifeState(p);
    if (state === 'living') d.append(el('div', { class: 'warning' }, 'Living person – only what the family says is recorded, and no research is done on them. This view stays on this computer.'));
    else if (state === 'unknown') d.append(el('div', { class: 'warning' }, 'It is not recorded whether this person is alive – to be safe they are treated as living (no research).'));
    else if (state === 'presumed-deceased') d.append(el('p', { class: 'sub' }, 'Not recorded as deceased, but the dates leave no doubt.'));
    if (hide) d.append(el('p', { class: 'none', id: 'privacy-note' }, 'Privacy mode is on: details of living people are hidden.'));

    if (!hide) {
      d.append(el('h3', {}, 'Facts'));
      let n = 0;
      for (const [k, type] of PRIMARY) if (p[k]) { d.append(factRow(type, p[k])); n++; }
      for (const f of list(p.facts)) { d.append(factRow(f.type, f)); n++; }
      if (!n) d.append(el('p', { class: 'none' }, 'No further facts.'));
    }

    d.append(el('h3', {}, 'Family'));
    let fam = 0;
    for (const [k, type] of [['father', 'Father'], ['mother', 'Mother']]) if (p[k] && P[p[k].id]) { d.append(linkRow(type, p[k].id, p[k], hide)); fam++; }
    for (const cc of candidatesFor(p.id)) {
      if (!candidateApplies(cc, p)) continue;
      const cn = list(cc.persons).length;
      d.append(el('div', { class: 'fact' }, el('span', { class: 'type' }, parentWord(cc)), 'unknown – ', el('button', { type: 'button', class: 'link', on: { click: () => select(cc.id, true) } }, `show ${cn} candidate${cn === 1 ? '' : 's'}`)));
      fam++;
    }
    for (const x of partnersOf(p.id)) {
      const e = x.marriage, quiet = hide || hidden(P[x.id]);
      if (!e) { d.append(el('div', { class: 'fact' }, el('span', { class: 'type' }, 'Other parent of a child (no marriage or partnership recorded)'), personLink(x.id))); fam++; continue; }
      const nr = (e.order || {})[p.id];
      const word = e.type === 'partnership' ? 'partnership' : 'marriage';
      const type = (nr ? ordinal(nr) + ' ' + word : word.charAt(0).toUpperCase() + word.slice(1)) + (!quiet && e.date ? ', ' + e.date : '') + (!quiet && e.place ? ' in ' + e.place : '');
      d.append(linkRow(type, x.id, e, quiet));
      fam++;
    }
    for (const g of familyGroups(p.id)) {
      if (!g.kids.length) continue;
      const z = el('div', { class: 'fact' }, el('span', { class: 'type' }, g.partner ? 'Children with ' + shownName(P[g.partner]) : 'Children' + (partnersOf(p.id).length ? ' (other parent not recorded)' : '')));
      nameList(z, g.kids, (ch) => (!hidden(ch) && ch.birth ? ' (b. ' + ch.birth.value + ')' : ''));
      d.append(z); fam++;
    }
    const sibs = siblingsOf(p.id);
    if (sibs.length) {
      const z = el('div', { class: 'fact' }, el('span', { class: 'type' }, 'Siblings and half-siblings'));
      nameList(z, sibs.map((g) => g.person), (x) => { const g = sibs.find((s) => s.person === x); return g.kind === 'half' ? ' (half-sibling)' : g.kind === 'one' ? ' (one parent in common)' : ''; });
      const rel = sibs.find((g) => g.rel);
      if (rel && !hide) z.append(el('span', { class: 'citation' }, 'Citation: ' + rel.rel.citation));
      d.append(z); fam++;
    }
    if (!fam) d.append(el('p', { class: 'none' }, 'No links recorded.'));
    if (hide) return;

    const qs = questionsOf(p.id);
    d.append(el('h3', {}, 'Questions about this person'));
    if (qs.length) for (const q of qs) d.append(questionPanel(q, 'detail'));
    else d.append(el('p', { class: 'none' }, 'No questions.'));

    d.append(el('h3', {}, 'Hints from the family'));
    const mh = modelHints(p.id), nh = newHints(p.id);
    for (const h of mh) d.append(modelEntry(h.text, [h.from, h.date, h.source, h.status]));
    for (const e of nh) d.append(inputEntry(e));
    if (!mh.length && !nh.length) d.append(el('p', { class: 'none' }, 'No hints yet.'));
    d.append(hintForm(p.id, 'detail'));

    d.append(el('h3', {}, 'Someone missing?'));
    d.append(relativeForm(p));
  }

  function pendingDetail(d, p) {
    d.append(el('h2', {}, shownName(p)),
      el('p', { class: 'sub' }, relationLabel(p), ' ', mark('new', PENDING_NOTE)),
      el('div', { class: 'warning' }, 'This person was suggested in the view and is shown here as a preview. They are not part of the family data yet: run /kintree:inputs in Claude Code, and Claude checks the suggestion, asks if it could be someone who is already in the tree, and adds them.'),
      el('p', {}, el('button', { type: 'button', 'data-centre': p.id, on: { click: () => recentre(p.id) } }, 'Centre the tree here')));
    if (!hidden(p)) d.append(el('h3', {}, 'What was entered'), inputEntry(p.pending), el('h3', {}, 'Someone missing?'), relativeForm(p));
    else d.append(el('p', { class: 'none' }, 'Privacy mode is on: details of living people are hidden.'));
  }

  function candidateDetail(d, c) {
    d.append(el('h2', {}, c.title || unknownParent(c)));
    if (c.text) d.append(el('div', { class: 'warning' }, c.text));
    if (c.citation) d.append(el('p', { class: 'citation' }, 'Citation: ' + c.citation));
    const forWhom = el('p', { class: 'sub' }, 'Sought for: ');
    list(c.for).forEach((id, i) => { if (i) forWhom.append(', '); forWhom.append(personLink(id)); });
    d.append(forWhom, el('h3', {}, 'Candidates (not documented)'));
    for (const x of list(c.persons)) d.append(el('div', { class: 'fact' }, el('span', { class: 'type' }, x.assessment || 'candidate'), personLink(x.id), x.text ? el('span', { class: 'note' }, x.text) : null));
    for (const w of list(c.others)) d.append(el('div', { class: 'fact' }, el('span', { class: 'type' }, 'also possible'), w));
    const qs = Z.model.questions.filter((q) => !questionHidden(q) && list(q.persons).some((id) => list(c.for).includes(id)));
    if (qs.length) { d.append(el('h3', {}, 'Related questions')); for (const q of qs) d.append(questionPanel(q, 'detail')); }
  }

  function introDetail(d) {
    d.append(el('h2', {}, 'How it works'),
      el('p', {}, 'The tree is drawn around one person: ancestors to the right, children and grandchildren to the left, partners below a person, brothers and sisters next to them – also the siblings of every ancestor, with their own families. “Side branches” above the chart opens or folds them all; the + and − buttons open and close one branch. Tap ◎ on any card to put that person in the centre. Drag to move, zoom with the mouse wheel, two fingers or the buttons at the bottom right.'),
      el('p', {}, 'Tap a person to see their facts, citations, questions and hints – and to add a relative who is missing. Everything you enter is saved on this computer; a suggested relative appears at once as a card marked “suggested” and becomes part of the family data when Claude has checked it (/kintree:inputs).'),
      el('p', {}, '“Privacy” at the top hides the details of living people, for when you show the tree to someone, take a picture of it or print it. Printing (the print function of the browser) puts the tree as it is drawn now on paper.'),
      el('p', { class: 'sub' }, 'With the keyboard: Tab moves from person to person, Enter opens a person, C puts them in the centre, Esc leads back from this panel to the tree.'),
      el('h3', {}, 'Legend'));
    const l = el('ul', { class: 'legend' });
    for (const k of [...statusOrder, UNCERTAIN]) l.append(el('li', {}, badge(k), ' ', (statusDef(k) || {}).description || ''));
    d.append(l, el('h3', {}, 'Lines in the tree'),
      el('p', { class: 'sub' }, 'The colour and style of a connecting line show the status of that parent–child link; widely dotted lines lead to candidates only. A card marked “same person” stands for someone who already appears elsewhere in the chart.'),
      el('h3', {}, 'State'),
      el('p', { class: 'sub' }, [Z.model.meta.updated, `${Z.model.persons.filter((p) => !p.pending).length} persons`, `${Z.model.questions.filter(isOpen).length} open questions`].filter(Boolean).join(' · ')));
    if (Z.model.meta.notice) d.append(el('div', { class: 'warning' }, Z.model.meta.notice));
  }

  // ---------- pages ----------
  function questionsPage(f) {
    const s = el('div', { class: 'page' });
    const mine = Z.model.questions.filter((x) => !Z.lineages.size || Z.lineages.has(x.lineage));
    const all = mine.filter((x) => !questionHidden(x));
    const shown = all.filter((x) => !Z.onlyOpen || isOpen(x));
    s.append(el('div', { class: 'switch' },
      el('button', { type: 'button', class: 'chip', 'data-open': 'open', 'aria-pressed': String(Z.onlyOpen), on: { click: () => { Z.onlyOpen = true; drawArea(); } } }, `open only (${all.filter(isOpen).length})`),
      el('button', { type: 'button', class: 'chip', 'data-open': 'all', 'aria-pressed': String(!Z.onlyOpen), on: { click: () => { Z.onlyOpen = false; drawArea(); } } }, `all (${all.length})`)));
    if (mine.length > all.length) s.append(el('p', { class: 'none', id: 'privacy-questions' }, `Privacy mode: ${mine.length - all.length} question(s) about living people are hidden.`));
    const known = new Set(lineages.map((l) => l.id));
    for (const [k, name] of [...lineages.map((l) => [l.id, 'Lineage ' + (l.name || l.id)]), [null, 'General']]) {
      const g = shown.filter((x) => (known.has(x.lineage) ? x.lineage : null) === k);
      if (!g.length) continue;
      s.append(el('h2', {}, name));
      for (const q of g) s.append(questionPanel(q, 'page'));
    }
    if (!shown.length) s.append(el('p', { class: 'none' }, Z.model.questions.length ? 'No questions in this selection.' : 'No questions yet. When something in the research is unclear, Claude puts a question for the family here.'));
    f.append(s);
  }

  function personsPage(f) {
    const s = el('div', { class: 'page' });
    const q = norm(Z.search.trim());
    const shown = Z.model.persons.filter((p) => matches(p) && (!q || searchHits(p, q)));
    const groups = [['ancestors', 'Root person and ancestors'], ['same', 'Same generation: siblings, cousins, partners'], ['younger', 'Younger generations: children, grandchildren, nieces and nephews'],
      ['older', 'Older generations: aunts, uncles and their lines'], ['inlaw', 'Partners of relatives and their families'], ['unlinked', 'Not linked to the root person yet'], ['context', 'Context – people from the records, NO documented descent']];
    for (const [key, title] of groups) {
      const g = shown.filter((p) => relationGroup(p) === key);
      if (!g.length) continue;
      s.append(el('h2', {}, `${title} (${g.length})`));
      for (const p of g) {
        s.append(el('div', { class: 'person-row', 'data-id': p.id, role: 'button', tabindex: '0', on: { click: () => select(p.id, false), keydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(p.id, false); } } } },
          el('span', { class: 'n' }, shownName(p)), el('span', { class: 'd' }, [relationLabel(p), bornAs(p), lifeLine(p), sideLine(p)].filter(Boolean).join(' · ')),
          badge(p.status), !hidden(p) && p.name.uncertain ? badge(UNCERTAIN) : null, livingTag(p) ? el('span', { class: 'tag' }, livingTag(p)) : null));
      }
    }
    if (!shown.length) s.append(el('p', { class: 'none' }, Z.model.persons.length ? 'No person matches the search and filters.' : 'No persons yet.'));
    f.append(s);
  }

  function hintsPage(f) {
    const s = el('div', { class: 'page' });
    if (Z.privacy) {
      s.append(el('h2', {}, 'Hints'), el('p', { class: 'none', id: 'privacy-hints' }, 'Privacy mode is on: hints and new inputs are hidden, because they may be about living people. Switch “Privacy” off to see them.'));
      f.append(s);
      return;
    }
    s.append(el('h2', {}, 'Add a general hint'),
      el('p', { class: 'sub' }, 'For a hint about a particular person, or to suggest a relative who is missing: tap the person and write it there.'),
      el('div', { class: 'panel' }, hintForm(null, 'page')));
    const news = Z.inputs.filter(fresh).slice().reverse();
    s.append(el('h2', {}, `New inputs (${news.length}) – not yet merged by Claude`));
    if (!news.length) s.append(el('p', { class: 'none' }, 'No new inputs.'));
    for (const e of news) {
      const t = el('div', { class: 'panel', 'data-input': e.id });
      const k = el('div', { class: 'head' }, el('span', { class: 'tag' }, e.type === 'answer' ? 'Answer to ' + e.question : e.type === 'relative' ? 'Suggested relative' : 'Hint'));
      if (e.person && P[e.person]) k.append(personLink(e.person));
      else if (e.type === 'hint') k.append(el('span', { class: 'sub' }, 'general'));
      t.append(k, inputEntry(e));
      s.append(t);
    }
    const mh = modelHints();
    s.append(el('h2', {}, `Merged hints (${mh.length})`));
    if (!mh.length) s.append(el('p', { class: 'none' }, 'None yet.'));
    for (const h of mh) {
      const t = el('div', { class: 'panel' });
      const k = el('div', { class: 'head' }, el('span', { class: 'ident' }, h.id));
      if (h.person && P[h.person]) k.append(personLink(h.person)); else k.append(el('span', { class: 'sub' }, 'general'));
      t.append(k, modelEntry(h.text, [h.from, h.date, h.source, h.status, h.origin]));
      s.append(t);
    }
    f.append(s);
  }

  // Small, safe Markdown reader for the section texts: paragraphs, lists, **bold**, *italic*, `code`.
  function mdInline(text) {
    const parts = [];
    const STAR = String.fromCharCode(0x2217); // placeholder for an escaped asterisk
    const t = text.split(String.fromCharCode(92) + '*').join(STAR);
    const re = /[*][*]([^*]+)[*][*]|[*]([^*]+)[*]|`([^`]+)`/g;
    let i = 0, m;
    const raw = (x) => x.split(STAR).join('*');
    while ((m = re.exec(t))) {
      if (m.index > i) parts.push(raw(t.slice(i, m.index)));
      parts.push(m[1] !== undefined ? el('strong', {}, raw(m[1])) : m[2] !== undefined ? el('em', {}, raw(m[2])) : el('code', {}, raw(m[3])));
      i = re.lastIndex;
    }
    if (i < t.length) parts.push(raw(t.slice(i)));
    return parts;
  }
  function mdBlock(text) {
    const out = el('div', { class: 'md' });
    const blocks = []; // {kind: 'p' | 'li' | 'blank', depth, text}
    for (const line of String(text || '').split('\n')) {
      const m = /^( *)(?:-|[0-9]+[.]) +(.*)$/.exec(line);
      if (m) blocks.push({ kind: 'li', depth: Math.floor(m[1].length / 2), text: m[2] });
      else if (!line.trim()) blocks.push({ kind: 'blank' });
      else if (blocks.length && blocks[blocks.length - 1].kind !== 'blank') blocks[blocks.length - 1].text += ' ' + line.trim();
      else blocks.push({ kind: 'p', text: line.trim() });
    }
    const stack = [];
    for (const b of blocks) {
      if (b.kind === 'blank') continue;
      if (b.kind === 'p') { stack.length = 0; out.append(el('p', {}, mdInline(b.text))); continue; }
      while (stack.length > b.depth + 1) stack.pop();
      while (stack.length < b.depth + 1) {
        const ul = el('ul');
        const parent = stack.length ? (stack[stack.length - 1].lastElementChild || stack[stack.length - 1]) : out;
        parent.append(ul);
        stack.push(ul);
      }
      stack[stack.length - 1].append(el('li', {}, mdInline(b.text)));
    }
    return out;
  }
  function researchPage(f) {
    const s = el('div', { class: 'page' });
    s.append(el('p', { class: 'sub' }, 'Excerpts from the research notes of this project and the list of sources. Read-only.'));
    if (Z.privacy) s.append(el('p', { class: 'none' }, 'Privacy mode does not filter these texts – check them before showing this tab to others.'));
    const known = new Set(lineages.map((l) => l.id));
    for (const [k, name] of [[null, 'Overview'], ...lineages.map((l) => [l.id, 'Lineage ' + (l.name || l.id)])]) {
      const g = Z.model.sections.filter((a) => (known.has(a.lineage) ? a.lineage : null) === k);
      if (!g.length) continue;
      s.append(el('h2', {}, name));
      for (const a of g) s.append(el('details', { class: 'panel section' }, el('summary', {}, a.title || a.heading || a.id), mdBlock(a.text), el('span', { class: 'citation' }, a.file)));
    }
    if (!Z.model.sections.length) s.append(el('p', { class: 'none' }, 'No excerpts from notes files in this project.'));
    s.append(el('h2', {}, 'Sources'));
    if (!Z.model.sources.length) s.append(el('p', { class: 'none' }, 'No sources listed yet.'));
    for (const q of Z.model.sources) s.append(el('div', { class: 'panel' }, el('strong', {}, q.title || q.short || q.id), q.url ? el('span', { class: 'citation' }, q.url) : null, q.note ? el('p', { class: 'sub' }, q.note) : null));
    f.append(s);
  }

  // ---------- search, theme, privacy, start ----------
  function setupSearch() {
    const input = $('search'), results = $('results');
    let active = -1; // the result picked with the arrow keys
    const options = () => [...results.querySelectorAll('[role="option"]')];
    const unfold = (on) => { results.hidden = !on; input.setAttribute('aria-expanded', String(on)); if (!on) pick(-1); };
    const pick = (i) => {
      const o = options();
      active = i < 0 || !o.length ? -1 : i % o.length;
      o.forEach((x, n) => x.setAttribute('aria-selected', String(n === active)));
      if (active < 0) { input.removeAttribute('aria-activedescendant'); return; }
      input.setAttribute('aria-activedescendant', o[active].id);
      o[active].scrollIntoView({ block: 'nearest' });
    };
    const show = () => {
      const q = norm(input.value.trim());
      Z.search = input.value;
      clear(results);
      if (q && Z.model) {
        const hits = Z.model.persons.filter((p) => searchHits(p, q)).slice(0, 12);
        hits.forEach((p, i) => results.append(el('li', { role: 'option', id: 'result-' + i, 'data-id': p.id, 'aria-selected': 'false', on: { mousedown: (e) => { e.preventDefault(); unfold(false); found(p.id); } } },
          shownName(p), ' ', el('small', {}, [relationLabel(p), bornAs(p), lifeLine(p)].filter(Boolean).join(' · ')))));
        if (!hits.length) results.append(el('li', { role: 'presentation' }, el('small', { role: 'status' }, 'Nobody found with this name.')));
        unfold(true);
      } else unfold(false);
      if (Z.model) drawArea();
    };
    const onChart = (id) => nodes.some((n) => n.id === id);
    const found = (id) => {
      if (Z.tab === 'tree' && !onChart(id)) {
        // folded away in a side branch or behind a closed ancestor: open the way there; otherwise re-centre
        if (reveal(id)) drawArea();
        if (!onChart(id)) recentre(id);
      }
      select(id, true);
    };
    input.addEventListener('input', show);
    input.addEventListener('focus', () => { if (input.value.trim()) unfold(true); });
    input.addEventListener('blur', () => unfold(false));
    input.addEventListener('keydown', (e) => {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && options().length) {
        e.preventDefault();
        if (results.hidden) unfold(true);
        pick(e.key === 'ArrowDown' ? active + 1 : (active < 0 ? options().length : active) - 1 + options().length);
      } else if (e.key === 'Enter' && Z.model) {
        const q = norm(input.value.trim());
        const chosen = active >= 0 ? options()[active].dataset.id : null;
        const p = chosen ? P[chosen] : q && Z.model.persons.find((x) => searchHits(x, q));
        if (p) { unfold(false); found(p.id); }
      } else if (e.key === 'Escape') { e.stopPropagation(); input.value = ''; show(); }
    });
  }
  function setupTheme() {
    const w = document.documentElement;
    const g = recall('kintree.theme');
    if (g === 'light' || g === 'dark') w.dataset.theme = g;
    $('theme').addEventListener('click', () => {
      const dark = w.dataset.theme ? w.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
      w.dataset.theme = dark ? 'light' : 'dark';
      remember('kintree.theme', w.dataset.theme);
    });
  }
  function setupPrivacy() {
    $('privacy').addEventListener('click', () => {
      Z.privacy = !Z.privacy;
      remember('kintree.privacy', Z.privacy ? 'on' : 'off');
      $('search').value = ''; Z.search = '';
      if (Z.model) drawAll();
    });
  }

  // Esc closes the detail panel (a narrow screen) and leads back to the person in the tree or the list.
  document.addEventListener('keydown', (e) => {
    const d = $('detail');
    if (e.key === 'Escape' && (d.contains(document.activeElement) || (narrow.matches && d.classList.contains('open')))) closeDetail();
  });
  // Printing: the tree is scaled to the width of a landscape page and runs on over as many pages as it is tall.
  const PRINT_WIDTH = 960;
  window.addEventListener('beforeprint', () => {
    if (!world || !canvas || Z.tab !== 'tree') return;
    const k = Math.min(1, PRINT_WIDTH / bounds.width);
    world.style.transform = 'none';
    world.style.zoom = k; // unlike a transform this also shrinks the space the chart takes, so no empty pages follow
  });
  window.addEventListener('afterprint', () => { if (world) { world.style.zoom = ''; applyView(); } });

  setupTheme();
  setupPrivacy();
  setupSearch();
  $('reload').addEventListener('click', () => load(false));
  load(true);
})();
