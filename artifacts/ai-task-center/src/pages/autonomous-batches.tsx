import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { getStoredToken, getStoredUser } from '@/lib/auth-api';
import { canRenderBatchMonitorReadback } from '@/lib/batch-monitor-readback';
import { linkAutonomousBatchJobBridge, useLinkAutonomousBatchJobBridge, type AutonomousBatchBridgeLinkRequest } from '@workspace/api-client-react';
import { B00104_BATCH_ID, B00104_JOB_KEY, canLinkB00104Bridge, resolveB00104BridgeLink, isB00104BridgeLinkConfirmed } from '@/lib/b00104-owner-bridge-link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { B00104OwnerCheckpoint } from '@/components/b00104-owner-checkpoint';
import { B00105OwnerRecovery } from '@/components/b00105-owner-recovery';
import { B00105_JOB_KEY, isB00105Target } from '@/lib/b00105-owner-recovery';
import { B00106OwnerSolution } from '@/components/b00106-owner-solution';
import { B00106_JOB_KEY, isB00106Job } from '@/lib/b00106-owner-solution';
import { canViewPlan, PLAN_PATH } from '@/lib/b00106-recovery-plan';
import { isB00104FunctionalAcceptance, isB00104FunctionalTarget } from '@/lib/b00104-worker-checkpoint';

type Batch = {id:string;label:string;created_at:string;job_count:number;pass_count:number};
type Job = {job_key:string;title:string;status:string;assigned_worker:string|null;checkpoint:string|null;evidence:string[];bridge_job_id:string|null;bridge_callback_id:string|null;updated_at:string};
type Detail = {batch:{id:string;label:string;created_at:string};jobs:Job[]};
type Accepted = {accepted:boolean;alreadyAccepted:boolean;jobKey:string;status:string;evidenceCount?:number;acceptanceKind?:'FUNCTIONAL'|'AUDIT'};

async function read<T>(path:string):Promise<T>{
 const token=getStoredToken();
 const response=await fetch(path,{headers:token?{Authorization:`Bearer ${token}`}:{},signal:AbortSignal.timeout(15000)});
 if(!response.ok) throw new Error(`HTTP ${response.status}`);
 return response.json() as Promise<T>;
}
const B00103_BATCH_ID = "cca69bba-0582-474b-aec8-1c478afbf09e";
const B00103_BRIDGE_ID = "82d36717-b041-4891-8b17-83ab903db9cb";
const B00103_CALLBACK_ID = "b00103-owner-" + B00103_BRIDGE_ID;

async function acceptVerifiedBridge(batchId:string,jobKey:string):Promise<Accepted>{
 if(isB00106Job(batchId,jobKey))throw new Error('B001-06 memerlukan penerimaan fungsional melalui alur solusi OpenAI.');
 const token=getStoredToken();
 if(!token)throw new Error('OWNER_SESSION_REQUIRED');
 // The server, not this client, verifies tenant, original bridge, result and
 // the independent receiver ACK before making any status change.
 const functional=isB00104FunctionalTarget(window.location.hostname,batchId,jobKey);
 const response=await fetch(`/api/autonomous-batches/${encodeURIComponent(batchId)}/jobs/${encodeURIComponent(jobKey)}/accept-verified-bridge?companyId=default`,{
  method:'POST',headers:{Authorization:`Bearer ${token}`,...(functional?{'Content-Type':'application/json'}:{})},
  ...(functional?{body:JSON.stringify({acceptanceKind:'FUNCTIONAL'})}:{})
 });
 if(!response.ok){
  const body=await response.json().catch(()=>({error:'VERIFIED_ACCEPTANCE_UNAVAILABLE'})) as {error?:string};
  throw new Error(body.error??`HTTP ${response.status}`);
 }
 const accepted:unknown=await response.json();
 if(functional&&!isB00104FunctionalAcceptance(accepted))
  throw new Error('Penerimaan fungsional B001-04 belum terkonfirmasi. Muat ulang batch.');
 return accepted as Accepted;
}
export default function AutonomousBatchesPage(){
 const batches=useQuery({queryKey:['autonomous-batches'],queryFn:()=>read<Batch[]>('/api/autonomous-batches'),refetchInterval:15000});
 const displayBatches=canRenderBatchMonitorReadback(batches);
 return <div className="space-y-4 p-6"><h1 className="text-2xl font-semibold">Autonomous Batches</h1><p className="text-sm text-muted-foreground">Progres berdasarkan catatan server; PASS memerlukan bukti.</p>
 {batches.isLoading&&<p>Memuat batch...</p>}{batches.isError&&<p role="alert">Gagal membaca batch. Data lama tidak ditampilkan. Periksa login atau kesiapan registri.</p>}
 {displayBatches&&batches.isFetching&&<p role="status">Menampilkan snapshot terakhir; pembaruan sedang berlangsung.</p>}
 {displayBatches&&batches.data?.length===0&&<p>Belum ada batch terdaftar.</p>}
 {displayBatches&&batches.data?.map(b=><Card key={b.id}><CardHeader><CardTitle><Link href={`/autonomous-batches/${b.id}`}>{b.label}</Link></CardTitle></CardHeader><CardContent><p>{b.pass_count} / {b.job_count} job PASS</p><p className="text-xs text-muted-foreground">{b.id}</p></CardContent></Card>)}
 </div>;
}
export function AutonomousBatchDetailPage({params}:{params:{id:string}}){
 const client=useQueryClient();
 const detail=useQuery({queryKey:['autonomous-batch',params.id],queryFn:()=>read<Detail>(`/api/autonomous-batches/${encodeURIComponent(params.id)}?companyId=default`),retry:false,refetchInterval:15000});
 const displayDetail=canRenderBatchMonitorReadback(detail);
 const owner=getStoredUser()?.role==='super_admin';
 const b00104Job=detail.data?.jobs.find(j=>j.job_key===B00104_JOB_KEY);
 const b00104Eligible=!detail.isError&&canLinkB00104Bridge(window.location.hostname,owner,params.id,b00104Job);
 const b00104Preview=useQuery({
  queryKey:['b00104-owner-bridge-preview',params.id],
  queryFn:async()=>{
   if(!b00104Eligible)throw new Error('B001-04 belum memenuhi syarat untuk dihubungkan.');
   return resolveB00104BridgeLink(await read<unknown>('/api/bridge/admin/jobs'));
  },
  enabled:false,retry:false,refetchOnWindowFocus:false
 });
 const b00104Link=useMutation({
  mutationFn:async(reviewed:AutonomousBatchBridgeLinkRequest)=>{
   // Re-read both records before linking: a displayed candidate may have changed.
   const current=await read<Detail>(`/api/autonomous-batches/${encodeURIComponent(params.id)}?companyId=default`);
   if(!canLinkB00104Bridge(window.location.hostname,getStoredUser()?.role==='super_admin',params.id,current.jobs.find(j=>j.job_key===B00104_JOB_KEY)))
    throw new Error('Status B001-04 berubah atau sesi Owner tidak tersedia. Muat ulang batch.');
   const candidate=resolveB00104BridgeLink(await read<unknown>('/api/bridge/admin/jobs'));
   if(candidate.bridgeJobId!==reviewed.bridgeJobId||candidate.callbackId!==reviewed.callbackId)
    throw new Error('Bridge B001-04 berubah sejak diperiksa. Periksa kembali sebelum menghubungkan.');
   const linked=await linkAutonomousBatchJobBridge(B00104_BATCH_ID,B00104_JOB_KEY,candidate,{companyId:'default'});
   if(!isB00104BridgeLinkConfirmed(linked,candidate.bridgeJobId))
    throw new Error('Penerimaan link B001-04 belum terverifikasi. Muat ulang batch sebelum mencoba kembali.');
   return linked;
  },
  onSuccess:async()=>{
   await Promise.all([
    client.invalidateQueries({queryKey:['autonomous-batch',params.id]}),
    client.invalidateQueries({queryKey:['autonomous-batches']})
   ]);
  }
 });
 const accept=useMutation({
  mutationFn:(jobKey:string)=>acceptVerifiedBridge(params.id,jobKey),
  onSuccess:async()=>{
   await Promise.all([
    client.invalidateQueries({queryKey:['autonomous-batch',params.id]}),
    client.invalidateQueries({queryKey:['autonomous-batches']})
   ]);
  }
 });
 const bridgeLink=useLinkAutonomousBatchJobBridge({
  mutation:{
   onSuccess:async()=>{
    await client.invalidateQueries({queryKey:['autonomous-batch',params.id]});
   }
  }
 });
 return <div className="space-y-4 p-6"><Link href="/autonomous-batches">Kembali ke daftar batch</Link><h1 className="text-2xl font-semibold">{displayDetail?(detail.data?.batch.label??'Detail Batch'):'Detail Batch'}</h1>
 {detail.isLoading&&<p>Memuat job...</p>}
 {detail.isError&&<div role="alert" className="space-y-2">
  <p>Detail batch belum dapat dimuat. Data lama tidak ditampilkan. Periksa kesiapan layanan atau sesi login, lalu coba lagi.</p>
  <p className="text-sm text-muted-foreground">{detail.error.message}</p>
  <Button size="sm" variant="outline" disabled={detail.isFetching} onClick={()=>{void detail.refetch();}}>{detail.isFetching?'Memuat ulang…':'Coba lagi'}</Button>
 </div>}
 {displayDetail&&detail.isFetching&&<p role="status">Menampilkan snapshot terakhir; pembaruan sedang berlangsung.</p>}
 {accept.isError&&<p role="alert" className="text-sm text-red-600">Persetujuan ditolak: {accept.error instanceof Error?accept.error.message:'Bukti belum terverifikasi'}.</p>}
 {bridgeLink.isError&&<p role="alert" className="text-sm text-red-600">Bridge-link ditolak: {bridgeLink.error instanceof Error?bridgeLink.error.message:'Identitas bridge belum terverifikasi'}.</p>}
 {displayDetail&&bridgeLink.isSuccess&&<p role="status" className="text-sm text-green-700">Bridge asli B001-03 berhasil dihubungkan. Worker dan ACK belum dijalankan.</p>}
 {displayDetail&&accept.isSuccess&&(accept.data.acceptanceKind!=='FUNCTIONAL'||(owner&&isB00104FunctionalTarget(window.location.hostname,params.id,accept.data.jobKey)))&&<p role="status" className="text-sm text-green-700">{accept.data.acceptanceKind==='FUNCTIONAL'?'Hasil auto-resume B001-04 terverifikasi dan diterima sebagai PASS.':'Hasil bridge terverifikasi dan diterima oleh Owner.'}</p>}
 {displayDetail&&b00104Link.isSuccess&&<p role="status" className="text-sm text-green-700">Bridge terdaftar B001-04 berhasil dihubungkan.</p>}
 {displayDetail&&detail.data?.jobs.map(j=>{const functional=isB00104FunctionalTarget(window.location.hostname,params.id,j.job_key);return <Card key={j.job_key}><CardHeader><CardTitle>{j.job_key} — {j.title}</CardTitle></CardHeader>
  <CardContent className="space-y-1"><p>Status: <strong>{j.status}</strong></p><p>PIC: {j.assigned_worker??'Belum ditugaskan'}</p><p>Checkpoint: {j.checkpoint??'Belum ada'}</p><p>Bukti: {j.evidence.length} catatan</p>
  {owner&&params.id===B00103_BATCH_ID&&j.job_key==='B001-03'&&j.bridge_job_id===null&&<div className="pt-2 space-y-1">
   <Button size="sm" disabled={bridgeLink.isPending} onClick={()=>{
    if(window.confirm('Hubungkan bridge B001-03 yang sudah ada ke batch DEV? Tindakan ini tidak menjalankan worker dan tidak membuat ACK.')) bridgeLink.mutate({
     id:params.id,
     jobKey:j.job_key,
     data:{bridgeJobId:B00103_BRIDGE_ID,callbackId:B00103_CALLBACK_ID},
     params:{companyId:'default'}
    });
   }}>{bridgeLink.isPending?'Menghubungkan…':'Hubungkan bridge asli B001-03 (Owner)'}</Button>
   <p className="text-xs text-muted-foreground">Hanya menghubungkan identitas bridge yang sudah ada melalui sesi super_admin. Tidak mengambil lease, menjalankan worker, atau membuat ACK.</p>
  </div>}
  {j.job_key===B00104_JOB_KEY&&b00104Eligible&&<div className="pt-2 space-y-2">
   <Button size="sm" variant="outline" disabled={b00104Preview.isFetching||b00104Link.isPending} onClick={()=>{
    b00104Link.reset();
    void b00104Preview.refetch();
   }}>{b00104Preview.isFetching?'Memeriksa…':'Periksa bridge terdaftar B001-04'}</Button>
   {b00104Preview.isError&&<p role="alert" className="text-sm text-red-600">{b00104Preview.error.message}</p>}
   {b00104Preview.isSuccess&&!b00104Preview.isFetching&&<div className="space-y-1">
    <p className="text-sm">Bridge: <code className="break-all">{b00104Preview.data.bridgeJobId}</code></p>
    <p className="text-sm">Korelasi callback: <code className="break-all">{b00104Preview.data.callbackId}</code></p>
    <Button size="sm" disabled={b00104Link.isPending} onClick={()=>{
     if(window.confirm(`Hubungkan B001-04 ke bridge ${b00104Preview.data.bridgeJobId} dengan korelasi callback ${b00104Preview.data.callbackId}?`))
      b00104Link.mutate(b00104Preview.data);
    }}>{b00104Link.isPending?'Menghubungkan…':'Hubungkan bridge B001-04 (Owner)'}</Button>
   </div>}
   {b00104Link.isError&&<p role="alert" className="text-sm text-red-600">{b00104Link.error.message}</p>}
   <p className="text-xs text-muted-foreground">Hubungkan identitas pekerjaan yang sudah terdaftar. Korelasi callback ini akan dipakai untuk mencocokkan hasil worker dan penerimaan hasil.</p>
  </div>}
  {owner&&params.id===B00104_BATCH_ID&&j.job_key===B00104_JOB_KEY&&j.bridge_job_id&&j.bridge_callback_id&&<div className="pt-2 text-xs text-muted-foreground">
   <p>Bridge terhubung: <code className="break-all">{j.bridge_job_id}</code></p>
   <p>Korelasi callback: <code className="break-all">{j.bridge_callback_id}</code></p>
  </div>}
  {j.job_key===B00104_JOB_KEY&&!detail.isError&&<B00104OwnerCheckpoint key={`${params.id}:${j.bridge_job_id}:${j.bridge_callback_id}`} batchId={params.id} jobKey={j.job_key} status={j.status} bridgeJobId={j.bridge_job_id} callbackId={j.bridge_callback_id} updatedAt={j.updated_at} />}
  {j.job_key===B00105_JOB_KEY&&!detail.isError&&<B00105OwnerRecovery key={params.id+":"+j.job_key} batchId={params.id} jobKey={j.job_key} status={j.status} bridgeJobId={j.bridge_job_id} callbackId={j.bridge_callback_id} updatedAt={j.updated_at} />}
  {!detail.isError&&isB00106Job(params.id,j.job_key)&&canViewPlan(window.location.origin,getStoredUser())&&
    <Link className="inline-block py-2 text-sm font-semibold text-primary underline underline-offset-4" href={PLAN_PATH}>Tinjau rencana pemulihan B001-06</Link>}
  {j.job_key===B00106_JOB_KEY&&!detail.isError&&<B00106OwnerSolution key={params.id+":"+j.job_key} batchId={params.id} jobKey={j.job_key} status={j.status} bridgeJobId={j.bridge_job_id} callbackId={j.bridge_callback_id} updatedAt={j.updated_at} checkpoint={j.checkpoint} />}
  {owner&&j.job_key==='B001-03'&&j.bridge_job_id===B00103_BRIDGE_ID&&j.bridge_callback_id===B00103_CALLBACK_ID&&<p className="pt-2 text-xs text-green-700">Bridge asli sudah terhubung. Tombol penerimaan Owner akan memverifikasi result dan ACK langsung dari sumber server.</p>}
  {owner&&(!functional||!detail.isError)&&(functional?j.status==='PARTIAL':(j.status==='PENDING'||j.status==='PARTIAL'))&&j.bridge_job_id&&j.bridge_callback_id&&!isB00105Target(window.location.hostname,params.id,j.job_key)&&!isB00106Job(params.id,j.job_key)&&<div className="pt-2 space-y-1">
   <Button size="sm" disabled={accept.isPending} onClick={()=>accept.mutate(j.job_key)}>{functional?'Verifikasi & terima auto-resume (Owner)':'Verifikasi & terima hasil bridge (Owner)'}</Button>
   <p className="text-xs text-muted-foreground">{functional?'Server memeriksa checkpoint awal, hasil recovery, dan ACK penerima untuk memverifikasi penyelesaian fungsional.':'Server memeriksa bridge asli, callback, hasil worker, dan ACK penerima. Tidak membuat hasil atau persetujuan palsu.'}</p>
  </div>}
  </CardContent>
 </Card>;})}
 </div>;
}
