import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
test('Phase 48 persists bounded, versioned structural analysis and restricts its RPC',async()=>{const sql=await readFile(new URL('../supabase/migrations/20261212095152_phase_48_format_sample_structural_analysis.sql',import.meta.url),'utf8');for(const fragment of ['analysis_status','analysis_result jsonb','analyzed_at','analysis_version','pg_column_size(p_analysis_result)>65536','for update','platform.format_sample_structural_analysis_saved','revoke all on function','to service_role'])assert.ok(sql.includes(fragment),`missing ${fragment}`);});
