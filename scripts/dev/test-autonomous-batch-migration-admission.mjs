import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const script='scripts/dev/apply-autonomous-batch-registry-dev.sh';
const base={PATH:process.env.PATH,HOME:process.env.HOME};
for(const [name,env,reason] of [
 ['no environment',{...base},'DEV_ENV_REQUIRED'],
 ['no explicit apply',{...base,APP_ENV:'development'},'EXPLICIT_DEV_APPLY_REQUIRED'],
 ['no DEV DB',{...base,APP_ENV:'development',BATCH_REGISTRY_DEV_APPLY:'YES'},'DEV_DATABASE_URL_REQUIRED'],
 ['PROD variable present',{...base,APP_ENV:'development',BATCH_REGISTRY_DEV_APPLY:'YES',SUPABASE_DATABASE_URL_DEV:'postgres://synthetic.invalid/dev',SUPABASE_DATABASE_URL:'postgres://synthetic.invalid/prod'},'PROD_DATABASE_VARIABLE_PRESENT_BLOCKED'],
]) test(name,()=>{const p=spawnSync('bash',[script],{env,encoding:'utf8'});assert.notEqual(p.status,0);assert.match(p.stdout+p.stderr,new RegExp(reason));});
