import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getB00106OpenaiSolutionAdmission, acceptB00106FunctionalSolution,
  getOwnerBridgeRegistry, getAutonomousBatchDetail, linkAutonomousBatchJobBridge,
  type AutonomousBatchBridgeLinkRequest,
} from '@workspace/api-client-react';
import { getStoredUser, readB00106NoEffectReadiness, approveB00106NoEffectReclaim,
  readB00106Retry1Readiness, approveB00106Retry1 } from '@/lib/auth-api';
import {
  B00106_BATCH_ID, B00106_JOB_KEY, isB00106Target, parseB00106Admission,
  canLinkB00106Bridge, canAcceptB00106Solution, resolveB00106BridgeLink,
  linkB00106ReviewedBridge, acceptB00106ReviewedSolution,
  type B00106OwnerContext, type B00106OwnerReview,
} from '@/lib/b00106-owner-solution';
import { B00106PostnativeOwner } from '@/components/b00106-postnative-owner';
import { Button } from '@/components/ui/button';

type Props = Omit<B00106OwnerContext, 'hostname' | 'owner'>;
const requestOptions = () => ({ signal: AbortSignal.timeout(15000) });
const readAdmission = () => getB00106OpenaiSolutionAdmission(B00106_BATCH_ID, { companyId: 'default' }, requestOptions());
const readBatch = () => getAutonomousBatchDetail(B00106_BATCH_ID, { companyId: 'default' }, requestOptions());
const readRegistry = () => getOwnerBridgeRegistry({ includeArchived: true }, requestOptions());

export function B00106OwnerSolution(props: Props) {
  const client = useQueryClient();
  const context: B00106OwnerContext = { ...props, hostname: window.location.hostname, owner: getStoredUser()?.role === 'super_admin' };
  const visible = context.owner && isB00106Target(context.hostname, props.batchId, props.jobKey);
  const admission = useQuery({
    queryKey: ['b00106-openai-admission', props.batchId], enabled: visible, retry: false, refetchOnWindowFocus: false,
    queryFn: async () => parseB00106Admission(await readAdmission()),
  });
  const currentAdmission = admission.isError ? undefined : admission.data;
  const review: B00106OwnerReview = { context, admission: currentAdmission };
  const latest = useRef(review);
  latest.current = review;
  const current = (): B00106OwnerReview => ({
    ...latest.current,
    context: { ...latest.current.context, hostname: window.location.hostname, owner: getStoredUser()?.role === 'super_admin' },
  });
  const linkAllowed = canLinkB00106Bridge(context, currentAdmission);
  const acceptAllowed = canAcceptB00106Solution(context, currentAdmission);
  const registry = useQuery({
    queryKey: ['b00106-owner-bridge', props.batchId, admission.data?.config?.releaseId, admission.data?.config?.sourceCommit],
    enabled: visible && linkAllowed && !admission.isFetching, retry: false, refetchOnWindowFocus: false,
    queryFn: async () => resolveB00106BridgeLink(await readRegistry()),
  });
  const invalidate = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['autonomous-batch', props.batchId] }),
      client.invalidateQueries({ queryKey: ['autonomous-batches'] }),
      client.invalidateQueries({ queryKey: ['b00106-openai-admission', props.batchId] }),
      client.invalidateQueries({ queryKey: ['b00106-owner-bridge', props.batchId] }),
      client.invalidateQueries({ queryKey: ['b00106-reclaim-readiness', props.batchId] }),
      client.invalidateQueries({ queryKey: ['b00106-retry1-readiness', props.batchId] }),
      client.invalidateQueries({ queryKey: ['b00106-postnative-readiness', props.batchId] }),
    ]);
  };
  const link = useMutation({
    retry: false,
    mutationFn: (input: { review: B00106OwnerReview; request: AutonomousBatchBridgeLinkRequest }) =>
      linkB00106ReviewedBridge(input.review, input.request, {
        current, readAdmission, readBatch, readRegistry,
        link: request => linkAutonomousBatchJobBridge(B00106_BATCH_ID, B00106_JOB_KEY, request, { companyId: 'default' }, requestOptions()),
      }),
    onSettled: invalidate,
  });
  const accept = useMutation({
    retry: false,
    mutationFn: (snapshot: B00106OwnerReview) => acceptB00106ReviewedSolution(snapshot, {
      current, readAdmission, readBatch,
      accept: () => acceptB00106FunctionalSolution(B00106_BATCH_ID, { acceptanceKind: 'FUNCTIONAL' }, { companyId: 'default' }, requestOptions()),
    }),
    onSettled: invalidate,
  });
  const reclaim = useQuery({
    queryKey: ['b00106-reclaim-readiness', props.batchId],
    enabled: visible && props.status === 'PENDING' &&
      props.bridgeJobId === '978fd789-c82f-487a-8a6c-ba5039f0bf5c' &&
      props.callbackId === 'b00106-owner-978fd789-c82f-487a-8a6c-ba5039f0bf5c',
    retry: false, refetchOnWindowFocus: false,
    queryFn: readB00106NoEffectReadiness,
  });
  const approveReclaim = useMutation({
    retry: false,
    mutationFn: async () => {
      if (getStoredUser()?.role !== 'super_admin' || !isB00106Target(window.location.hostname, props.batchId, props.jobKey))
        throw new Error('Sesi Owner B001-06 belum terkonfirmasi.');
      const data = await readB00106NoEffectReadiness();
      if (data.enabled !== true || data.readiness !== 'READY_OWNER_APPROVAL' ||
          data.bridgeJobId !== props.bridgeJobId ||
          !data.originalClaimReceiptId || !data.custodianReceiptId || !data.evidenceSha256)
        throw new Error('Bukti custodian B001-06 telah berubah atau belum siap. Muat ulang kesiapan.');
      const response = await approveB00106NoEffectReclaim({
        originalClaimReceiptId: data.originalClaimReceiptId,
        custodianReceiptId: data.custodianReceiptId,
        evidenceSha256: data.evidenceSha256,
      });
      if (!response.recorded || response.bridgeJobId !== props.bridgeJobId || !response.receiptId)
        throw new Error('Persetujuan Owner belum tercatat sesuai bridge B001-06.');
      const verified = await readB00106NoEffectReadiness();
      if (!['OWNER_APPROVED', 'LEASE_RECLAIMED'].includes(verified.readiness) || verified.bridgeJobId !== props.bridgeJobId)
        throw new Error('Persetujuan masih perlu diverifikasi. Periksa kembali status B001-06.');
      return response;
    },
    onSettled: invalidate,
  });
  const retry1 = useQuery({
    queryKey: ['b00106-retry1-readiness', props.batchId],
    enabled: visible && props.status === 'PENDING' &&
      props.bridgeJobId === '978fd789-c82f-487a-8a6c-ba5039f0bf5c' &&
      props.callbackId === 'b00106-owner-978fd789-c82f-487a-8a6c-ba5039f0bf5c',
    retry: false, refetchOnWindowFocus: false,
    queryFn: readB00106Retry1Readiness,
  });
  const approveRetry1 = useMutation({
    retry: false,
    mutationFn: async () => {
      if (getStoredUser()?.role !== 'super_admin' ||
        !isB00106Target(window.location.hostname, props.batchId, props.jobKey))
        throw new Error('Sesi Super Admin untuk B001-06 belum terkonfirmasi.');
      const data = await readB00106Retry1Readiness();
      if (data.enabled !== true || data.readiness !== 'READY_RETRY_OWNER_APPROVAL' ||
          data.bridgeJobId !== props.bridgeJobId || !data.currentClaimReceiptId ||
          !data.custodianReceiptId || !data.evidenceSha256)
        throw new Error('Bukti custodian untuk pemulihan ulang tidak siap atau berubah.');
      const response = await approveB00106Retry1({
        currentClaimReceiptId: data.currentClaimReceiptId,
        custodianReceiptId: data.custodianReceiptId,
        evidenceSha256: data.evidenceSha256,
      });
      if (!response.recorded || response.bridgeJobId !== props.bridgeJobId || !response.receiptId)
        throw new Error('Persetujuan ulang Owner tidak tercatat sesuai bridge.');
      const verified = await readB00106Retry1Readiness();
      if (!['RETRY_OWNER_APPROVED', 'RETRY_LEASE_RECLAIMED'].includes(verified.readiness) ||
          verified.bridgeJobId !== props.bridgeJobId)
        throw new Error('Persetujuan ulang belum dapat diverifikasi.');
      return response;
    },
    onSettled: invalidate,
  });
  const busy = link.isPending || accept.isPending || approveReclaim.isPending || approveRetry1.isPending;
  const admitted = admission.data?.enabled === true && !admission.isError;
  const complete = props.status === 'PASS' && props.checkpoint?.startsWith('FUNCTIONAL_COMPLETE_B00106 ');
  if (!visible) return null;
  return <section className="mt-4 space-y-3 rounded-lg border p-4" aria-labelledby="b00106-solution-title">
    <h2 id="b00106-solution-title" className="font-semibold">Solusi otomatis OpenAI B001-06</h2>
    <p className="text-sm text-muted-foreground">Alur memeriksa kegagalan JSON, meminta solusi OpenAI yang dibatasi, lalu menjalankan dan memverifikasi perbaikan pada pekerjaan yang sama. Bukti kegagalan awal tetap dipertahankan.</p>
    {admission.isFetching && <p role="status" className="text-sm">Membaca kesiapan B001-06…</p>}
    {admission.isError && <p role="alert" className="text-sm text-red-600">Kesiapan belum dapat dibaca. {admission.error.message}</p>}
    {!admission.isFetching && !admission.isError && admission.data?.proposal && <p className="text-sm">B001-06 belum diaktifkan untuk eksekusi.</p>}
    {!admission.isFetching && !admission.isError && admission.data?.proposal === false && !admission.data.predecessorReady &&
      <p className="text-sm">Menunggu B001-05 diterima sebagai selesai secara fungsional.</p>}
    <Button size="sm" variant="outline" disabled={busy || admission.isFetching || registry.isFetching} onClick={() => { void invalidate(); }}>
      Muat ulang kesiapan
    </Button>
    {admitted && <p className="text-sm">Model OpenAI: <strong>{admission.data?.config?.model}</strong>.</p>}
    {linkAllowed && <div className="space-y-2">
      {registry.isFetching && <p role="status" className="text-sm">Memeriksa bridge terdaftar…</p>}
      {registry.isError && <p role="alert" className="text-sm text-red-600">{registry.error.message}</p>}
      {registry.data && !registry.isFetching && !registry.isError && <>
        <p className="text-sm">Bridge B001-06 terdaftar: <code className="break-all">{registry.data.bridgeJobId}</code>.</p>
        <Button size="sm" disabled={busy || admission.isFetching} onClick={() => {
          if (registry.data) link.mutate({ review: current(), request: registry.data });
        }}>{link.isPending ? 'Menghubungkan…' : 'Hubungkan bridge B001-06 (Owner)'}</Button>
      </>}
    </div>}
    {props.bridgeJobId && props.callbackId && <details className="text-xs text-muted-foreground">
      <summary>Identitas pekerjaan terhubung</summary>
      <p className="mt-1 break-all">Bridge: {props.bridgeJobId}</p>
      <p className="break-all">Callback: {props.callbackId}</p>
    </details>}
    {link.isSuccess && <p role="status" className="text-sm text-green-700">Bridge dan callback B001-06 telah cocok pada pembacaan ulang batch.</p>}
    {link.isError && <p role="alert" className="text-sm text-red-600">{link.error.message}</p>}
    {reclaim.isError && <p role="alert" className="text-sm text-red-600">Status pemulihan lease belum dapat dibaca. Muat ulang kesiapan.</p>}
    {reclaim.data?.enabled === true && props.status === 'PENDING' && <div className="space-y-2 border-t pt-3">
      <p className="text-sm font-medium">Pemulihan lease B001-06</p>
      {reclaim.data.readiness === 'WAITING_CUSTODIAN' &&
        <p className="text-sm text-muted-foreground">Menunggu verifikasi no-effect independen pada DELL; Owner belum perlu menyetujui.</p>}
      {reclaim.data.readiness === 'EVIDENCE_EXPIRED_OR_CHANGED' &&
        <p className="text-sm text-muted-foreground">Bukti custodian kedaluwarsa atau berubah. Diperlukan verifikasi baru.</p>}
      {reclaim.data.readiness === 'READY_OWNER_APPROVAL' &&
        <div className="space-y-2">
          <p className="text-sm">Custodian telah mencatat bukti. Persetujuan ini hanya mengizinkan proses reclaim DEV untuk bridge yang sama, bukan menyatakan job PASS.</p>
          <Button size="sm" disabled={busy || reclaim.isFetching} onClick={() => approveReclaim.mutate()}>
            {approveReclaim.isPending ? 'Memverifikasi persetujuan…' : 'Setujui pemulihan lease B001-06 (Owner)'}
          </Button>
        </div>}
      {(reclaim.data.readiness === 'OWNER_APPROVED' || approveReclaim.isSuccess) &&
        <p role="status" className="text-sm text-green-700">Persetujuan Owner telah tercatat. Lease baru dan hasil worker harus diverifikasi secara terpisah.</p>}
      {reclaim.data.readiness === 'LEASE_RECLAIMED' &&
        <p role="status" className="text-sm text-green-700">Lease recovery sudah diterbitkan. Menunggu bukti eksekusi native dan ACK independen; B001-06 belum PASS.</p>}
      {(reclaim.data.readiness === 'IDENTITY_MISMATCH' || reclaim.data.readiness === 'RECONCILIATION_REQUIRED') &&
        <p role="alert" className="text-sm text-red-600">Identitas atau riwayat B001-06 perlu direkonsiliasi sebelum lanjut.</p>}
    </div>}
    {approveReclaim.isError && <p role="alert" className="text-sm text-red-600">{approveReclaim.error.message}</p>}
    {retry1.isError && <p role="alert" className="text-sm text-red-600">Status pemulihan ulang belum dapat dibaca; jangan memulai worker.</p>}
    {props.status === 'PENDING' && retry1.data && <div className="space-y-2 border-t pt-3">
      <p className="text-sm font-medium">Pemulihan ulang lease B001-06 setelah handoff kedaluwarsa</p>
      {retry1.data.readiness === 'RETRY_DISABLED' &&
        <p className="text-sm text-muted-foreground">Pemulihan ulang belum diaktifkan; menunggu pemeriksaan source, DELL, dan root custody. Persetujuan pertama tidak berlaku otomatis untuk klaim baru.</p>}
      {retry1.data.readiness === 'WAITING_RETRY_CUSTODIAN' &&
        <p className="text-sm text-muted-foreground">Menunggu bukti no-effect baru dari custodian independen setelah lease kedua kedaluwarsa.</p>}
      {retry1.data.readiness === 'RETRY_EVIDENCE_EXPIRED_OR_CHANGED' &&
        <p className="text-sm text-muted-foreground">Bukti custodian sudah kedaluwarsa atau berubah. Diperlukan bukti baru.</p>}
      {retry1.data.readiness === 'READY_RETRY_OWNER_APPROVAL' &&
        <div className="space-y-2">
          <p className="text-sm">Custodian telah mencatat bukti baru. Tindakan ini mengizinkan satu reclaim baru khusus CST-DEV, bukan eksekusi otomatis atau hasil PASS.</p>
          <Button size="sm" disabled={busy || retry1.isFetching}
            onClick={() => approveRetry1.mutate()}>
            {approveRetry1.isPending ? 'Memverifikasi persetujuan ulang…' : 'Setujui pemulihan ulang B001-06 (Owner)'}
          </Button>
        </div>}
      {(['RETRY_OWNER_APPROVED', 'RETRY_LEASE_RECLAIMED'].includes(retry1.data.readiness) || approveRetry1.isSuccess) &&
        <p role="status" className="text-sm text-green-700">Persetujuan ulang telah tercatat. Claim baru dan hasil worker tetap perlu dibuktikan sendiri.</p>}
      {retry1.data.readiness === 'RETRY_LEASE_EXPIRED' &&
        <p role="alert" className="text-sm text-red-600">Lease pemulihan ulang kedaluwarsa. Tidak ada eksekusi ulang otomatis.</p>}
    </div>}
    {approveRetry1.isError && <p role="alert" className="text-sm text-red-600">{approveRetry1.error.message}</p>}

    <div className="border-t pt-3 space-y-1">
      <p className="text-sm font-medium">OTP email Owner B001-06 (DEV)</p>
      <p className="text-xs text-muted-foreground">Verifikasi identitas dan OTP tanpa memberikan izin release, worker atau ACK.</p>
      <a href="/gpt02/b00106-owner-otp" className="text-sm text-primary underline underline-offset-2">
        Buka verifikasi OTP Owner
      </a>
    </div>
    <B00106PostnativeOwner batchId={props.batchId} jobKey={props.jobKey} status={props.status}
      bridgeJobId={props.bridgeJobId} callbackId={props.callbackId} />
    {admitted && props.status === 'FAILED' && !acceptAllowed && <p className="text-sm">
      Kegagalan awal sudah tercatat. Hasil solusi dan eksekusi akan muncul di job ini setelah diverifikasi.
    </p>}
    {acceptAllowed && <div className="space-y-2">
      <p className="text-sm">Hasil eksekusi sudah tercatat. Penerimaan akan memeriksa rangkaian bukti dan ACK penerima independen langsung dari server.</p>
      <Button size="sm" disabled={busy || admission.isFetching} onClick={() => accept.mutate(current())}>
        {accept.isPending ? 'Memverifikasi hasil…' : 'Verifikasi & terima solusi B001-06 (Owner)'}
      </Button>
    </div>}
    {accept.isError && <p role="alert" className="text-sm text-red-600">{accept.error.message} Muat ulang untuk membaca status terbaru.</p>}
    {(complete || accept.isSuccess) && <p role="status" className="text-sm text-green-700">Server mengonfirmasi PASS fungsional B001-06 berdasarkan bukti solusi, eksekusi, dan ACK independen.</p>}
  </section>;
}
