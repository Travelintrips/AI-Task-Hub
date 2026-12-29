import { useState } from "react";
import { useAuth } from "@/contexts/auth-context";
import { getStoredToken } from "@/lib/auth-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const HOST="dev-ai-task.cstlogistic.co.id";
const API="/api/job08/dev/onejob";
const QUERY="?companyId=default";
type Registration={purpose:string;jobId:string;hubTaskId:number;ownerApprovalRef:string|null;approvalDeadline:string;sourceState:string;genericDispatchPermitted:boolean;modelRequestsPermitted:boolean;receipt?:{ackState:string;receiptId:string}};
export default function Job08OwnerRegistration(){
 const {user}=useAuth();
 const [busy,setBusy]=useState(false);
 const [checked,setChecked]=useState(false);
 const [submitted,setSubmitted]=useState(false);
 const [ready,setReady]=useState(false);
 const [reg,setReg]=useState<Registration|null>(null);
 const [message,setMessage]=useState("");
 const [copied,setCopied]=useState(false);
 const owner=user?.role==="super_admin";
 if(window.location.hostname!==HOST || !owner)return <p>Halaman hanya untuk Super Admin DEV.</p>;
 async function request(register:boolean){
  if(busy||!owner||window.location.hostname!==HOST|| (register&&(!ready||reg||submitted||!checked)))return;
  const token=getStoredToken();
  if(!token){setMessage("Masuk kembali menggunakan Google.");return;}
  setBusy(true);setMessage("");setCopied(false);
  if(register)setSubmitted(true);
  try{
   const response=await fetch(API+(register?"/register":"")+QUERY,{method:register?"POST":"GET",cache:"no-store",credentials:"same-origin",
    headers:{Authorization:"Bearer "+token,Accept:"application/json",...(register?{"Content-Type":"application/json"}:{})},
    ...(register?{body:JSON.stringify({purpose:"master483-job08-v1",approve:true})}:{})});
   if(!response.ok){setReady(false);setMessage(response.status===403?"Sesi Google Super Admin perlu diperbarui.": "Jalur belum siap atau hasil belum terkonfirmasi. Periksa status; jangan ulang otomatis.");return;}
   const data=await response.json();const item=data.registration as Registration|null;
   if(item!==null && (!item||item.purpose!=="master483-job08-v1"||item.genericDispatchPermitted!==false||item.modelRequestsPermitted!==false)){setReady(false);setMessage("Respons belum terverifikasi.");return;}
   setReady(true);setReg(item);
   setMessage(item?"Registrasi ditemukan pada ledger Hub.":"Jalur siap; belum ada registrasi.");
  }catch{setReady(false);setMessage("Hasil belum diketahui. Periksa status, jangan kirim ulang.");}finally{setBusy(false);}
 }
 async function copyRef(){if(!reg?.ownerApprovalRef||Date.parse(reg.approvalDeadline)<=Date.now())return;try{await navigator.clipboard.writeText(reg.ownerApprovalRef);setCopied(true);}catch{setMessage("Clipboard tidak tersedia; jangan bagikan referensi ke layanan lain.");}}
 return <main className="mx-auto max-w-lg p-4"><Card><CardHeader><CardTitle>JOB-08 — Hub DEV</CardTitle></CardHeader><CardContent className="space-y-4">
 <p>Registrasi satu job sintetis, tanpa model atau dispatcher global. B001-06 tetap HOLD.</p>
 <Button variant="outline" disabled={busy} onClick={()=>void request(false)}>Periksa kesiapan / ledger</Button>
 {!reg&&<><label className="flex gap-2"><input type="checkbox" checked={checked} disabled={submitted} onChange={e=>setChecked(e.target.checked)}/>Saya menyetujui tepat satu registrasi JOB-08 CST-DEV.</label>
 <Button disabled={busy||!ready||submitted||!checked} onClick={()=>void request(true)}>Daftarkan satu job DEV</Button></>}
 {reg&&<div className="space-y-2"><p>Job ID: <code className="break-all">{reg.jobId}</code></p><p>Task Hub: {reg.hubTaskId} — {reg.sourceState}</p><p>Batas persetujuan: {new Date(reg.approvalDeadline).toLocaleString()}</p>
 {reg.ownerApprovalRef&&<><Button variant="outline" onClick={()=>void copyRef()}>Salin referensi untuk admission Core</Button>{copied&&<p>Disalin. Tempel hanya ke halaman Core DEV.</p>}<a className="block underline" href="https://dev.cstlogistic.co.id/job08-owner-admission" target="_blank" rel="noreferrer">Buka admission Core DEV</a></>}
 {reg.receipt&&<p>ACK: {reg.receipt.ackState} · {reg.receipt.receiptId}</p>}</div>}
 <p role="status">{message}</p></CardContent></Card></main>;
}
