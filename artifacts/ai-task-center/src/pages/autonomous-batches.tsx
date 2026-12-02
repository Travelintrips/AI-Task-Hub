import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { getStoredToken, getStoredUser } from '@/lib/auth-api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

type Batch = {id:string;label:string;created_at:string;job_count:number;pass_count:number};
type Job = {job_key:string;title:string;status:string;assigned_worker:string|null;checkpoint:string|null;evidence:string[];bridge_job_id:string|null;bridge_callback_id:string|null;updated_at:string};
type Detail = {batch:{id:string;label:string;created_at:string};jobs:Job[]};
type Accepted = {accepted:boolean;alreadyAccepted:boolean;jobKey:string;status:string;evidenceCount?:number};

async function read<T>(path:string):Promise<T>{
 const token=getStoredToken();
 const response=await fetch(path,{headers:token?{Authorization:`Bearer ${token}`}:{}});
 if(!response.ok) throw new Error(`HTTP ${response.status}`);
 return response.json() as Promise<T>;
}
const B00103_BATCH_ID = "cca69bba-0582-474b-aec8-1c478afbf09e";
const B00103_BRIDGE_ID = "82d36717-b041-4891-8b17-83ab903db9cb";
const B00103_CALLBACK_ID = "b00103-owner-" + B00103_BRIDGE_ID;

async function linkExistingBridge(batchId:string,jobKey:string,bridgeJobId:string):Promise<{linked:boolean}>{
 const token=getStoredToken();
 if(!token)throw new Error('OWNER_SESSION_REQUIRED');
 if(batchId!==B00103_BATCH_ID||jobKey!=='B001-03'||bridgeJobId!==B00103_BRIDGE_ID)throw new Error('BRIDGE_IDENTITY_NOT_ALLOWED');
 const response=await fetch(`/api/autonomous-batches/${encodeURIComponent(batchId)}/jobs/${encodeURIComponent(jobKey)}/bridge-link`,{
  method:'POST',
  headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
  body:JSON.stringify({bridgeJobId,callbackId:B00103_CALLBACK_ID})
 });
 const body=await response.json().catch(()=>({error:'BRIDGE_LINK_UNAVAILABLE'})) as {linked?:boolean;error?:string};
 if(!response.ok||body.linked!==true)throw new Error(body.error??`HTTP ${response.status}`);
 return {linked:true};
}
async function acceptVerifiedBridge(batchId:string,jobKey:string):Promise<Accepted>{
 const token=getStoredToken();
 if(!token)throw new Error('OWNER_SESSION_REQUIRED');
 // The server, not this client, verifies tenant, original bridge, result and
 // the independent receiver ACK before making any status change.
 const response=await fetch(`/api/autonomous-batches/${encodeURIComponent(batchId)}/jobs/${encodeURIComponent(jobKey)}/accept-verified-bridge?companyId=default`,{
  method:'POST',headers:{Authorization:`Bearer ${token}`}
 });
 if(!response.ok){
  const body=await response.json().catch(()=>({error:'VERIFIED_ACCEPTANCE_UNAVAILABLE'})) as {error?:string};
  throw new Error(body.error??`HTTP ${response.status}`);
 }
 return response.json() as Promise<Accepted>;
}
export default function AutonomousBatchesPage(){
 const batches=useQuery({queryKey:['autonomous-batches'],queryFn:()=>read<Batch[]>('/api/autonomous-batches'),refetchInterval:15000});
 return <div className="space-y-4 p-6"><h1 className="text-2xl font-semibold">Autonomous Batches</h1><p className="text-sm text-muted-foreground">Progres berdasarkan catatan server; PASS memerlukan bukti.</p>
 {batches.isLoading&&<p>Memuat batch...</p>}{batches.isError&&<p role="alert">Gagal membaca batch. Periksa login atau kesiapan registri.</p>}
 {batches.data?.length===0&&<p>Belum ada batch terdaftar.</p>}
 {batches.data?.map(b=><Card key={b.id}><CardHeader><CardTitle><Link href={`/autonomous-batches/${b.id}`}>{b.label}</Link></CardTitle></CardHeader><CardContent><p>{b.pass_count} / {b.job_count} job PASS</p><p className="text-xs text-muted-foreground">{b.id}</p></CardContent></Card>)}
 </div>;
}
export function AutonomousBatchDetailPage({params}:{params:{id:string}}){
 const client=useQueryClient();
 const detail=useQuery({queryKey:['autonomous-batch',params.id],queryFn:()=>read<Detail>(`/api/autonomous-batches/${encodeURIComponent(params.id)}?companyId=default`),refetchInterval:15000});
 const owner=getStoredUser()?.role==='super_admin';
 const accept=useMutation({
  mutationFn:(jobKey:string)=>acceptVerifiedBridge(params.id,jobKey),
  onSuccess:async()=>{
   await Promise.all([
    client.invalidateQueries({queryKey:['autonomous-batch',params.id]}),
    client.invalidateQueries({queryKey:['autonomous-batches']})
   ]);
  }
 });
 const bridgeLink=useMutation({
  mutationFn:(jobKey:string)=>linkExistingBridge(params.id,jobKey,B00103_BRIDGE_ID),
  onSuccess:async()=>{
   await client.invalidateQueries({queryKey:['autonomous-batch',params.id]});
  }
 });
 return <div className="space-y-4 p-6"><Link href="/autonomous-batches">Kembali ke daftar batch</Link><h1 className="text-2xl font-semibold">{detail.data?.batch.label??'Detail Batch'}</h1>
 {detail.isLoading&&<p>Memuat job...</p>}{detail.isError&&<p role="alert">Gagal membaca detail batch.</p>}
 {accept.isError&&<p role="alert" className="text-sm text-red-600">Persetujuan ditolak: {accept.error instanceof Error?accept.error.message:'Bukti belum terverifikasi'}.</p>}
 {bridgeLink.isError&&<p role="alert" className="text-sm text-red-600">Bridge-link ditolak: {bridgeLink.error instanceof Error?bridgeLink.error.message:'Identitas bridge belum terverifikasi'}.</p>}
 {bridgeLink.isSuccess&&<p role="status" className="text-sm text-green-700">Bridge asli B001-03 berhasil dihubungkan. Worker dan ACK belum dijalankan.</p>}
 {accept.isSuccess&&<p role="status" className="text-sm text-green-700">Hasil bridge terverifikasi dan diterima oleh Owner.</p>}
 {detail.data?.jobs.map(j=><Card key={j.job_key}><CardHeader><CardTitle>{j.job_key} — {j.title}</CardTitle></CardHeader>
  <CardContent className="space-y-1"><p>Status: <strong>{j.status}</strong></p><p>PIC: {j.assigned_worker??'Belum ditugaskan'}</p><p>Checkpoint: {j.checkpoint??'Belum ada'}</p><p>Bukti: {j.evidence.length} catatan</p>
  {owner&&params.id===B00103_BATCH_ID&&j.job_key==='B001-03'&&j.bridge_job_id===null&&<div className="pt-2 space-y-1">
   <Button size="sm" disabled={bridgeLink.isPending} onClick={()=>{
    if(window.confirm('Hubungkan bridge B001-03 yang sudah ada ke batch DEV? Tindakan ini tidak menjalankan worker dan tidak membuat ACK.')) bridgeLink.mutate(j.job_key);
   }}>{bridgeLink.isPending?'Menghubungkan…':'Hubungkan bridge asli B001-03 (Owner)'}</Button>
   <p className="text-xs text-muted-foreground">Hanya menghubungkan identitas bridge yang sudah ada melalui sesi super_admin. Tidak mengambil lease, menjalankan worker, atau membuat ACK.</p>
  </div>}
  {owner&&j.job_key==='B001-03'&&j.bridge_job_id===B00103_BRIDGE_ID&&j.bridge_callback_id===B00103_CALLBACK_ID&&<p className="pt-2 text-xs text-green-700">Bridge asli B001-03 sudah terhubung. Worker result dan receiver ACK tetap harus diverifikasi terpisah.</p>}
  {owner&&j.status==='PARTIAL'&&<div className="pt-2 space-y-1">
   <Button size="sm" disabled={accept.isPending} onClick={()=>accept.mutate(j.job_key)}>Terima hasil terverifikasi (Owner)</Button>
   <p className="text-xs text-muted-foreground">Server memeriksa bridge asli, callback, hasil worker, dan ACK penerima. Tidak membuat hasil atau persetujuan palsu.</p>
  </div>}
  </CardContent>
 </Card>)}
 </div>;
}
