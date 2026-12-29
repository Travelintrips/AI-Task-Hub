import {REFRESH_V2,runtimeRefreshDomain} from './b00106-refresh-domain.mjs';
import {readClickConsent,requireAuthenticatedClickConsent} from './b00106-replacement-click-review.mjs';
import {readB00106ReplacementRefreshReview,requireAuthenticatedReplacementRefreshReview} from './b00106-replacement-refresh-review.mjs';
export async function readRuntimeRefreshReview(input){
 const domain=runtimeRefreshDomain();
 if(input?.expected?.kind!==domain)throw Error('B00106_REFRESH_DOMAIN_MISMATCH');
 return domain===REFRESH_V2?readClickConsent(input):readB00106ReplacementRefreshReview(input);
}
export function requireRuntimeRefreshReview(proof){
 const domain=runtimeRefreshDomain();
 if(proof?.kind!==domain||proof?.statement?.kind!==domain)throw Error('B00106_REFRESH_DOMAIN_MISMATCH');
 return domain===REFRESH_V2?requireAuthenticatedClickConsent(proof):requireAuthenticatedReplacementRefreshReview(proof);
}
