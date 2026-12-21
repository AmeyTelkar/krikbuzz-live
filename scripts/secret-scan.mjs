import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd();
const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  'playwright-report',
  'test-results',
]);
const IGNORE_FILES = new Set([
  'package-lock.json',
  '.env.example',
  'Krikbuzz-Live-Antigravity-FINALClaude.md',
  'Krikbuzz-Live-Final-Prompt.md',
  'secret-scan.mjs',
]);

const SECRET_PATTERNS = [
  { name: 'AWS Access Key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Google API Key', regex: /\bAIza[0-9A-Za-z\-_]{35}\b/ },
  { name: 'OpenAI / Groq Key', regex: /\b(?:sk|gsk)_[0-9A-Za-z]{20,}\b|\bsk-[0-9A-Za-z]{32,}\b/ },
  { name: 'GitHub Token', regex: /\bgh[pousr]_[0-9A-Za-z]{30,}\b/ },
  { name: 'Private Key Block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

// Try gitleaks first if installed on PATH
const gitleaksCheck = spawnSync('gitleaks', ['version'], { stdio: 'ignore' });
if (gitleaksCheck.status === 0) {
  const res = spawnSync('gitleaks', ['detect', '--source', ROOT, '--no-git', '--redact'], {
    stdio: 'inherit',
  });
  process.exit(res.status ?? 0);
}

const findings = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name));
    } else {
      if (IGNORE_FILES.has(entry.name)) continue;
      if (/\.(png|jpg|jpeg|svg|woff2?|ttf|ico|webp)$/i.test(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.name === '.env') {
        const tracked = spawnSync('git', ['ls-files', '--error-unmatch', path.relative(ROOT, fullPath)], {
          stdio: 'ignore',
        });
        if (tracked.status === 0) {
          findings.push({ file: path.relative(ROOT, fullPath), rule: 'Committed .env file present' });
        }
        continue;
      }
      const stat = fs.statSync(fullPath);
      if (stat.size > 1024 * 1024) continue;
      const content = fs.readFileSync(fullPath, 'utf8');
      for (const pat of SECRET_PATTERNS) {
        if (pat.regex.test(content)) {
          findings.push({ file: path.relative(ROOT, fullPath), rule: pat.name });
        }
      }
    }
  }
}

walk(ROOT);
if (findings.length > 0) {
  console.error('SECRET SCAN FAILED:');
  for (const f of findings) {
    console.error(`  - ${f.file}: ${f.rule}`);
  }
  process.exit(1);
}
console.info('Secret scan passed (built-in pattern scanner; gitleaks not installed on PATH).');
