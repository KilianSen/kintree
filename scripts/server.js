#!/usr/bin/env node
// Local server for the kintree view. No external dependencies.
//
//   node server.js [--project <dir>] [--port 4780] [--lan]
//
// - binds to 127.0.0.1 only; with --lan also reachable from the home network, behind a key (see below)
// - serves only the three files of the view and the data as JSON
// - writes only by appending lines to <project>/data/inputs.jsonl (answers, hints, suggested relatives)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { statusList, RELATIONS } = require('./defaults');

const HOST = '127.0.0.1';
const MAX_BODY = 20 * 1024;
const MAX_TEXT = 5000;
const MAX_NAME = 80;
const MAX_FIELD = 120;

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const flag = (name) => process.argv.includes('--' + name);
const PORT = Number(arg('port', process.env.KINTREE_PORT || 4780));
const PROJECT = path.resolve(arg('project', process.cwd()));
const DATA = path.join(PROJECT, 'data');
const MODEL = path.join(DATA, 'kintree.json');
const INPUTS = path.join(DATA, 'inputs.jsonl');
const WEB = path.join(__dirname, '..', 'web');

// ---- LAN mode (--lan) ---------------------------------------------------------
// Off by default. With --lan the server also listens on the home network, so that relatives can open the
// tree on their own phone or laptop. Other devices get in only with the key from the link printed at start;
// it is new on every start. Requests from this computer need no key. The connection is plain HTTP: use it
// on a network you trust, never on public Wi-Fi, and never forward the port to the internet.
const LAN = flag('lan');
const KEY = LAN ? crypto.randomBytes(9).toString('base64url') : null;
const COOKIE = 'kintree_key';
const KEY_HOURS = 12;
const MAX_STRIKES = 10, LOCK_MINUTES = 10;
const isPrivate = (ip) => new RegExp('^(10[.]|192[.]168[.]|172[.](1[6-9]|2[0-9]|3[01])[.]|169[.]254[.])').test(ip);
const isLoopback = (ip) => ip === '127.0.0.1' || ip === '::1';
const remote = (req) => String(req.socket.remoteAddress || '').replace(new RegExp('^::ffff:'), '');
const LAN_IPS = LAN ? Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal && isPrivate(a.address) && !a.address.startsWith('169.254.')).map((a) => a.address) : [];
const HOSTS = ['127.0.0.1', 'localhost', ...LAN_IPS].map((h) => `${h}:${PORT}`);

function keyMatches(given) {
  if (!KEY || typeof given !== 'string') return false;
  const a = Buffer.from(given), b = Buffer.from(KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function cookieKey(req) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return null;
}
const strikes = new Map(); // remote address -> { n, until }
const locked = (ip) => { const s = strikes.get(ip); return !!s && s.until > Date.now(); };
function strike(ip) {
  const s = strikes.get(ip) || { n: 0, until: 0 };
  s.n += 1;
  if (s.n >= MAX_STRIKES) { s.n = 0; s.until = Date.now() + LOCK_MINUTES * 60000; }
  strikes.set(ip, s);
}

// Version and project page of the plugin, for the link in the view. Taken from the plugin manifest, so a
// fork points to its own repository.
const ABOUT = (() => {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.claude-plugin', 'plugin.json'), 'utf8'));
    const url = typeof p.repository === 'string' && p.repository.startsWith('https://') ? p.repository : null;
    return { name: String(p.name || 'kintree'), version: typeof p.version === 'string' ? p.version : null, repository: url };
  } catch { return { name: 'kintree', version: null, repository: null }; }
})();

// Fixed list – a path is never built from the request.
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

function send(res, code, content, type) {
  const body = typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content);
  res.writeHead(code, { ...HEADERS, 'Content-Type': type || 'application/json; charset=utf-8' });
  res.end(body);
}
const fail = (res, code, text) => send(res, code, { error: text });

// The model as stored, with the default status vocabulary filled in when the project defines none.
function readModel() {
  const m = JSON.parse(fs.readFileSync(MODEL, 'utf8'));
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('not an object');
  m.statuses = statusList(m);
  return m;
}
function readInputs() {
  if (!fs.existsSync(INPUTS)) return [];
  const out = [];
  for (const line of fs.readFileSync(INPUTS, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* skip */ }
  }
  return out;
}

// Inputs are data: text only, control characters removed, length limited. Escaping is done by JSON when
// writing and by the view when showing (textContent).
function clean(value, max) {
  if (typeof value !== 'string') return '';
  const control = new RegExp('[' + [[0, 8], [11, 12], [14, 31], [127, 127], [0x2028, 0x2029]].map(([a, b]) => String.fromCharCode(a) + '-' + String.fromCharCode(b)).join('') + ']', 'g');
  const CR = String.fromCharCode(13), LF = String.fromCharCode(10);
  return value.replace(control, '').split(CR + LF).join(LF).split(CR).join(LF).trim().slice(0, max);
}

function hostAllowed(req) {
  return HOSTS.includes(String(req.headers.host || '').toLowerCase());
}
function originAllowed(req) {
  const o = req.headers.origin;
  if (!o) return false;
  // Same origin only: the page that sends the write must be the one this server delivered.
  return hostAllowed(req) && o === 'http://' + String(req.headers.host).toLowerCase();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); return; }
      parts.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { reject(new Error('not JSON')); }
    });
    req.on('error', reject);
  });
}

// A person by id; an id that was merged into another record leads to that record.
function findPerson(model, id) {
  const persons = Array.isArray(model.persons) ? model.persons : [];
  return persons.find((x) => x && x.id === id) || persons.find((x) => x && Array.isArray(x.mergedFrom) && x.mergedFrom.includes(id)) || null;
}

// The person a suggested relative hangs on: someone in the model, or a relative who was suggested earlier
// ("~" + the id of that input). If that input has been merged meanwhile, the person made from it.
function findRef(model, id) {
  const p = findPerson(model, id);
  if (p) return p.id;
  if (id.charAt(0) !== '~') return null;
  const made = (Array.isArray(model.persons) ? model.persons : []).find((x) => x && (x.inputId === id.slice(1) || (Array.isArray(x.inputIds) && x.inputIds.includes(id.slice(1)))));
  if (made) return made.id;
  return readInputs().some((e) => e && e.type === 'relative' && e.id === id.slice(1)) ? id : null;
}

function appendInput(entry) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.appendFileSync(INPUTS, JSON.stringify(entry) + '\n', 'utf8');
}
function newId() {
  const d = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  return `I-${d}-${crypto.randomBytes(3).toString('hex')}`;
}

async function handle(req, res) {
  if (!hostAllowed(req)) return fail(res, 403, 'Host not allowed');
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const route = url.pathname;

  // Another device: only in LAN mode, only from a private address, only with the key.
  const ip = remote(req);
  const local = isLoopback(ip);
  if (!local) {
    if (!LAN || !isPrivate(ip)) return fail(res, 403, 'Not allowed');
    if (locked(ip)) return fail(res, 429, 'Too many wrong keys – try again later');
    const given = url.searchParams.get('key');
    if (given !== null) {
      if (!keyMatches(given)) { strike(ip); return fail(res, 403, 'Wrong key'); }
      // Keep the key out of the address bar and the history: store it as a cookie and reload without it.
      res.writeHead(303, { ...HEADERS, Location: '/', 'Set-Cookie': `${COOKIE}=${KEY}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${KEY_HOURS * 3600}` });
      return res.end();
    }
    const kept = cookieKey(req);
    if (!keyMatches(kept)) {
      if (kept !== null) strike(ip);
      return send(res, 401, 'This family tree is private. Open it with the full link, including the key, that is shown on the computer it runs on.', 'text/plain; charset=utf-8');
    }
  }

  if (req.method === 'GET') {
    if (STATIC[route]) {
      const [file, type] = STATIC[route];
      return send(res, 200, fs.readFileSync(path.join(WEB, file)), type);
    }
    if (route === '/api/ping') return send(res, 200, local ? { service: 'kintree', project: PROJECT, lan: LAN } : { service: 'kintree' });
    if (route === '/api/data') {
      let model;
      try { model = readModel(); } catch (e) { return fail(res, 500, 'data/kintree.json is missing or not valid JSON: ' + e.message); }
      return send(res, 200, { model, inputs: readInputs(), about: ABOUT });
    }
    return fail(res, 404, 'Not found');
  }

  if (req.method === 'POST' && (route === '/api/answer' || route === '/api/hint')) {
    if (!originAllowed(req)) return fail(res, 403, 'Origin not allowed');
    if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return fail(res, 415, 'application/json expected');
    let b;
    try { b = await readBody(req); } catch (e) { return fail(res, 400, 'Request not readable: ' + e.message); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return fail(res, 400, 'Object expected');
    const text = clean(b.text, MAX_TEXT);
    if (!text) return fail(res, 400, 'Text is missing');
    let model;
    try { model = readModel(); } catch { return fail(res, 500, 'Data model not readable'); }
    const entry = { id: newId(), type: route === '/api/answer' ? 'answer' : 'hint', time: new Date().toISOString(), from: clean(b.from, MAX_NAME) || null, source: 'Family (web view)' };
    if (entry.type === 'answer') {
      const q = (model.questions || []).find((x) => x.id === b.question);
      if (typeof b.question !== 'string' || !q) return fail(res, 400, 'Unknown question');
      entry.question = q.id;
    } else if (b.person !== null && b.person !== undefined && b.person !== '') {
      const p = typeof b.person === 'string' ? findPerson(model, b.person) : null;
      if (!p) return fail(res, 400, 'Unknown person');
      entry.person = p.id;
    } else {
      entry.person = null;
    }
    entry.text = text;
    try { appendInput(entry); } catch (e) { return fail(res, 500, 'Saving failed: ' + e.message); }
    return send(res, 201, { saved: entry });
  }

  // A relative suggested by the family: structured, but still only a line of data for Claude to review.
  if (req.method === 'POST' && route === '/api/relative') {
    if (!originAllowed(req)) return fail(res, 403, 'Origin not allowed');
    if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return fail(res, 415, 'application/json expected');
    let b;
    try { b = await readBody(req); } catch (e) { return fail(res, 400, 'Request not readable: ' + e.message); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return fail(res, 400, 'Object expected');
    let model;
    try { model = readModel(); } catch { return fail(res, 500, 'Data model not readable'); }
    const pid = typeof b.person === 'string' ? findRef(model, b.person) : null;
    if (!pid) return fail(res, 400, 'Unknown person');
    if (typeof b.relation !== 'string' || !RELATIONS.includes(b.relation)) return fail(res, 400, 'Unknown relation');
    const part = (o, k) => clean(o && typeof o === 'object' ? o[k] : '', MAX_FIELD) || null;
    const name = { given: part(b.name, 'given'), surname: part(b.name, 'surname'), birthName: part(b.name, 'birthName') };
    if (!name.given && !name.surname) return fail(res, 400, 'Name is missing');
    const LIVING = { yes: true, no: false, unknown: null };
    const living = b.living === undefined || b.living === null ? null : typeof b.living === 'boolean' ? b.living : LIVING[b.living];
    if (living === undefined) return fail(res, 400, 'living must be yes, no or unknown');
    // How the new person is linked: the other parent of a child, the parents a sibling shares, married or not.
    const given = (v) => v !== undefined && v !== null && v !== '';
    let otherParent = null, shared = null, union = null;
    if (b.relation === 'child' && given(b.otherParent)) {
      const o = typeof b.otherParent === 'string' ? findRef(model, b.otherParent) : null;
      if (!o || o === pid) return fail(res, 400, 'Unknown other parent');
      otherParent = o;
    }
    if (b.relation === 'sibling') {
      shared = given(b.shared) ? b.shared : 'both';
      if (!['both', 'father', 'mother'].includes(shared)) return fail(res, 400, 'shared must be both, father or mother');
    }
    if (b.relation === 'partner') {
      union = given(b.union) ? b.union : 'partnership';
      if (!['marriage', 'partnership'].includes(union)) return fail(res, 400, 'union must be marriage or partnership');
    }
    const entry = {
      id: newId(), type: 'relative', time: new Date().toISOString(), from: clean(b.from, MAX_NAME) || null, source: 'Family (web view)',
      person: pid, relation: b.relation, otherParent, shared, union, name, sex: b.sex === 'm' || b.sex === 'f' ? b.sex : null, living,
      birth: { date: part(b.birth, 'date'), place: part(b.birth, 'place') },
      death: { date: part(b.death, 'date'), place: part(b.death, 'place') },
      note: clean(b.note, MAX_TEXT) || null,
    };
    try { appendInput(entry); } catch (e) { return fail(res, 500, 'Saving failed: ' + e.message); }
    return send(res, 201, { saved: entry });
  }

  return fail(res, 405, 'Method not allowed');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => { try { fail(res, 500, 'Server error: ' + e.message); } catch { /* connection already closed */ } });
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is in use. Is the view already running? http://${HOST}:${PORT}/ – otherwise choose another port with --port.`);
  else console.error(e.message);
  process.exit(1);
});
if (!fs.existsSync(MODEL)) {
  console.error(`No data model found: ${MODEL}\nGive the project folder with --project, or create one with: node kintree.js init`);
  process.exit(2);
}
if (LAN && !LAN_IPS.length) {
  console.error('LAN mode: no private network address found on this computer (not connected to a home network?). Start without --lan.');
  process.exit(4);
}
server.listen(PORT, LAN ? '0.0.0.0' : HOST, () => {
  console.log(`kintree view: http://${HOST}:${PORT}/`);
  if (LAN) {
    console.log('LAN mode is ON – other devices on this network can open the tree with this link (key included):');
    for (const a of LAN_IPS) console.log(`  http://${a}:${PORT}/?key=${KEY}`);
    if (LAN_IPS.length > 1) console.log('Several addresses: use the one of your Wi-Fi or Ethernet connection; the others belong to virtual adapters.');
    console.log(`The key is new on every start and a device keeps it for ${KEY_HOURS} hours. Anyone with the link can read the tree,`);
    console.log('including living people, and add answers, hints and suggested relatives. Plain HTTP: trusted home network only,');
    console.log('never public Wi-Fi, never port forwarding. Stop the server when you are done.');
  }
  console.log(`Project: ${PROJECT}`);
  console.log(`Inputs are appended to: ${INPUTS}`);
  console.log(`PID ${process.pid} – stop with Ctrl+C`);
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => server.close(() => process.exit(0)));
