import test from 'node:test';
import assert from 'node:assert/strict';
import {REFRESH_V1,REFRESH_V2,CLICK_FLAG,runtimeRefreshDomain,matchesRefreshLedgerDomain,validRefreshConsumptionWindow} from './b00106-refresh-domain.mjs';
test('NEW V2 selection explicit, invalid configuration denied, unknown ledger domain denied',()=>{
 assert.equal(runtimeRefreshDomain({}),REFRESH_V1);
 assert.equal(runtimeRefreshDomain({[CLICK_FLAG]:'false'}),REFRESH_V1);
 assert.equal(runtimeRefreshDomain({[CLICK_FLAG]:'true'}),REFRESH_V2);
 assert.throws(()=>runtimeRefreshDomain({[CLICK_FLAG]:'TRUE'}));
 assert.equal(matchesRefreshLedgerDomain(REFRESH_V2,undefined),false);
 assert.equal(matchesRefreshLedgerDomain(REFRESH_V2,REFRESH_V1),false);
 assert.equal(matchesRefreshLedgerDomain(REFRESH_V1,REFRESH_V2),false);
 assert.equal(matchesRefreshLedgerDomain(REFRESH_V2,REFRESH_V2),true);
 assert.equal(matchesRefreshLedgerDomain(REFRESH_V1,null),true);
});
test('NEW V2 four hour bounds and V1 unchanged consumption limit',()=>{
 const r='2026-12-21T10:00:00.000Z', d='2026-12-21T14:00:00.000Z';
 assert.equal(validRefreshConsumptionWindow(REFRESH_V2,r,d,'2026-12-21T13:59:59.999Z'),true);
 assert.equal(validRefreshConsumptionWindow(REFRESH_V2,r,d,d),false);
 assert.equal(validRefreshConsumptionWindow(REFRESH_V2,r,'2026-12-21T14:00:00.001Z','2026-12-21T13:00:00.000Z'),false);
 assert.equal(validRefreshConsumptionWindow(REFRESH_V1,r,d,'2026-12-21T10:01:00.000Z'),false);
 assert.equal(validRefreshConsumptionWindow(REFRESH_V1,r,'2026-12-21T10:40:00.000Z','2026-12-21T10:10:00.000Z'),true);
 assert.equal(validRefreshConsumptionWindow(REFRESH_V1,r,'2026-12-21T10:40:00.000Z','2026-12-21T10:10:00.001Z'),false);
});
