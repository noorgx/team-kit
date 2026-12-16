/** Secret scan for anything the kit writes to a shared place (export back to the repo, release
 * bundles). Patterns cover the common key formats plus private keys; a match blocks the export
 * with the file and line, never the secret itself. */

export type Finding = { file: string; line: number; kind: string; preview: string };

const PATTERNS: [string, RegExp][] = [
  ['Anthropic API key', /sk-ant-[a-z0-9]{2,8}-[A-Za-z0-9_-]{20,}/],
  ['OpenAI API key', /sk-(?!ant-)(?:proj-)?[A-Za-z0-9_-]{32,}/],
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{50,}\b/],
  ['AWS access key id', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['Slack token', /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/],
  ['Atlassian API token', /\bATATT[A-Za-z0-9_=-]{40,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Stripe secret key', /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
  ['password in URL', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s@/]{6,}@[^\s]+/i],
];

/** Lines that only reference a variable are fine: "${GITHUB_TOKEN}", "$env:X", "<your-key>". */
const PLACEHOLDER = /\$\{[A-Z0-9_]+\}|\$env:|<[a-z-]+>|example|changeme|xxxx/i;

export function scanText(file: string, text: string): Finding[] {
  const out: Finding[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    // An exception is explicit and visible in review: a "teamkit-allow" marker on the same line.
    if (line.includes('teamkit-allow')) return;
    for (const [kind, re] of PATTERNS) {
      const m = line.match(re);
      if (m && !PLACEHOLDER.test(m[0])) {
        out.push({ file, line: i + 1, kind, preview: m[0].slice(0, 6) + '...' });
      }
    }
  });
  return out;
}
