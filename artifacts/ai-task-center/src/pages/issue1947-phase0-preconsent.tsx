import {useEffect,useMemo,useState} from "react";
import {useAuth} from "@/contexts/auth-context";
import {getStoredToken} from "@/lib/auth-api";
import {
  ISSUE1947_DEV_HOST,ISSUE1947_PRECONSENT_PAGE,
  ISSUE1947_TARGET_SOURCE_SHA,stageIssue1947GoogleStepup
} from "@/lib/issue1947-phase0-preconsent-flow";
import {
  clearIssue1947PreconsentMemory,
  issue1947PreconsentMemoryState,
  getIssue1947PreconsentStatus,
  issueIssue1947Phase0Preconsent,
  confirmIssue1947Phase0Preconsent
} from "@/lib/issue1947-phase0-preconsent-client";
import {Card,CardContent,CardDescription,CardHeader,CardTitle} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Alert,AlertDescription,AlertTitle} from "@/components/ui/alert";
import {CheckCircle2,Clock3,KeyRound,LockKeyhole,ShieldAlert} from "lucide-react";

type Readiness="checking"|"ready"|"off"|"denied";
export default function Issue1947Phase0PreconsentPage(){
  const {user,isAuthenticated,isLoading}=useAuth();
  const [ready,setReady]=useState<Readiness>("checking");
  const [refresh,setRefresh]=useState(0);
  const [busy,setBusy]=useState(false);
  const [otp,setOtp]=useState("");
  const [error,setError]=useState<string|null>(null);
  const [recorded,setRecorded]=useState(false);
  const [clock,setClock]=useState(Date.now());

  const devHost=typeof window!=="undefined"&&
    window.location.hostname===ISSUE1947_DEV_HOST;
  const superAdmin=isAuthenticated&&user?.role==="super_admin"&&
    (user.companyId===null||user.companyId==="default");
  const memory=useMemo(()=>issue1947PreconsentMemoryState(clock),[clock]);
  const remaining=memory.expiresAtMs?
    Math.max(0,Math.ceil((memory.expiresAtMs-clock)/1000)):0;

  useEffect(()=>{
    const id=window.setInterval(()=>setClock(Date.now()),1000);
    return ()=>window.clearInterval(id);
  },[]);
  useEffect(()=>{
    if(isLoading)return;
    if(!superAdmin||!devHost){
      clearIssue1947PreconsentMemory();
      setReady("denied");
      return;
    }
    const appToken=getStoredToken();
    if(!appToken){clearIssue1947PreconsentMemory();setReady("denied");return}
    let cancelled=false;
    setReady("checking");
    void getIssue1947PreconsentStatus({appToken}).then(()=>{
      if(!cancelled)setReady("ready");
    }).catch(()=>{
      if(!cancelled){setReady("off");clearIssue1947PreconsentMemory()}
    });
    return ()=>{cancelled=true};
  },[isLoading,superAdmin,devHost,user?.id,refresh]);

  const beginGoogle=()=>{
    if(busy||!superAdmin||!devHost||ready!=="ready")return;
    setError(null);setOtp("");setRecorded(false);
    clearIssue1947PreconsentMemory();
    try{
      stageIssue1947GoogleStepup({host:window.location.hostname,
        storage:window.sessionStorage});
      // Use existing OAuth endpoint, no token ever stored in URL manually.
      window.location.assign("/api/auth/google/start");
    }catch{
      setError("Tidak dapat menyiapkan verifikasi Google. OTP belum diminta.");
    }
  };
  const sendCode=async()=>{
    if(busy||memory.phase!=="google_ready"||ready!=="ready")return;
    const appToken=getStoredToken();
    if(!appToken){setError("Sesi berakhir. Verifikasi Google ulang.");return}
    setBusy(true);setError(null);setOtp("");setRecorded(false);
    try{
      // Read-only live readiness is rechecked before every OTP issue.
      await getIssue1947PreconsentStatus({appToken});
      await issueIssue1947Phase0Preconsent({appToken});
      setClock(Date.now());
    }catch{
      setError("Pengiriman OTP belum terverifikasi. Jangan mengulang permintaan otomatis.");
      setClock(Date.now());
    }finally{setBusy(false)}
  };
  const confirm=async()=>{
    if(busy||memory.phase!=="issued"||ready!=="ready")return;
    const appToken=getStoredToken();
    if(!appToken||!/^[0-9]{8}$/.test(otp)){
      setError("Masukkan delapan digit kode OTP.");
      return;
    }
    setBusy(true);setError(null);
    try{
      const result=await confirmIssue1947Phase0Preconsent({appToken,otp});
      if(!result.receiptId||!result.receiptSha256)
        throw Error("ISSUE1947_UNVERIFIED_RECEIPT");
      setRecorded(true);
    }catch{
      setError("Persetujuan belum terbukti tercatat. Kode tidak boleh dikirim ulang.");
    }finally{
      setOtp("");setClock(Date.now());setBusy(false);
    }
  };

  if(isLoading)return <p className="p-8">Memeriksa sesi Super Admin DEV...</p>;
  if(!devHost||!superAdmin)return <Alert variant="destructive" className="m-6 max-w-2xl">
    <ShieldAlert className="h-4 w-4"/>
    <AlertTitle>Akses terbatas</AlertTitle>
    <AlertDescription>Halaman ini khusus Super Admin pada AI Task DEV.</AlertDescription>
  </Alert>;
  return <div className="p-5 md:p-8 max-w-3xl mx-auto space-y-5">
    <header className="space-y-2">
      <p className="text-xs uppercase tracking-widest text-muted-foreground">CST-DEV · Issue #1947 · Phase-0</p>
      <h1 className="text-2xl font-semibold flex items-center gap-2"><KeyRound className="h-6 w-6"/>Persetujuan pra-aktivasi Phase-0</h1>
      <p className="text-sm text-muted-foreground">
        Verifikasi Google Super Admin dan OTP email khusus untuk rencana cutover Phase-0 DEV.
      </p>
    </header>
    <Alert>
      <LockKeyhole className="h-4 w-4"/>
      <AlertTitle>Persetujuan ini bukan aktivasi otomatis</AlertTitle>
      <AlertDescription>
        Server harus memverifikasi source GitHub dan bundle yang tepat.
        Bukti OTP hanya mencatat niat Owner; izin deployment, migrasi database,
        worker dan PROD tetap melalui pengaman terpisah.
      </AlertDescription>
    </Alert>
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Otorisasi Source Phase-0 DEV</CardTitle>
        <CardDescription>
          Commit target {ISSUE1947_TARGET_SOURCE_SHA.slice(0,12)} · Akun Super Admin aktif
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">
            {ready==="ready"?"Server siap menerima verifikasi Google":
             ready==="checking"?"Memeriksa kesiapan server":
             ready==="off"?"OTP pra-aktivasi belum aktif pada server":"Akses ditolak"}
          </span>
          <Button type="button" variant="outline" size="sm"
            disabled={busy||ready==="checking"} onClick={()=>{
              setRefresh(x=>x+1);setError(null);
            }}>Periksa kesiapan</Button>
        </div>
        {recorded?<Alert>
          <CheckCircle2 className="h-4 w-4"/>
          <AlertTitle>Niat Owner tercatat</AlertTitle>
          <AlertDescription>
            Bukti OTP telah dikonfirmasi untuk Phase-0 DEV. Ini belum
            mengaktifkan runtime atau memberikan izin PROD.
          </AlertDescription>
        </Alert>:null}
        {!recorded&&ready==="ready"&&memory.phase==="idle"?
          <Button type="button" disabled={busy} onClick={beginGoogle}>
            Verifikasi Google untuk Phase-0
          </Button>:null}
        {!recorded&&ready==="ready"&&memory.phase==="google_ready"?
          <Button type="button" disabled={busy} onClick={sendCode}>
            Kirim OTP email khusus Phase-0
          </Button>:null}
        {!recorded&&ready==="ready"&&memory.phase==="issued"?
          <div className="space-y-3">
            <p className="text-sm">Periksa email Owner. Kode hanya dapat dipakai sekali.</p>
            <p className="flex gap-2 items-center text-sm"><Clock3 className="h-4 w-4"/>Sisa {remaining} detik</p>
            <Input type="text" inputMode="numeric" autoComplete="one-time-code"
              pattern="[0-9]{8}" maxLength={8} value={otp}
              placeholder="8 digit OTP"
              onChange={ev=>setOtp(ev.target.value.replace(/[^0-9]/g,"").slice(0,8))}
              aria-label="Kode OTP pra-aktivasi Phase-0"/>
            <Button type="button" disabled={busy||otp.length!==8}
              onClick={confirm}>Konfirmasi persetujuan Phase-0 DEV</Button>
          </div>:null}
        {error?<Alert variant="destructive">
          <ShieldAlert className="h-4 w-4"/>
          <AlertTitle>Belum terverifikasi</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>:null}
        <p className="text-xs text-muted-foreground">
          Semua token Google dan kode OTP hanya berada dalam memori sementara.
          Halaman ini tidak menyimpan token ke URL atau browser storage.
        </p>
      </CardContent>
    </Card>
  </div>;
}
