import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw, ShieldCheck, AlertTriangle, LockKeyhole } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { getStoredToken } from "@/lib/auth-api";
import { Button } from "@/components/ui/button";
import { Card,CardContent,CardDescription,CardHeader,CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

const BASE=import.meta.env.BASE_URL.replace(/\/$/,"");
type Preview={
 taskId:number;companyId:string;
 task:{id:number;companyId:string;status:string;source:string;title:string;description:string;assignedToId:number|null;assignedTo:string|null};
 member:{id:number;name:string;isActive:boolean}|null;
 picAudit:{id:number;userEmail:string;actorIdentity:Record<string,unknown>|null;memberId:number|null;memberName:string|null;taskId:number|null;companyId:string|null;operatorApprovalGranted:boolean|null;commandDispatched:boolean|null}|null;
 existingExecutionCount:number;instructionSha256:string;factsSha256:string;
 preparationEligible:boolean;reason:string;formatRepairAvailable:boolean;
 readOnly:true;decisionRecorded:false;ownerSignatureVerified:false;issuerSignatureVerified:false;grantIssued:false;dispatchPermitted:false;commandDispatched:false;finalAckVerified:false;
};
async function readPreview():Promise<Preview>{
 const token=getStoredToken();if(!token)throw new Error("Sesi login tidak ditemukan.");
 const response=await fetch(`${BASE}/api/ai-tasks/200/gpt02-prepare-owner-preview`,{
  method:"GET",cache:"no-store",credentials:"same-origin",
  headers:{Authorization:`Bearer ${token}`,Accept:"application/json"}
 });
 const body=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(typeof body.error==="string"?body.error:`HTTP ${response.status}`);
 return body as Preview;
}
export default function Gpt02Task200OwnerPreviewPage(){
 const {user,isAuthenticated,isLoading}=useAuth();
 const [reviewed,setReviewed]=useState(false);
 const [submitting,setSubmitting]=useState(false);
 const [receipt,setReceipt]=useState<Record<string,unknown>|null>(null);
 const [submitError,setSubmitError]=useState<string|null>(null);
 const {data,error,isFetching,refetch}=useQuery({queryKey:["gpt02-task200-owner-preview"],queryFn:readPreview,
  enabled:isAuthenticated&&user?.role==="super_admin",retry:false,refetchOnWindowFocus:true});
 if(isLoading)return <div className="p-6">Memeriksa sesi…</div>;
 if(!isAuthenticated||user?.role!=="super_admin")return <div className="p-6">Akses memerlukan sesi Google Super Admin.</div>;
 return <main className="mx-auto w-full max-w-4xl space-y-5 p-5 md:p-8" data-testid="task200-owner-preview">
  <div className="flex items-center gap-3"><Link href="/ai-tasks/200"><Button variant="ghost" size="sm"><ArrowLeft className="mr-1 h-4 w-4"/>Kembali ke Task #200</Button></Link>
   <Badge variant="outline">CST-DEV · READ ONLY</Badge></div>
  <div><h1 className="text-2xl font-bold">Keputusan Owner — Task #200</h1>
   <p className="mt-1 text-sm text-muted-foreground">Tinjau fakta yang dibaca langsung dari database DEV. Halaman ini belum menerbitkan keputusan atau tanda tangan.</p></div>
  <Card><CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5"/>Fakta task tersimpan</CardTitle>
   <CardDescription>Hash mengikat identitas task, instruksi, PIC, audit penugasan dan jumlah execution yang terbaca.</CardDescription></CardHeader>
   <CardContent className="space-y-4">
    {isFetching&&!data?<p className="text-sm">Memuat fakta Task #200…</p>:null}
    {error?<div role="alert" className="text-sm text-red-700">{(error as Error).message}</div>:null}
    {data?<><dl className="grid gap-3 sm:grid-cols-2 text-sm">
      <div><dt className="text-muted-foreground">Task / Company</dt><dd className="font-medium">#{data.taskId} / {data.companyId}</dd></div>
      <div><dt className="text-muted-foreground">Status / Source</dt><dd className="font-medium">{data.task.status} / {data.task.source}</dd></div>
      <div><dt className="text-muted-foreground">PIC</dt><dd className="font-medium">{data.member?data.member.name+" (ID "+data.member.id+")":"Belum terverifikasi"}</dd></div>
      <div><dt className="text-muted-foreground">PIC audit</dt><dd className="font-medium">{data.picAudit?"#"+data.picAudit.id:"Tidak ditemukan"}</dd></div>
      <div><dt className="text-muted-foreground">Execution existing</dt><dd className="font-medium">{data.existingExecutionCount}</dd></div>
      <div><dt className="text-muted-foreground">Instruksi SHA-256</dt><dd className="break-all font-mono text-xs">{data.instructionSha256}</dd></div>
     </dl>
     <div><p className="mb-1 text-sm font-semibold">Judul tersimpan</p><p className="rounded border p-3 text-sm">{data.task.title}</p></div>
     <div><p className="mb-1 text-sm font-semibold">Instruksi tersimpan</p><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded border bg-muted/30 p-3 text-xs">{data.task.description}</pre></div>
     <div><p className="mb-1 text-sm font-semibold">Hash seluruh fakta</p><p className="break-all rounded border p-3 font-mono text-xs">{data.factsSha256}</p></div>
     <div className="flex flex-wrap items-center gap-2"><Badge variant={data.preparationEligible?"default":"destructive"}>{data.preparationEligible?"Fakta memenuhi admission":"Belum memenuhi admission"}</Badge><span className="text-xs text-muted-foreground">{data.reason}</span></div>
     <label className="flex items-start gap-2 rounded border p-3 text-sm"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} className="mt-1"/>
      <span>Saya sudah meninjau fakta Task #200 dan memahami bahwa hash di atas hanya mengikat snapshot ini; perubahan data memerlukan pemeriksaan ulang.</span></label>
     <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 space-y-1">
      <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4"/>Belum dapat menerbitkan persetujuan</p>
      <p>Konfirmasi di atas hanya status tinjauan lokal browser. Pengiriman persetujuan hanya berjalan jika gerbang feature DEV dan empat layanan RPC terpisah tersedia; jika tidak, sistem menolak tanpa dispatch.</p>
      <p>Dispatch: {String(data.dispatchPermitted)} · Grant: {String(data.grantIssued)} · Final ACK: {String(data.finalAckVerified)}</p>
     </div>
     <div className="space-y-2">
      {submitError?<p role="alert" className="text-sm text-red-700">{submitError}</p>:null}
      {receipt?<pre className="whitespace-pre-wrap break-all rounded border p-3 text-xs">{JSON.stringify(receipt,null,2)}</pre>:null}
      <Button type="button" className="w-full" disabled={!reviewed||!data.preparationEligible||submitting||!!receipt}
       onClick={async()=>{
        if(!window.confirm("Saya menyetujui persiapan saja untuk Task #200 berdasarkan hash fakta yang ditampilkan. Tidak ada dispatch atau worker."))return;
        setSubmitting(true);setSubmitError(null);
        try{
         const token=getStoredToken();if(!token)throw new Error("Sesi login tidak ditemukan.");
         const response=await fetch(`${BASE}/api/ai-tasks/200/gpt02-prepare-owner-decision`,{
          method:"POST",cache:"no-store",credentials:"same-origin",
          headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json","x-gpt02-intent":"APPROVE_PREPARE_ONLY"},
          body:JSON.stringify({confirmedFactsSha256:data.factsSha256})
         });
         const body=await response.json().catch(()=>({}));
         if(!response.ok){
          if(body.decisionRecorded===true)setReceipt(body);
          throw new Error(typeof body.error==="string"?body.error:`HTTP ${response.status}`);
         }
         setReceipt(body);
        }catch(e){setSubmitError(e instanceof Error?e.message:"Persetujuan gagal; periksa status sebelum tindakan lain.");}
        finally{setSubmitting(false);}
       }}>
       <LockKeyhole className="mr-2 h-4 w-4"/>{submitting?"Memverifikasi signer dan grant…":"Setujui preparation-only Task #200"}
      </Button>
      <p className="text-xs text-muted-foreground">Tindakan ini tidak mengizinkan dispatch. Jika hasil tidak diketahui, retry otomatis dilarang dan receipt harus diperiksa.</p>
     </div>
    </>:null}
    <Button type="button" variant="outline" onClick={()=>{setReviewed(false);void refetch();}} disabled={isFetching}><RefreshCw className="mr-2 h-4 w-4"/>Muat ulang fakta</Button>
   </CardContent></Card>
 </main>;
}
