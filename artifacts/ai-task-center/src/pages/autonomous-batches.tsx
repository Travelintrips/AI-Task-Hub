import { useQuery } from '@tanstack/react-query';
import { Link } from 'wouter';
import { getStoredToken } from '@/lib/auth-api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type Batch = {id:string;label:string;created_at:string;job_count:number;pass_count:number};
type Job = {job_key:string;title:string;status:string;assigned_worker:string|null;checkpoint:string|null;evidence:string[];updated_at:string};
type Detail = {batch:{id:string;label:string;created_at:string};jobs:Job[]};
async function read<T>(path:string):Promise<T>{
 const token=getStoredToken();
 const response=await fetch(path,{headers:token?{Authorization:`Bearer ${token}`}:{}});
 if(!response.ok) throw new Error(`HTTP ${response.status}`);
 return response.json() as Promise<T>;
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
 const detail=useQuery({queryKey:['autonomous-batch',params.id],queryFn:()=>read<Detail>(`/api/autonomous-batches/${encodeURIComponent(params.id)}`),refetchInterval:15000});
 return <div className="space-y-4 p-6"><Link href="/autonomous-batches">Kembali ke daftar batch</Link><h1 className="text-2xl font-semibold">{detail.data?.batch.label??'Detail Batch'}</h1>
 {detail.isLoading&&<p>Memuat job...</p>}{detail.isError&&<p role="alert">Gagal membaca detail batch.</p>}
 {detail.data?.jobs.map(j=><Card key={j.job_key}><CardHeader><CardTitle>{j.job_key} — {j.title}</CardTitle></CardHeader><CardContent className="space-y-1"><p>Status: <strong>{j.status}</strong></p><p>PIC: {j.assigned_worker??'Belum ditugaskan'}</p><p>Checkpoint: {j.checkpoint??'Belum ada'}</p><p>Bukti: {j.evidence.length} catatan</p></CardContent></Card>)}
 </div>;
}
