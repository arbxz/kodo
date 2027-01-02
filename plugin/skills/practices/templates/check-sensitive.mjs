#!/usr/bin/env node
// Finds secrets and personal information in a git repository (arbxz-practices).
// Usage: node scripts/check-sensitive.mjs [--history] [--saved] [--commits <rev-range>...]
//   no option   every file git tracks, plus new files it doesn't ignore
//   --history   those files, and everything ever committed on any branch, tag or stash
//   --saved     those files, and the ignored ones on this disk (.env, logs, exports, build output). What's found
//               there is listed but doesn't fail the check: an ignored .env is where secrets belong
//   --commits   only what these commits add, e.g. origin/main..HEAD (the pre-push hook uses this)
// It never prints what it found, only the kind and the place, so its output can go in a ticket.
// Exits 1 when something is committed, or about to be, that shouldn't be.
// sensitive-allow.json (optional): { "allow": [{ "path": "docs/contact.md", "kind": "email", "reason": "..." }] }
//   "path" is a file or folder. Personal kinds may leave it out to accept the kind everywhere; secrets may not.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createInterface } from 'node:readline';

const ROTATE = 'replace it at the provider first (a pushed secret is compromised, deleting the line does not help), then read the new one from an ignored .env';
const KINDS = {
  'private-key': { secret: true, what: 'private key', fix: ROTATE },
  'api-key': { secret: true, what: 'API key or token', fix: ROTATE },
  'url-password': { secret: true, what: 'password inside a URL', fix: ROTATE },
  password: { secret: true, what: 'hard-coded password or secret', fix: ROTATE },
  'secret-file': { secret: true, what: 'file that usually holds secrets or private data', fix: 'git rm --cached it and add it to .gitignore. Replace whatever secrets it holds' },
  'payment-card': { what: 'payment card number', fix: "remove it, and use the payment provider's test numbers" },
  iban: { what: 'bank account number (IBAN)', fix: 'remove it, or read it from configuration' },
  email: { what: 'email address', fix: "use a role address or an example.com one. If it's published on purpose, allow it" },
  phone: { what: 'phone number', fix: "remove it. If it's published on purpose, allow it" },
  'home-path': { what: "path with someone's user name", fix: 'use a relative path, ~ or $HOME' },
  'commit-email': { what: 'commits whose author or committer email is not a noreply one', fix: 'git config user.email <id>+<login>@users.noreply.github.com for new commits' },
};

const die = (msg) => { console.error(`check-sensitive: ${msg}`); process.exit(2); };
const args = process.argv.slice(2);
const at = args.indexOf('--commits');
const ranges = at < 0 ? null : args.splice(at).slice(1);
if (ranges && !ranges.length) die('--commits needs a revision range, e.g. origin/main..HEAD');
const unknown = args.find((a) => !['--history', '--saved'].includes(a));
if (unknown) die(`unknown option ${unknown}`);
if (ranges && args.length) die('--commits goes on its own');
const history = args.includes('--history');
const saved = args.includes('--saved');

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });
try {
  process.chdir(git('rev-parse', '--show-toplevel').trim());
} catch {
  die('not a git repository');
}

const CONFIG = 'sensitive-allow.json';
let allow = [];
if (fs.existsSync(CONFIG)) {
  try { allow = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).allow ?? []; } catch { die(`${CONFIG} is not valid JSON`); }
}
for (const a of allow) {
  if (!a.reason) die(`${CONFIG}: every entry needs a "reason"`);
  if (a.kind && !Object.hasOwn(KINDS, a.kind)) die(`${CONFIG}: unknown kind "${a.kind}", use one of ${Object.keys(KINDS).join(', ')}`);
  if (!a.path && (!a.kind || KINDS[a.kind].secret)) die(`${CONFIG}: an entry without a "path" needs a personal "kind" (secrets are accepted one path at a time)`);
}
const allowed = (kind, file) => allow.some((a) => {
  if (a.kind && a.kind !== kind) return false;
  if (!a.path) return true;
  const p = a.path.replace(/\/+$/, '');
  return file === p || file.startsWith(`${p}/`);
});

// ---- What counts ----

// Made-up values in docs and tests, and references to a value kept elsewhere.
const PLACEHOLDER = /ex[ae]mple|changeme|change[-_]me|placeholder|replace|your[-_]|redacted|dummy|sample|fake|insert|x{4}|\*{3}|\.{3}|1234567|abcdef|[<>{}$]/i;
const entropy = (s) => {
  const n = {};
  for (const c of s) n[c] = (n[c] ?? 0) + 1;
  return -Object.values(n).reduce((sum, k) => sum + (k / s.length) * Math.log2(k / s.length), 0);
};
const real = (s, bits = 3) => !PLACEHOLDER.test(s) && entropy(s) >= bits;

const TOKENS = new RegExp(`(?<![A-Za-z0-9_])(?:${[
  '(?:AKIA|ASIA)[0-9A-Z]{16}', // AWS
  'gh[pousr]_[A-Za-z0-9]{36,}', 'github_pat_[A-Za-z0-9_]{60,}', 'glpat-[\\w-]{20,}',
  '(?:sk|rk)_live_[A-Za-z0-9]{16,}', 'whsec_[A-Za-z0-9+/]{24,}', // Stripe
  'sk-(?:ant-|proj-|svcacct-)?[\\w-]{32,}', // Anthropic, OpenAI
  'AIza[\\w-]{35}', 'GOCSPX-[\\w-]{28}', // Google
  'xox[abeoprs]-[A-Za-z0-9-]{20,}', 'npm_[A-Za-z0-9]{36}', 'pypi-[\\w-]{50,}', 'hf_[A-Za-z0-9]{30,}',
  'SG\\.[\\w-]{20,}\\.[\\w-]{40,}', 're_[A-Za-z0-9]{6,}_[A-Za-z0-9]{20,}', 'key-[0-9a-f]{32}', // SendGrid, Resend, Mailgun
  'sbp_[0-9a-f]{40}', 'sb_secret_[\\w-]{20,}', 'dop_v1_[0-9a-f]{64}', 'shp(?:at|ss|ca|pa)_[0-9a-fA-F]{32}',
  'vercel_blob_rw_[A-Za-z0-9_]{20,}', 'AGE-SECRET-KEY-1[0-9A-Z]{58}', '\\d{8,10}:AA[\\w-]{33}', // Telegram
].join('|')})`, 'g');
const HOOK = /hooks\.slack\.com\/services\/T\w+\/B\w+\/\w{20,}|discord(?:app)?\.com\/api\/webhooks\/\d{15,}\/[\w-]{50,}/g;
const JWT = /(?<![\w-])eyJ[\w-]{10,}\.(eyJ[\w-]{10,})\.[\w-]{20,}/g;
const KEY_BLOCK = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----(?!\s*["'`/)])/g; // not code that only looks for the header
const URL_PASSWORD = /(?<![a-z])[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@"'`]{0,80}:([^\s/@"'`]{3,100})@([\w.-]{1,200})/gi;
const ASSIGNED = /(?:passw(?:or)?d|pwd|passphrase|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|auth[_-]?key)[\w-]{0,20}["']?\s{0,5}(?:=>|:=|[:=])\s{0,5}(?:(["'`])([^"'`\s]{10,200})\1|([^\s"'`,;()[\]]{10,200})\s*$)/gi;
const EMAIL = /(?<![\w.%+/:@-])([\w.%+-]{2,64})@((?:[a-z0-9-]{1,63}\.){1,5}([a-z]{2,24}))(?![\w@-])/gi;
const PHONE = /(?<![\w+.)/-])\+[1-9](?:[ .-]?\(?\d{1,5}\)?){2,6}(?![\w-])/g;
const IBAN = /(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?(?![A-Za-z0-9])/g;
const CARD = /(?<![\d.-])(?:\d{4}([ -])\d{4}\1\d{4}\1\d{4}|3[47]\d{2}([ -])\d{6}\2\d{5})(?![\d.-])/g;
const HOME = /(?:\/Users\/|[A-Z]:\\{1,2}Users\\{1,2})([A-Za-z0-9][\w.-]+)(?=[/\\])|\/home\/([a-z_][\w-]*)\/(?=\.|projects?\b|dev\b|code\b|src\b|work\b|repos?\b|git\b|Desktop\b|Documents\b|Downloads\b)/g;

// Addresses that belong to no one in particular.
const ROLE = /^(?:.*no-?reply.*|info|hello|hi|hey|contact|support|help|admin|sales|team|office|press|privacy|legal|security|abuse|postmaster|webmaster|billing|orders?|careers|jobs|git|test(?:er|ing)?\d*|user(?:name)?\d*|you(?:r.*)?|me|name|email|mail|someone|nobody|foo|bar|(?:john|jane)(?:\.?doe)?|alice|bob)$/i;
const NOT_A_MAIL_DOMAIN = /(?:^|\.)(?:example(?:\.\w+)*|test|invalid|local|localhost|internal|(?:your|my)?-?(?:domain|company|site|email)\.\w+|acme\.\w+|sentry\.io|noreply\.github\.com)$/i;
const FILE_TLD = /^(?:png|jpe?g|webp|avif|gif|svg|ico|css|scss|m?[jt]sx?|cjs|json|html?|vue|py|sh|md|ya?ml|toml|lock|txt|map|woff2?|service|target|git)$/i;
const ANYONE = /^(?:user(?:name)?|you(?:r.*)?|me|name|someone|runner.*|shared|public|default|node|ubuntu|root|app|vscode|dev|x+|foo|bar|test(?:er)?|example|admin.*|container.*|alice|bob|jane|john|dana|sam)$/i;

const luhn = (s) => {
  const d = s.replace(/\D/g, '').split('').reverse().map(Number);
  return d.reduce((sum, n, i) => sum + (i % 2 ? (n > 4 ? n * 2 - 9 : n * 2) : n), 0) % 10 === 0;
};
const TEST_CARDS = /^(?:42424242|40000|55555555|5105105|5200828|2223003|3782822|3714496|6011111|6011000|6011601|41111111|(\d)\1+$)/;
const IBAN_LENGTH = { AT: 20, BE: 16, CH: 21, DE: 22, DK: 18, ES: 24, FI: 18, FR: 27, GB: 22, GR: 27, IE: 22, IT: 27, LU: 20, MC: 27, MU: 30, NL: 18, NO: 15, PL: 28, PT: 25, SE: 24, AE: 23, SA: 24, TR: 26 };
const isIban = (raw) => {
  const s = raw.replace(/ /g, '');
  if (s.length !== IBAN_LENGTH[s.slice(0, 2)]) return false;
  let rest = 0;
  for (const c of s.slice(4) + s.slice(0, 4)) for (const n of String(parseInt(c, 36))) rest = (rest * 10 + Number(n)) % 97;
  return rest === 1;
};
// Supabase's "anon" JWT is meant to be public. Its service_role one opens the whole database.
const isPublicJwt = (payload) => {
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).role === 'anon'; } catch { return false; }
};

const base = (file) => file.slice(file.lastIndexOf('/') + 1);
const ENV_TEMPLATE = /\.(?:example|sample|template|dist|defaults?)$/i;
const isSecretFile = (file) => {
  const b = base(file);
  if (ENV_TEMPLATE.test(b) || b === 'debug.keystore') return false;
  return /^\.env(?:\.local|\.prod(?:uction)?|\.staging|\..+\.local)?$|^\.(?:netrc|pgpass|htpasswd)$|^id_(?:rsa|dsa|ecdsa|ed25519)$|\.(?:p12|pfx|p8|jks|keystore|kdbx|ovpn|ppk|har|sqlite3?|db|dump)$/i.test(b);
};
const GENERATED = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lock|cargo\.lock|poetry\.lock|uv\.lock|composer\.lock|gemfile\.lock|podfile\.lock|go\.sum|licen[cs]e[^/]*|notice[^/]*|third[-_]party[^/]*)$|\.(?:min\.(?:js|css)|map|svg)$|(?:^|\/)(?:dist|build|out|vendor|\.next|\.output|\.astro)\//i;
const TESTS = /(?:^|\/)(?:__tests__|__mocks__|tests?|e2e|spec|fixtures?|stories)\/|[._-](?:test|spec|stories)\.\w+$/i;
// Files where an unquoted value after "=" or ":" is a literal, not code.
const PLAIN = /(?:^|\/)\.env[^/]*$|\.(?:env|ya?ml|ini|cfg|conf|properties|toml|tfvars)$/i;
const LONG_LINE = 5000;

/** Calls hit(kind, value) for everything sensitive in one line of `file`. */
function scan(line, file, hit) {
  const each = (re, fn) => { for (const m of line.matchAll(re)) fn(m); };
  each(KEY_BLOCK, () => hit('private-key', file)); // every key starts with the same line, so tell them apart by file
  each(TOKENS, (m) => { if (real(m[0])) hit('api-key', m[0]); });
  each(HOOK, (m) => { if (real(m[0])) hit('api-key', m[0]); });
  each(JWT, (m) => { if (!isPublicJwt(m[1]) && real(m[0])) hit('api-key', m[0]); });
  if (line.length > LONG_LINE || GENERATED.test(file)) return; // minified or generated: the rest would be noise
  const inTests = TESTS.test(file);
  each(URL_PASSWORD, (m) => {
    if (inTests || PLACEHOLDER.test(m[1]) || /^(?:localhost|127\.|0\.0\.0\.0|host\b|db$|postgres$|mysql$|redis$|mongo$)|example/i.test(m[2])) return;
    if (!/^(?:pass(?:word)?|pwd|secret|postgres|root|user|token)$/i.test(m[1])) hit('url-password', m[1]);
  });
  if (!inTests) {
    each(ASSIGNED, (m) => {
      const value = m[2] ?? (PLAIN.test(file) ? m[3] : undefined);
      // A random value mixes letters and digits. Names, paths and CSS classes don't, or have separators.
      if (value && /\d/.test(value) && /[a-z]/i.test(value) && !/^[a-z]+:\/\/|^[./@#]|process\.|env[.(]/i.test(value) && !/^[a-z]+(?:[-_.:/][a-z0-9]+)+$/.test(value) && real(value, 3.2)) hit('password', value);
    });
  }
  each(CARD, (m) => { const d = m[0].replace(/\D/g, ''); if (/^(?:4|5[1-5]|2[2-7]|3[47]|6)/.test(d) && luhn(d) && !TEST_CARDS.test(d)) hit('payment-card', d); });
  each(IBAN, (m) => { if (isIban(m[0]) && !/0{8}|12345678/.test(m[0])) hit('iban', m[0].replace(/ /g, '')); });
  each(EMAIL, (m) => { if (!ROLE.test(m[1]) && !NOT_A_MAIL_DOMAIN.test(m[2]) && !FILE_TLD.test(m[3]) && !PLACEHOLDER.test(m[0])) hit('email', m[0].toLowerCase()); });
  each(PHONE, (m) => { const d = m[0].replace(/\D/g, ''); if (d.length >= 9 && d.length <= 15 && !/555|1234|0{5}|(\d)\1{5}/.test(d)) hit('phone', d); });
  each(HOME, (m) => { const who = m[1] ?? m[2]; if (!ANYONE.test(who) && !PLACEHOLDER.test(who)) hit('home-path', who); });
}

// ---- Where to look ----

const list = (...a) => git('ls-files', '-z', ...a).split('\0').filter(Boolean);
const MAX_FILE = 20e6;
const unread = [];
const seen = new Set(); // kind + value, so history only reports what the files didn't
const found = new Map(); // one entry per place, kind and file
let accepted = 0;

function add(where, kind, file, spot, value) {
  seen.add(`${kind}\0${value}`);
  if (allowed(kind, file)) { accepted++; return; }
  const key = `${where}\0${kind}\0${file}`;
  const f = found.get(key) ?? { where, kind, file, spots: new Set() };
  f.spots.add(spot);
  found.set(key, f);
}

function scanFile(file, where) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || !stat.size) return false;
  if (isSecretFile(file)) add(where, 'secret-file', file, '', file);
  if (stat.size > MAX_FILE) { unread.push(file); return true; }
  let data;
  try { data = fs.readFileSync(file); } catch { unread.push(file); return true; }
  if (data.subarray(0, 8000).includes(0)) return true; // binary
  data.toString('utf8').split('\n').forEach((line, i) => scan(line, file, (kind, value) => {
    if (where === 'saved' && kind === 'home-path') return; // every log and report has those, and they stay here
    add(where, kind, file, i + 1, value);
  }));
  return true;
}

/** Reads the lines that commits add, oldest sighting last, so the commit that introduced a value wins. */
async function scanCommits(revs) {
  const first = new Map();
  const note = (kind, file, sha, line, value) => {
    if (!seen.has(`${kind}\0${value}`)) first.set(`${kind}\0${value}`, { kind, file, sha, line, value });
  };
  const child = spawn('git', ['-c', 'core.quotePath=false', 'log', ...revs, '--cc', '-p', '--unified=0', '--no-color', '--no-renames', '--no-ext-diff', '--no-textconv',
    '--no-show-signature', '--src-prefix=a/', '--dst-prefix=b/', '--format=%x01%h%x00%ae%x00%ce%n%B%x02'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  const closed = new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
  const name = (s) => s.replace(/\t$/, '').replace(/^"(.*)"$/, '$1').replace(/^b\//, '');
  let sha = '';
  let mode = 'header';
  let file = '';
  let line = 0;
  let parents = 1;
  let commits = 0;
  const addFile = (f) => { file = f; if (isSecretFile(f)) note('secret-file', f, sha, '', f); };
  for await (const text of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
    if (text.startsWith('\x01')) {
      const [h, author, committer] = text.slice(1).split('\0');
      sha = h;
      commits++;
      mode = 'message';
      if ([author, committer].some((e) => e && !/noreply|@example\.|\.local$|\.invalid$/i.test(e))) note('commit-email', '(commits)', sha, '', sha);
    } else if (mode === 'message') {
      if (text.startsWith('\x02')) mode = 'header';
      else scan(text.replace('\x02', ''), '(commit message)', (kind, value) => note(kind, '(commit message)', sha, '', value));
      if (text.endsWith('\x02')) mode = 'header';
    } else if (text.startsWith('diff --')) mode = 'header';
    else if (text.startsWith('@@')) {
      mode = 'hunk';
      parents = text.match(/^@+/)[0].length - 1;
      line = Number(text.match(/\+(\d+)/)?.[1] ?? 0);
    } else if (mode === 'header') {
      if (text.startsWith('+++ ') && text !== '+++ /dev/null') addFile(name(text.slice(4)));
      const binary = text.match(/^Binary files .* and ("?b\/.*) differ$/);
      if (binary) addFile(name(binary[1]));
    } else if (!text.slice(0, parents).includes('-') && !text.startsWith('\\')) {
      if (text.slice(0, parents).includes('+')) {
        const n = line;
        scan(text.slice(parents), file, (kind, value) => note(kind, file, sha, n, value));
      }
      line++;
    }
  }
  if (await closed) die(`git log failed: ${stderr.trim().split('\n')[0]}`);
  for (const f of first.values()) add('history', f.kind, f.file, `${f.sha}${f.line ? `:${f.line}` : ''}`, f.value);
  return commits;
}

// Downloaded packages and caches: not this project's files. Build output stays in, since it gets published.
const NOT_OURS = /(?:^|\/)(?:node_modules|\.git|\.venv|venv|__pycache__|target|Pods|DerivedData|\.gradle|\.cache|\.turbo|\.nx|\.pnpm-store|\.yarn|cache)\//;

let checked = 0;
let commits = 0;
if (ranges) {
  for (const r of ranges) commits += await scanCommits(r.split(' ').filter(Boolean));
} else {
  for (const f of new Set([...list(), ...list('-o', '--exclude-standard').filter((f) => !NOT_OURS.test(f))])) if (scanFile(f, 'files')) checked++;
  if (history) {
    if (git('rev-parse', '--is-shallow-repository').trim() === 'true') die('this is a shallow clone, so its history is incomplete: run git fetch --unshallow first');
    commits = await scanCommits(['--all']);
  }
  if (saved) {
    // git names an ignored folder without listing what's in it, so node_modules is never walked.
    const queue = list('-o', '-i', '--exclude-standard', '--directory');
    for (let f = queue.pop(); f; f = queue.pop()) {
      if (NOT_OURS.test(f)) continue;
      if (!f.endsWith('/')) { if (scanFile(f, 'saved')) checked++; continue; }
      let entries;
      try { entries = fs.readdirSync(f, { withFileTypes: true }); } catch { unread.push(f); continue; }
      if (entries.some((e) => e.name === '.git')) continue; // another checkout, e.g. a git worktree: run the check there
      for (const e of entries) queue.push(f + e.name + (e.isDirectory() ? '/' : ''));
    }
  }
}

// ---- Report ----

const order = Object.keys(KINDS);
const all = [...found.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.file.localeCompare(b.file));
const TITLES = {
  files: 'In the files git has, or would add',
  history: ranges ? 'In the commits being checked' : 'In the history only (deleted since, but anyone with the repository can read it)',
  saved: 'Saved on this computer and ignored by git (fine for a .env, worth a look for anything else)',
};
for (const where of ['files', 'history', 'saved']) {
  const group = all.filter((f) => f.where === where);
  if (!group.length) continue;
  console.error(`\n${TITLES[where]}:`);
  for (const kind of order) {
    const same = group.filter((f) => f.kind === kind);
    if (!same.length) continue;
    console.error(`\n  ${KINDS[kind].what} [${kind}]`);
    for (const f of same) {
      const spots = [...f.spots].filter(Boolean);
      const shown = spots.slice(0, 5).join(', ') + (spots.length > 5 ? ` and ${spots.length - 5} more` : '');
      const label = where === 'history' ? 'commit ' : 'line ';
      console.error(`    ${f.file}${shown ? `  ${label}${shown}` : ''}`);
    }
    if (where !== 'saved') console.error(`    fix: ${KINDS[kind].fix}`);
  }
}
if (unread.length) console.error(`\nNot read (over ${MAX_FILE / 1e6} MB, or no permission): ${unread.join(', ')}`);

const failing = all.filter((f) => f.where !== 'saved');
const scope = [checked && `${checked} files`, commits && `${commits} commits`].filter(Boolean).join(' and ') || 'nothing new';
const tail = accepted ? `, ${accepted} accepted in ${CONFIG}` : '';
if (failing.length) {
  console.error(`\ncheck-sensitive: ${failing.length} to sort out in ${scope}${tail}. The values are left out on purpose.`);
  console.error(`To accept one that's public on purpose, add its path, kind and a reason to "allow" in ${CONFIG}.`);
  process.exitCode = 1;
} else console.log(`check-sensitive: ${scope} checked, ok${tail}`);
