import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getB00105FailedRecoveryAdmission, recordB00105FailureCheckpoint, acceptB00105FunctionalRecovery, linkAutonomousBatchJobBridge, type AutonomousBatchBridgeLinkRequest, type B00105FailureCheckpointRequest } from '@workspace/api-client-react';
import { getStoredUser } from '@/lib/auth-api';
import { B00105_BATCH_ID, B00105_JOB_KEY, isB00105Target, parseB00105Admission, canUseB00105Action, prepareB00105FailureCheckpoint,
  b00105ReviewKey, isB00105ReviewConfirmed, isB00105CheckpointRecorded, isB00105FunctionalAcceptance, canLinkB00105Bridge, prepareB00105BridgeLink, isB00105BridgeLinked, isB00105StoredLinkConfirmed, type B00105OwnerContext } from '@/lib/b00105-owner-recovery';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

type Props = { batchId: string; jobKey: string; status: string; bridgeJobId: string | null; callbackId: string | null; updatedAt: string };
type Prepared = Awaited<ReturnType<typeof prepareB00105FailureCheckpoint>>;
type Preview = { key: string; value: Prepared | null; error: string | null; pending: boolean };

export function B00105OwnerRecovery(props: Props) {
  const client = useQueryClient();
  const context: B00105OwnerContext = { ...props, hostname: window.location.hostname, owner: getStoredUser()?.role === 'super_admin' };
  const visible = context.owner && isB00105Target(context.hostname, props.batchId, props.jobKey);
  const [raw, setRaw] = useState('');
  const [registration, setRegistration] = useState('');
  const [linkConfirmed, setLinkConfirmed] = useState<string | null>(null);
  const [failureReceiptId, setFailureReceiptId] = useState('');
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [acceptConfirmed, setAcceptConfirmed] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const admission = useQuery({
    queryKey: ['b00105-failed-admission', props.batchId], enabled: visible, retry: false, refetchOnWindowFocus: false,
    queryFn: async () => parseB00105Admission(await getB00105FailedRecoveryAdmission(B00105_BATCH_ID, B00105_JOB_KEY, { companyId: 'default' }, { signal: AbortSignal.timeout(15000) })),
  });
  const admitted = !admission.isError && !admission.isFetching && admission.data?.enabled === true;
  const admissionId = admitted ? admission.data!.admissionId : null;
  const linkAllowed = admitted && canLinkB00105Bridge(context, admission.data);
  const linkKey = b00105ReviewKey(registration, '', context, admissionId);
  const linkPreview = useMemo(() => {
    if (!linkAllowed || !registration.trim() || !admissionId) return { value: null, error: null };
    try { return { value: prepareB00105BridgeLink(registration, admissionId), error: null }; }
    catch (error) { return { value: null, error: error instanceof Error ? error.message : 'Receipt registrasi belum valid.' }; }
  }, [linkAllowed, registration, admissionId]);
  const checkpointAllowed = admitted && canUseB00105Action(context, admission.data, 'checkpoint');
  const acceptAllowed = admitted && canUseB00105Action(context, admission.data, 'accept');
  const reviewKey = b00105ReviewKey(raw, failureReceiptId, context, admissionId);
  const acceptanceKey = b00105ReviewKey('', '', context, admissionId);
  const currentPreview = preview?.key === reviewKey ? preview : null;
  useEffect(() => { setConfirmed(null); setAcceptConfirmed(null); setLinkConfirmed(null); }, [props.bridgeJobId, props.callbackId, props.updatedAt, props.status, context.owner, context.hostname, admissionId]);
  const latest = useRef({ context, reviewKey, acceptanceKey, confirmed, acceptConfirmed, admission: admission.data, admitted, linkKey, linkConfirmed, linkReady: !!linkPreview.value, previewKey: currentPreview?.value ? currentPreview.key : null });
  latest.current = { context, reviewKey, acceptanceKey, confirmed, acceptConfirmed, admission: admission.data, admitted, linkKey, linkConfirmed, linkReady: !!linkPreview.value, previewKey: currentPreview?.value ? currentPreview.key : null };
  useEffect(() => {
    let active = true;
    if (!checkpointAllowed || !raw.trim() || !failureReceiptId || !props.bridgeJobId || !props.callbackId) { setPreview(null); return; }
    setPreview({ key: reviewKey, value: null, error: null, pending: true });
    void prepareB00105FailureCheckpoint(raw, { bridgeJobId: props.bridgeJobId, callbackId: props.callbackId, expectedUpdatedAt: props.updatedAt, failureReceiptId })
      .then(value => { if (active) setPreview({ key: reviewKey, value, error: null, pending: false }); })
      .catch(error => { if (active) setPreview({ key: reviewKey, value: null, error: error instanceof Error ? error.message : 'Laporan FAILED belum valid.', pending: false }); });
    return () => { active = false; };
  }, [checkpointAllowed, raw, failureReceiptId, props.bridgeJobId, props.callbackId, props.updatedAt, reviewKey]);
  const invalidate = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['autonomous-batch', props.batchId] }),
      client.invalidateQueries({ queryKey: ['autonomous-batches'] }),
      client.invalidateQueries({ queryKey: ['b00105-failed-admission', props.batchId] }),
    ]);
  };
  const freshAdmission = async (expectedId: string) => {
    const fresh = parseB00105Admission(await getB00105FailedRecoveryAdmission(B00105_BATCH_ID, B00105_JOB_KEY, { companyId: 'default' }, { signal: AbortSignal.timeout(15000) }));
    if (!fresh.enabled || fresh.admissionId !== expectedId) throw new Error('Admission berubah. Muat ulang dan tinjau kembali sebelum mengirim.');
    return fresh;
  };
  const bridgeLink = useMutation({
    retry: false,
    mutationFn: async (input: { request: AutonomousBatchBridgeLinkRequest; key: string; admissionId: string }) => {
      const ensureCurrent = () => {
        const state = latest.current;
        if (!state.admitted || !state.linkReady || input.key !== state.linkKey || state.linkConfirmed !== input.key || !canLinkB00105Bridge(state.context, state.admission))
          throw new Error('Konfirmasi registrasi atau konteks B001-05 berubah. Periksa kembali sebelum menghubungkan.');
      };
      ensureCurrent(); await freshAdmission(input.admissionId); ensureCurrent();
      const result = await linkAutonomousBatchJobBridge(B00105_BATCH_ID, B00105_JOB_KEY, input.request, { companyId: 'default' }, { signal: AbortSignal.timeout(15000) });
      if (!isB00105BridgeLinked(result, input.request)) throw new Error('Hubungan bridge belum terkonfirmasi. Muat ulang batch sebelum mencoba kembali.');
      return result;
    },
    onSettled: invalidate,
  });
  const checkpoint = useMutation({
    retry: false,
    mutationFn: async (input: { request: B00105FailureCheckpointRequest; key: string; admissionId: string }) => {
      const ensureCurrent = () => {
        const state = latest.current;
        if (!state.admitted || input.key !== state.reviewKey || !canUseB00105Action(state.context, state.admission, 'checkpoint') ||
            !isB00105ReviewConfirmed(state.confirmed, state.reviewKey, state.previewKey))
          throw new Error('Konfirmasi atau konteks laporan berubah. Tinjau ulang bukti kegagalan.');
      };
      ensureCurrent(); await freshAdmission(input.admissionId); ensureCurrent();
      const result = await recordB00105FailureCheckpoint(B00105_BATCH_ID, B00105_JOB_KEY, input.request, { companyId: 'default' }, { signal: AbortSignal.timeout(15000) });
      if (!isB00105CheckpointRecorded(result, input.request.workerRun.runId, input.admissionId))
        throw new Error('Penyimpanan belum terkonfirmasi. Muat ulang batch sebelum mencoba kembali.');
      return result;
    },
    onSettled: invalidate,
  });
  const acceptance = useMutation({
    retry: false,
    mutationFn: async (input: { key: string; admissionId: string }) => {
      const ensureCurrent = () => {
        const state = latest.current;
        if (!state.admitted || input.key !== state.acceptanceKey || state.acceptConfirmed !== input.key || !canUseB00105Action(state.context, state.admission, 'accept'))
          throw new Error('Konfirmasi penerimaan atau konteks B001-05 berubah. Muat ulang dan periksa kembali.');
      };
      ensureCurrent(); await freshAdmission(input.admissionId); ensureCurrent();
      const result = await acceptB00105FunctionalRecovery(B00105_BATCH_ID, B00105_JOB_KEY, { acceptanceKind: 'FUNCTIONAL' }, { companyId: 'default' }, { signal: AbortSignal.timeout(15000) });
      if (!isB00105FunctionalAcceptance(result)) throw new Error('PASS fungsional B001-05 belum terkonfirmasi. Muat ulang batch.');
      return result;
    },
    onSettled: invalidate,
  });
  const linkedReadback = bridgeLink.isSuccess && !!bridgeLink.variables && isB00105StoredLinkConfirmed(context, bridgeLink.variables.request);
  const busy = bridgeLink.isPending || checkpoint.isPending || acceptance.isPending;
  if (!visible) return null;
  return <section className="mt-4 space-y-3 rounded-lg border p-4" aria-labelledby="b00105-recovery-title">
    <h2 id="b00105-recovery-title" className="font-semibold">Proposal uji recovery FAILED B001-05</h2>
    <p className="text-sm text-muted-foreground">Skenario terkontrol: perintah awal benar-benar gagal dengan exit 75, lalu operasi yang sama dipulihkan. Pengujian source atau fixture tidak membuktikan hasil job ini.</p>
    {admission.isFetching && <p role="status" className="text-sm">Membaca admission dari server…</p>}
    {admission.isError && <p role="alert" className="text-sm text-red-600">Admission belum dapat dibaca. {admission.error.message}</p>}
    {!admission.isFetching && !admission.isError && admission.data?.enabled === false && <p className="text-sm">Menunggu aktivasi yang disetujui. Cakupan FAILED masih nonaktif; persetujuan PARTIAL tidak mengaktifkan B001-05.</p>}
    <Button size="sm" variant="outline" disabled={admission.isFetching || busy} onClick={() => { void admission.refetch(); }}>Muat ulang admission</Button>
    {admitted && <p className="text-xs text-muted-foreground">Referensi admission: <code className="break-all">{admissionId}</code>. Hasil tetap memerlukan bukti worker nyata dan ACK penerima independen.</p>}
    {admitted && (!props.bridgeJobId || !props.callbackId) && <p className="text-sm">Menunggu registrasi resmi dan penghubungan bridge asli B001-05 oleh Owner. Checkpoint baru tersedia setelah penugasan normal menghasilkan receipt WORKER_FAILED resmi.</p>}
    {linkAllowed && <div className="space-y-3">
      <Label htmlFor="b00105-registration">Keluaran registrasi producer resmi</Label>
      <Textarea id="b00105-registration" value={registration} rows={5} maxLength={32768} className="font-mono text-xs" disabled={busy}
        placeholder="Tempel keluaran REGISTERED dari orkestrasi producer yang telah diperiksa." onChange={event => { setRegistration(event.target.value); setLinkConfirmed(null); bridgeLink.reset(); }} />
      {linkPreview.error && <p role="alert" className="text-sm text-red-600">{linkPreview.error}</p>}
      {linkPreview.value && <div className="space-y-2 text-sm">
        <p>UUID bridge dari receipt: <code className="break-all">{linkPreview.value.request.bridgeJobId}</code></p>
        <p>Callback dari rencana registrasi: <code className="break-all">{linkPreview.value.request.callbackId}</code></p>
        <p>Commit sumber rencana: <code className="break-all">{linkPreview.value.sourceCommit}</code></p>
        <p>Receipt yang diberikan cocok dengan identitas B001-05 dan berstatus QUEUED. Server memeriksa bridge asli sebelum menghubungkannya.</p>
        <div className="flex items-start gap-2">
          <Checkbox id="b00105-link-confirm" checked={linkConfirmed === linkKey} disabled={busy} onCheckedChange={value => setLinkConfirmed(value === true ? linkKey : null)} />
          <Label htmlFor="b00105-link-confirm" className="font-normal leading-relaxed">Saya telah memeriksa receipt registrasi producer resmi, UUID bridge, dan callback untuk B001-05 ini.</Label>
        </div>
        <Button size="sm" disabled={busy || linkConfirmed !== linkKey} onClick={() => {
          if (linkPreview.value && admissionId) bridgeLink.mutate({ request: linkPreview.value.request, key: linkKey, admissionId });
        }}>{bridgeLink.isPending ? 'Menghubungkan…' : 'Hubungkan bridge asli B001-05 (Owner)'}</Button>
      </div>}
    </div>}
    {admitted && props.bridgeJobId && props.callbackId && <div className="text-xs text-muted-foreground">
      <p>Bridge terhubung: <code className="break-all">{props.bridgeJobId}</code></p>
      <p>Callback tersimpan: <code className="break-all">{props.callbackId}</code></p>
    </div>}
    {linkedReadback && <p role="status" className="text-sm text-green-700">Bridge asli dan callback B001-05 telah dikonfirmasi melalui pembacaan ulang batch.</p>}
    {bridgeLink.isSuccess && !linkedReadback && <p role="status" className="text-sm">Permintaan link diterima. Menunggu pembacaan ulang batch untuk mencocokkan callback tersimpan.</p>}
    {bridgeLink.isError && <p role="alert" className="text-sm text-red-600">{bridgeLink.error.message}</p>}
    {checkpoint.isSuccess && checkpoint.variables?.request.bridgeJobId === props.bridgeJobId && <p role="status" className="text-sm text-green-700">
      Checkpoint run <code className="break-all">{checkpoint.data.runId}</code> {checkpoint.data.duplicate ? 'sudah tercatat' : 'tersimpan'} sebagai FAILED. Bukti awal dipertahankan; ini belum menyelesaikan recovery.
    </p>}
    {checkpointAllowed && <div className="space-y-3">
      <p className="text-sm">Tinjau keluaran native DELL dan receipt kegagalan resmi yang berasal dari klaim normal. Server mencocokkan receipt, bridge, callback, dan riwayat sebelum menyimpan checkpoint.</p>
      <Label htmlFor="b00105-failure-receipt">ID receipt WORKER_FAILED resmi</Label>
      <Input id="b00105-failure-receipt" value={failureReceiptId} maxLength={36} disabled={busy} placeholder="UUID dari respons kegagalan resmi" onChange={event => { setFailureReceiptId(event.target.value); setConfirmed(null); checkpoint.reset(); }} />
      <Label htmlFor="b00105-native-report">Laporan JSON asli OpenClaw DELL</Label>
      <Textarea id="b00105-native-report" value={raw} rows={7} maxLength={262144} className="font-mono text-xs" disabled={busy} placeholder="Tempel keluaran JSON asli yang telah diperiksa." onChange={event => { setRaw(event.target.value); setConfirmed(null); checkpoint.reset(); }} />
      {currentPreview?.pending && <p role="status" className="text-sm">Memeriksa kontrak dan hash perintah…</p>}
      {currentPreview?.error && <p role="alert" className="text-sm text-red-600">{currentPreview.error}</p>}
      {currentPreview?.value && <div className="space-y-2 text-sm">
        <p>Run: <code className="break-all">{currentPreview.value.runId}</code></p>
        <p>Sesi: <code className="break-all">{currentPreview.value.sessionId}</code></p>
        <p><strong>Langkah yang dijalankan:</strong> {currentPreview.value.completedStep}</p>
        <p><strong>Langkah recovery tersisa:</strong> {currentPreview.value.remainingStep}</p>
        <p>Klasifikasi: TRANSIENT · exit 75</p>
        <p>Commit sumber: <code className="break-all">{currentPreview.value.sourceCommit}</code></p>
        <p>Perintah asli: <code className="break-all">{currentPreview.value.command.executable} {currentPreview.value.command.args.join(' ')}</code></p>
        <p>Direktori sumber: <code className="break-all">{currentPreview.value.command.cwd}</code></p>
        <p>SHA-256 perintah: <code className="break-all">{currentPreview.value.commandHash}</code></p>
        <p>File kegagalan: <code className="break-all">{currentPreview.value.evidenceFile.path}</code></p>
        <p>SHA-256 file: <code className="break-all">{currentPreview.value.evidenceFile.sha256}</code></p>
        <ul className="list-disc space-y-1 pl-5">{currentPreview.value.evidence.map((item, index) => <li key={index}>{item}</li>)}</ul>
        <div className="flex items-start gap-2">
          <Checkbox id="b00105-failure-confirm" checked={isB00105ReviewConfirmed(confirmed, reviewKey, currentPreview.key)} disabled={busy} onCheckedChange={value => setConfirmed(value === true ? reviewKey : null)} />
          <Label htmlFor="b00105-failure-confirm" className="font-normal leading-relaxed">Saya telah memeriksa kegagalan DELL yang nyata, file bukti, dan receipt WORKER_FAILED resmi. Ini merupakan skenario uji terkontrol yang tercatat pada admission.</Label>
        </div>
        <Button size="sm" disabled={busy || !isB00105ReviewConfirmed(confirmed, reviewKey, currentPreview.key)} onClick={() => {
          if (currentPreview.value && admissionId) checkpoint.mutate({ request: currentPreview.value.request, key: reviewKey, admissionId });
        }}>{checkpoint.isPending ? 'Menyimpan checkpoint…' : 'Catat kegagalan FAILED (Owner)'}</Button>
      </div>}
    </div>}
    {checkpoint.isError && <p role="alert" className="text-sm text-red-600">{checkpoint.error.message} Muat ulang batch sebelum mengirim ulang permintaan yang belum terkonfirmasi.</p>}
    {acceptAllowed && <div className="space-y-3">
      <p className="text-sm">Penerimaan fungsional memerlukan hasil recovery dari klaim baru pada bridge yang sama dan ACK independen. Lease awal harus berakhir secara alami sebelum recovery.</p>
      <div className="flex items-start gap-2">
        <Checkbox id="b00105-accept-confirm" checked={acceptConfirmed === acceptanceKey} disabled={busy} onCheckedChange={value => setAcceptConfirmed(value === true ? acceptanceKey : null)} />
        <Label htmlFor="b00105-accept-confirm" className="font-normal leading-relaxed">Saya telah meninjau bukti kegagalan, hasil recovery, dan verifikasi penerima independen sebelum meminta penerimaan fungsional.</Label>
      </div>
      <Button size="sm" disabled={busy || acceptConfirmed !== acceptanceKey} onClick={() => { if (admissionId) acceptance.mutate({ key: acceptanceKey, admissionId }); }}>
        {acceptance.isPending ? 'Memverifikasi penerimaan…' : 'Verifikasi & terima recovery FAILED (Owner)'}
      </Button>
    </div>}
    {acceptance.isSuccess && <p role="status" className="text-sm text-green-700">Server mengonfirmasi PASS fungsional B001-05 berdasarkan rantai bukti dan ACK independen.</p>}
    {acceptance.isError && <p role="alert" className="text-sm text-red-600">{acceptance.error.message} Muat ulang batch untuk membaca keadaan sumber.</p>}
  </section>;
}
