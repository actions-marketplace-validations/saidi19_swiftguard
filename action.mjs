import { appendFileSync } from 'node:fs';
import { runCheck } from './src/run.mjs';
import { github } from './src/github.mjs';
import { summary, terminal } from './src/report.mjs';

const env = process.env;
try {
  const requireSameTag = env.INPUT_REQUIRE_SAME_TAG?.trim().toLowerCase() || 'false';
  if (!['true', 'false'].includes(requireSameTag)) throw new Error('require_same_tag must be true or false');
  const verifyHosted = env.INPUT_VERIFY_HOSTED?.trim().toLowerCase() || 'false';
  if (!['true', 'false'].includes(verifyHosted)) throw new Error('verify_hosted must be true or false');
  const reject = env.INPUT_REJECT_APPLEDOUBLE?.trim().toLowerCase() || 'false';
  if (!['true', 'false'].includes(reject)) throw new Error('reject_appledouble must be true or false');
  const report = await runCheck({
    verifySignature: env.INPUT_VERIFY_SIGNATURE?.trim() || undefined,
    rejectAppleDouble: reject === 'true',
    verifyHosted: verifyHosted === 'true',
    requireSameTag: requireSameTag === 'true',
    archive: env.INPUT_ARCHIVE?.trim() || undefined,
    repo: env.INPUT_REPOSITORY?.trim(),
    file: env.INPUT_MANIFEST?.trim() || undefined,
    refs: (env.INPUT_REFS || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean),
    targets: (env.INPUT_TARGETS || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean),
  }, github({ token: env.INPUT_TOKEN }));
  console.log(terminal(report));
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary(report));
  if (env.GITHUB_OUTPUT) {
    for (const [key, value] of Object.entries(report.counts)) {
      appendFileSync(env.GITHUB_OUTPUT, key.toLowerCase() + '=' + value + '\n');
    }
    appendFileSync(env.GITHUB_OUTPUT, 'code=' + report.exitCode + '\n');
  }
  process.exitCode = report.exitCode;
} catch (error) {
  console.error('SwiftGuard: ' + error.message);
  process.exitCode = 3;
}
