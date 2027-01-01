import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

// Environment secrets are never printed or included in release output.

function run(command,args,label){
  return new Promise(resolve=>{
    const child=spawn(command,args,{stdio:'inherit',env:process.env});
    child.once('error',error=>{process.stderr.write(`${label} could not start: ${error.message}\n`);resolve(1);});
    child.once('close',code=>resolve(code??1));
  });
}

const steps=[
  ['source syntax',[process.execPath,['scripts/check-source.mjs']]],
];
if(String(process.env.DATABASE_URL??'').trim())steps.push(['fresh PostgreSQL migrations and synthetic database journey',[process.execPath,['scripts/run-database-migrations.mjs']]]);
else process.stdout.write('\nDATABASE INTEGRATION: NOT RUN. Supply DATABASE_URL for a disposable PostgreSQL database; no live database was contacted.\n');
process.stdout.write('AUTOMATED TESTS: Run `npm test` separately; GitHub quality CI runs this gate before the database journey.\n');

let failed=false;
for(const [label,[command,args]] of steps){
  process.stdout.write(`\n=== ${label.toUpperCase()} ===\n`);
  const status=await run(command,args,label);
  if(status!==0){process.stderr.write(`${label} failed with exit status ${status}\n`);failed=true;}
}

process.stdout.write('\n=== REPRODUCIBILITY AND DEPLOYMENT ===\n');
process.stdout.write(`package-lock.json: ${existsSync('package-lock.json')?'PRESENT':'MISSING'}\n`);
process.stdout.write(`Render Blueprint: ${existsSync('render.yaml')?'PRESENT':'MISSING'}\n`);
process.stdout.write('Render background worker: NOT INCLUDED; cost and security approval required before enabling.\n');

process.stdout.write('\n=== EXTERNAL RELEASE GATES ===\n');
for(const gate of [
  'Authenticated browser acceptance in two independent tenant accounts, including a company admin and employee',
  'Target-environment migration application, RLS and cross-tenant isolation verification',
  'Private object-storage upload, malware scan, quarantine, expiry and restore drill',
  'Always-running worker deployment with heartbeat, crash, lease expiry, retry, dead-letter and recovery exercise',
  'Live Gmail, Microsoft Graph and Meta WhatsApp delivery/replay tests with authorized test accounts',
  'Held-out Uganda document benchmark with independently verified ground-truth labels and calibrated confidence',
  'Accepted Uganda ASYCUDA declaration type, official XSD/code lists and customer-approved CSV template',
  'Backup restoration, production rollback rehearsal and customer acceptance evidence',
])process.stdout.write(`BLOCKED UNTIL VERIFIED: ${gate}\n`);

if(failed){process.stderr.write('\nSOURCE ACCEPTANCE: FAILED. Do not deploy this build.\n');process.exitCode=1;}
else process.stdout.write('\nSOURCE ACCEPTANCE: PASSED. Production acceptance remains blocked by the external gates above.\n');
