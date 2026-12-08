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

async function fromSocket(path){
  return await new Promise((resolve,reject)=>{
    let done=false;
    const conn=request({
      method:"GET",socketPath:SOCKET,path,
      headers:{"Accept":"application/json","Connection":"close"},
      timeout:5000,
    },res=>{
      const parts=[];let size=0;
      res.on("data",chunk=>{
        size+=chunk.length;
        if(size>MAX){
          conn.destroy(Error("ISSUE1947_PROXY_RESPONSE_TOO_LARGE"));
          return;
        }
        parts.push(chunk);
      });
      res.on("end",()=>{
        if(done)return;
        done=true;
        const body=Buffer.concat(parts);
        const status=res.statusCode??503;
        if(status!==200||body.length===0||body.length>MAX){
          reject(Error("ISSUE1947_PROXY_NOT_AVAILABLE"));return;
        }
        const link=typeof res.headers.link==="string"?res.headers.link:undefined;
        const headers={
          "Content-Type":"application/json",
          "Content-Length":String(body.length),
          ...(link?{"Link":link}:{})
        };
        resolve(new Response(body,{status:200,headers}));
      });
    });
    conn.on("timeout",()=>conn.destroy(Error("ISSUE1947_PROXY_TIMEOUT")));
    conn.on("error",err=>{if(!done){done=true;reject(err)}});
    conn.end();
  });
}

export function createRootGithubReadOnlyFetcher({readUnix}={}){
  if(readUnix!==undefined&&
     !(process.env.NODE_ENV==="test"&&process.env.APP_ENV==="development"))
    refuse();
  const read=readUnix??fromSocket;
  if(typeof read!=="function")refuse();
  return async (url,opts)=>{
    const path=pathFor(url,opts);
    return await read(path);
  };
}
