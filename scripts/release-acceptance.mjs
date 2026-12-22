import { spawnSync } from 'node:child_process';

// This runner does not read, print, mutate or transmit environment secrets.

const steps = [
  ['source syntax', [process.execPath, ['scripts/check-source.mjs']]],
  ['automated tests', [process.execPath, ['--test']]],
];
let failed = false;
for (const [label, [command, args]] of steps) {
  process.stdout.write(`\n=== ${label.toUpperCase()} ===\n`);
  const result = spawnSync(command, args, { stdio: 'inherit', env: process.env });
  if (result.error) {
    process.stderr.write(`${label} could not start: ${result.error.message}\n`);
    failed = true;
  } else if (result.status !== 0) {
    process.stderr.write(`${label} failed with exit status ${result.status}\n`);
    failed = true;
  }
}
process.stdout.write('\n=== EXTERNAL RELEASE GATES ===\n');
for (const gate of [
  'Authenticated browser acceptance in two independent tenant accounts',
  'Live database migration and RLS verification in the target environment',
  'Private object-storage upload, malware scan, quarantine and restore drill',
  'Live Gmail, Microsoft Graph and Meta WhatsApp delivery/replay tests',
  'Worker crash, lease expiry, retry, dead-letter and recovery exercise',
  'Held-out Uganda document benchmark with independently verified labels',
  'Accepted Uganda ASYCUDA declaration type, XSD, code lists and customer CSV template',
  'Backup restoration and production rollback rehearsal',
]) process.stdout.write(`BLOCKED UNTIL VERIFIED: ${gate}\n`);
if (failed) {
  process.stderr.write('\nRELEASE ACCEPTANCE: FAILED. Do not deploy this build.\n');
  process.exitCode = 1;
} else {
  process.stdout.write('\nSOURCE ACCEPTANCE: PASSED. Production acceptance remains blocked by the external gates above.\n');
}
