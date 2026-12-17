import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {Button} from '@/components/ui/button';
import {getStoredUser,readB00106PostnativeReadiness,approveB00106PostnativeOwner,
 reapproveB00106PostnativeOwner}
 from '@/lib/auth-api';
import {isB00106Target} from '@/lib/b00106-owner-solution';

const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const CALLBACK='b00106-owner-'+BRIDGE;
type Props={batchId:string;jobKey:string;status:string;bridgeJobId?:string|null;callbackId?:string|null;locked?:boolean};

export function B00106PostnativeOwner(props:Props) {
 const client=useQueryClient();
 const visible=getStoredUser()?.role==='super_admin'&&
   isB00106Target(window.location.hostname,props.batchId,props.jobKey)&&
   props.status==='PENDING'&&props.bridgeJobId===BRIDGE&&props.callbackId===CALLBACK;
 const q=useQuery({
   queryKey:['b00106-postnative-readiness',props.batchId],
   enabled:visible,retry:false,refetchOnWindowFocus:false,
   queryFn:readB00106PostnativeReadiness
 });
 const approval=useMutation({
   retry:false,
   mutationFn:async()=>{
     if(getStoredUser()?.role!=='super_admin'||
        !isB00106Target(window.location.hostname,props.batchId,props.jobKey))
       throw new Error('Sesi Owner B001-06 tidak terverifikasi.');
     // Re-read immediately. Never approve using a cached earlier receipt.
     const current=await readB00106PostnativeReadiness();
     if(!current.enabled||current.readiness!=='READY_POSTNATIVE_OWNER'||
       current.bridgeJobId!==BRIDGE||
       !current.thirdClaimReceiptId||!current.custodianReceiptId||!current.evidenceSha256)
       throw new Error('Bukti native BLOCKED telah kedaluwarsa atau berubah. Muat ulang kesiapan.');
     const response=await approveB00106PostnativeOwner({
       thirdClaimReceiptId:current.thirdClaimReceiptId,
       custodianReceiptId:current.custodianReceiptId,
       evidenceSha256:current.evidenceSha256
     });
     if(!response.recorded||response.bridgeJobId!==BRIDGE||!response.receiptId)
       throw new Error('Receipt persetujuan baru belum tercatat.');
     const verified=await readB00106PostnativeReadiness();
     if(verified.bridgeJobId!==BRIDGE||
       !['POSTNATIVE_OWNER_APPROVED','POSTNATIVE_LEASE_CLAIMED'].includes(verified.readiness))
       throw new Error('Persetujuan masih perlu verifikasi ulang melalui database.');
     return response;
   },
   onSettled:()=>client.invalidateQueries({queryKey:['b00106-postnative-readiness',props.batchId]})
 });
 const renewedApproval=useMutation({
   retry:false,
   mutationFn:async()=>{
     if(getStoredUser()?.role!=='super_admin'||
       !isB00106Target(window.location.hostname,props.batchId,props.jobKey))
       throw new Error('Sesi Owner B001-06 tidak terverifikasi untuk persetujuan baru.');
     // Never re-use the old Owner receipt. Read the NEW custodian independently.
     const current=await readB00106PostnativeReadiness();
     if(!current.enabled||current.readiness!=='READY_POSTNATIVE_OWNER_REAPPROVAL'||
       current.bridgeJobId!==BRIDGE||
       !current.thirdClaimReceiptId||!current.previousOwnerReceiptId||
       !current.custodianReceiptId||!current.evidenceSha256)
       throw new Error('Attestation baru belum tersedia atau kedaluwarsa.');
     const response=await reapproveB00106PostnativeOwner({
       thirdClaimReceiptId:current.thirdClaimReceiptId,
       previousOwnerReceiptId:current.previousOwnerReceiptId,
       custodianReceiptId:current.custodianReceiptId,
       evidenceSha256:current.evidenceSha256
     });
     if(!response.recorded||response.bridgeJobId!==BRIDGE||!response.receiptId)
       throw new Error('Persetujuan Owner baru belum tercatat.');
     const verified=await readB00106PostnativeReadiness();
     if(verified.bridgeJobId!==BRIDGE||
       !['POSTNATIVE_OWNER_REAPPROVED','POSTNATIVE_LEASE_CLAIMED'].includes(verified.readiness))
       throw new Error('Persetujuan baru belum dapat diverifikasi secara independen.');
     return response;
   },
   onSettled:()=>client.invalidateQueries({queryKey:['b00106-postnative-readiness',props.batchId]})
 });
 // A failure or uncertain result must not allow a second hidden approval.
 // The server remains authoritative; this is an additional browser guard.
 const postnativeLocked=!!props.locked||approval.isPending||renewedApproval.isPending||
   approval.isError||renewedApproval.isError||approval.isSuccess||renewedApproval.isSuccess;
 if(!visible)return null;
 return <div className="space-y-2 border-t pt-3">
   {postnativeLocked&&<p role="status" className="text-sm text-muted-foreground">
     Tindakan pemulihan tambahan terkunci. Periksa status terbaru dan buka ulang halaman bila ada hasil tidak pasti.
   </p>}
   <p className="text-sm font-medium">Pemulihan khusus setelah native BLOCKED — B001-06</p>
   {q.isFetching&&<p className="text-sm text-muted-foreground">Memeriksa bukti native dan persetujuan post-native…</p>}
   {q.isError&&<p role="alert" className="text-sm text-red-600">Kesiapan pemulihan post-native belum dapat diperiksa. Tidak ada eksekusi yang diizinkan.</p>}
   {q.data?.readiness==='POSTNATIVE_DISABLED'&&
     <p className="text-sm text-muted-foreground">Gerbang pemulihan post-native masih nonaktif; hasil native lama tetap BLOCKED.</p>}
   {q.data?.readiness==='WAITING_POSTNATIVE_CUSTODIAN'&&
     <p className="text-sm text-muted-foreground">Menunggu pemeriksaan independen capture native yang sudah berjalan. Persetujuan lama tidak berlaku.</p>}
   {q.data?.readiness==='POSTNATIVE_EVIDENCE_EXPIRED_OR_CHANGED'&&
     <p className="text-sm text-red-600">Bukti custodian kedaluwarsa atau berubah; perlu attestation baru.</p>}
   {q.data?.readiness==='READY_POSTNATIVE_OWNER'&&<div className="space-y-2">
     <p className="text-sm">Bukti capture native BLOCKED telah dicatat oleh custodian independen. Tindakan ini hanya mengizinkan satu pemulihan DEV baru, bukan mengubah laporan BLOCKED, membuat ACK, atau menyatakan PASS.</p>
     <Button size="sm" disabled={postnativeLocked||q.isFetching}
       onClick={()=>{if(!postnativeLocked)approval.mutate()}}>
       {approval.isPending?'Memverifikasi persetujuan…':'Setujui pemulihan post-native B001-06 (Owner)'}
     </Button>
   </div>}
   {q.data?.readiness==='POSTNATIVE_OWNER_APPROVED'&&
     <p role="status" className="text-sm text-green-700">Persetujuan post-native baru tercatat. Lease dan eksekusi worker harus diverifikasi terpisah.</p>}
   {q.data?.readiness==='POSTNATIVE_APPROVAL_EXPIRED'&&
     <p role="alert" className="text-sm text-red-600">
       Persetujuan Owner sebelumnya tercatat, tetapi bukti custodian sudah melewati
       jendela validasi 5 menit untuk claim. Diperlukan verifikasi custodian baru
       dan persetujuan Owner baru. Receipt lama tetap disimpan; tidak ada claim otomatis.
     </p>}
   {q.data?.readiness==='READY_POSTNATIVE_OWNER_REAPPROVAL'&&<div className="space-y-2">
     <p className="text-sm">Custodian independen sudah mencatat bukti baru setelah
       persetujuan sebelumnya kedaluwarsa. Tindakan ini membuat persetujuan Owner
       terpisah, bukan memperpanjang receipt lama atau mengeksekusi worker.</p>
     <Button size="sm" disabled={postnativeLocked||q.isFetching}
       onClick={()=>{if(!postnativeLocked)renewedApproval.mutate()}}>
       {renewedApproval.isPending?'Memverifikasi receipt baru…':
         'Setujui ulang pemulihan post-native B001-06 (Owner)'}
     </Button>
   </div>}
   {q.data?.readiness==='POSTNATIVE_OWNER_REAPPROVED'&&
     <p role="status" className="text-sm text-green-700">
       Persetujuan Owner baru sudah dicatat setelah attestation custodian baru.
       Lease, native worker, dan ACK tetap memerlukan verifikasi dan izin terpisah.
     </p>}
   {renewedApproval.isError&&
     <p role="alert" className="text-sm text-red-600">{renewedApproval.error.message}</p>}
   {q.data?.readiness==='POSTNATIVE_RENEWAL_EXHAUSTED'&&
     <p role="alert" className="text-sm text-red-600">
       Kesempatan satu kali pembaruan custodian dan Owner juga sudah kedaluwarsa
       atau tidak valid. Jangan mengulang claim; perlu pemeriksaan manual oleh
       custodian dan Owner sebelum jalur pemulihan berikutnya dapat dirancang.
     </p>}
   {q.data?.readiness==='POSTNATIVE_LEASE_CLAIMED'&&
     <p role="status" className="text-sm">Lease post-native telah dicatat. Hasil native dan ACK masih harus dibuktikan secara independen.</p>}
   {q.data?.readiness==='POSTNATIVE_LEASE_EXPIRED'&&
     <p role="alert" className="text-sm text-red-600">Lease post-native kedaluwarsa; tidak ada retry otomatis.</p>}
   {approval.isError&&
     <p role="alert" className="text-sm text-red-600">{approval.error.message}</p>}
 </div>;
}
