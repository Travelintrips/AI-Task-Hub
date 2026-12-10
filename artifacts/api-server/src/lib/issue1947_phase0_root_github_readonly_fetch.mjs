/**
 * CST DEV Issue1947: fixed, root-owned Unix-socket READ transport for
 * current GitHub source evidence. The app receives no GitHub token.
 *
 * Only the existing Core PR #1972 verifier decides approval; this transport
 * sends HTTPS-like read responses from a root-only fixed GitHub CLI proxy.
 * No arbitrary URL, method, socket path or sensitive header can cross.
 */
import {request} from "node:http";

const ORIGIN="https://api.github.com";
const API_ROOT="/repos/Travelintrips/Core-AI-Foundation";
const SOCKET="/var/lib/cst-issue1947-gh-readonly/read.sock";
const SHA="d1c294bc29984f4fdfb99ea45240514e5bd785e6";
const STATIC=new Set([
  "/pulls/1972",
  "/rulesets/28858616",
  "/pulls/1972/reviews?per_page=100",
  "/commits/"+SHA+"/check-runs?per_page=100",
]);
const FILES=/^\/pulls\/1972\/files\?per_page=10&page=(?:[1-9]|10)$/;
const MAX=245_000;
function refuse(){throw Error("ISSUE1947_ROOT_GITHUB_READ_DENIED")}

function pathFor(url,opts){
  if(typeof url!=="string"||!opts||
     opts.method!=="GET"||opts.redirect!=="error"||
     opts.cache!=="no-store"||opts.headers?.Authorization!==undefined)
    refuse();
  const parsed=new URL(url);
  if(parsed.origin!==ORIGIN||
     !parsed.pathname.startsWith(API_ROOT+"/")||
     parsed.username||parsed.password||parsed.hash||
     url!==parsed.href)refuse();
  const suffix=parsed.pathname.slice(API_ROOT.length)+parsed.search;
  if(!STATIC.has(suffix)&&!FILES.test(suffix))refuse();
  return "/v1"+suffix;
}

function fromSocket(path,upstreamSignal,socketPath=SOCKET){
  return new Promise((resolve,reject)=>{
    let settled=false;
    let hasResponse=false;
    const fail=(message)=>{
      if(settled)return;
      settled=true;
      reject(Error(message));
    };
    if(upstreamSignal?.aborted){
      fail("ISSUE1947_PROXY_ABORTED");return;
    }
    // The verifier's AbortSignal and our own MAX duration apply to the
    // entire response, even if the peer already delivered HTTP headers.
    const ownSignal=AbortSignal.timeout(5_000);
    const signal=upstreamSignal?
      AbortSignal.any([upstreamSignal,ownSignal]):ownSignal;
    const conn=request({
      method:"GET",socketPath,path,signal,
      headers:{"Accept":"application/json","Connection":"close"},
    },res=>{
      hasResponse=true;
      const parts=[];let size=0;
      res.on("data",chunk=>{
        if(settled)return;
        size+=chunk.length;
        if(size>MAX){
          fail("ISSUE1947_PROXY_RESPONSE_TOO_LARGE");
          conn.destroy();
          return;
        }
        parts.push(chunk);
      });
      // A peer may send headers and only part of a Content-Length body,
      // then close. In that case 'end' NEVER fires: reject immediately.
      res.once("aborted",()=>fail("ISSUE1947_PROXY_INCOMPLETE_RESPONSE"));
      res.once("error",()=>fail("ISSUE1947_PROXY_RESPONSE_ERROR"));
      res.once("close",()=>{
        if(!settled&&!res.complete)
          fail("ISSUE1947_PROXY_INCOMPLETE_RESPONSE");
      });
      res.once("end",()=>{
        if(settled)return;
        if(res.complete!==true){
          fail("ISSUE1947_PROXY_INCOMPLETE_RESPONSE");return;
        }
        const body=Buffer.concat(parts);
        if(res.statusCode!==200||body.length===0||body.length>MAX){
          fail("ISSUE1947_PROXY_NOT_AVAILABLE");return;
        }
        const link=typeof res.headers.link==="string"?res.headers.link:undefined;
        const headers={
          "Content-Type":"application/json",
          "Content-Length":String(body.length),
          ...(link?{"Link":link}:{})
        };
        settled=true;
        resolve(new Response(body,{status:200,headers}));
      });
    });
    conn.once("error",()=>fail("ISSUE1947_PROXY_TRANSPORT_ERROR"));
    conn.once("close",()=>{
      if(!settled&&!hasResponse)
        fail("ISSUE1947_PROXY_CONNECTION_CLOSED");
    });
    conn.end();
  });
}

export function createRootGithubReadOnlyFetcher({readUnix,socketPath}={}){
  // Injecting another reader/path is allowed ONLY in isolated, local
  // tests. Deployed runtime always uses the single hard-pinned Unix path.
  const testing=process.env.NODE_ENV==="test"&&
    process.env.APP_ENV==="development";
  if((readUnix!==undefined||socketPath!==undefined)&&!testing)
    refuse();
  if(socketPath!==undefined&&
     (typeof socketPath!=="string"||socketPath.length===0))refuse();
  const read=readUnix??((path,signal)=>
    fromSocket(path,signal,socketPath??SOCKET));
  if(typeof read!=="function")refuse();
  return async (url,opts)=>{
    const path=pathFor(url,opts);
    return await read(path,opts.signal);
  };
}
