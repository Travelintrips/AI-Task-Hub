// Fixed, authenticated read-only G3 HTTP port; no state-changing actions.
import {isB00106Generation3ObserverEnabled} from './b00106-successor-runtime-gate.mjs';
import {readB00106Generation3Disposition} from './b00106-successor-checkpoint-client.mjs';
export function createGeneration3ObserverHandler(){
 return async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!isB00106Generation3ObserverEnabled())return res.status(404).json({error:'B00106_GENERATION3_OBSERVER_DEFAULT_OFF'});
  if(req.method!=='GET'||Object.keys(req.query??{}).length||req.headers['content-length']||req.headers['transfer-encoding']||
   (req.body!==undefined&&Object.keys(req.body??{}).length))return res.status(400).json({error:'B00106_GENERATION3_EXACT_REQUEST_REQUIRED'});
  try{return res.status(200).json(await readB00106Generation3Disposition())}
  catch{return res.status(503).json({error:'B00106_GENERATION3_OBSERVER_UNAVAILABLE'})}
 };
}
