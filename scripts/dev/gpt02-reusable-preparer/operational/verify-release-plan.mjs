// Offline verification, not an installer or SQL renderer. Fixture guards stay intact.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const manifest=JSON.parse(readFileSync(new URL('./release-manifest.json',import.meta.url),'utf8'));
const expected=['ledger.sql.in','wrapper.sql.in','relock.sql.in','issuer/issuer-migration.sql.in','decision/decision-migration.sql.in','decision/decision-rollback.sql.in','issuer/issuer-rollback.sql.in'];
if(manifest.target!=='CST-DEV'||manifest.state!=='HOLD'||manifest.activationAllowed!==false||JSON.stringify(manifest.sourceFiles.map(x=>x.path))!==JSON.stringify(expected)||JSON.stringify(manifest.forwardFixtureOrder)!==JSON.stringify(expected.slice(0,5))||JSON.stringify(manifest.rollbackFixtureOrder)!==JSON.stringify(expected.slice(5)))throw Error('RELEASE_PLAN_SCOPE');
for(const f of manifest.sourceFiles){
 const b=readFileSync(fileURLToPath(new URL('../'+f.path,import.meta.url)));
 const actual=createHash('sha256').update(b).digest('hex');
 const fixtureGuard=b.toString().includes("current_database()<>'gpt02_core_preparation_isolated'");
 if(actual!==f.sha256||!fixtureGuard){
  console.error(JSON.stringify({path:f.path,expectedSha256:f.sha256,actualSha256:actual,fixtureGuard}));
  throw Error('RELEASE_PLAN_PIN_OR_FIXTURE_GUARD');
 }
}
console.log(JSON.stringify({sourcePinsVerified:expected.length,fixtureGuardsRetained:true,activationAllowed:false,hostedMigrationReady:false,finalAckVerified:false}));
