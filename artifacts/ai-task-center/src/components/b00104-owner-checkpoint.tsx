import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { recordAutonomousBatchWorkerCheckpoint, type AutonomousBatchWorkerCheckpointRequest } from '@workspace/api-client-react';
import { getStoredUser } from '@/lib/auth-api';
import { B00104_BATCH_ID, B00104_JOB_KEY } from '@/lib/b00104-owner-bridge-link';
import { canRecordB00104Checkpoint, prepareB00104WorkerCheckpoint, isB00104CheckpointRecorded, isB00104FunctionalTarget } from '@/lib/b00104-worker-checkpoint';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

type Props = { batchId: string; jobKey: string; status: string; bridgeJobId: string | null; callbackId: string | null; updatedAt: string };

export function B00104OwnerCheckpoint({ batchId, jobKey, status, bridgeJobId, callbackId, updatedAt }: Props) {
  const client = useQueryClient();
  const [rawReport, setRawReport] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const owner = getStoredUser()?.role === 'super_admin';
  const allowed = canRecordB00104Checkpoint(window.location.hostname, owner, batchId, jobKey, status, bridgeJobId, callbackId);
  useEffect(() => { setAcknowledged(false); }, [rawReport, bridgeJobId, callbackId, updatedAt]);
  const preview = useMemo(() => {
    if (!rawReport.trim() || !bridgeJobId || !callbackId) return { value: null, error: null };
    try {
      return { value: prepareB00104WorkerCheckpoint(rawReport, { bridgeJobId, callbackId, expectedUpdatedAt: updatedAt }), error: null };
    } catch (error) {
      return { value: null, error: error instanceof Error ? error.message : 'Laporan checkpoint belum valid.' };
    }
  }, [rawReport, bridgeJobId, callbackId, updatedAt]);
  const checkpoint = useMutation({
    mutationFn: async (request: AutonomousBatchWorkerCheckpointRequest) => {
      if (!acknowledged || !canRecordB00104Checkpoint(window.location.hostname, getStoredUser()?.role === 'super_admin', batchId, jobKey, status, bridgeJobId, callbackId))
        throw new Error('Konfirmasi Owner atau konteks B001-04 sudah berubah. Periksa laporan kembali.');
      const result = await recordAutonomousBatchWorkerCheckpoint(B00104_BATCH_ID, B00104_JOB_KEY, request, { companyId: 'default' });
      if (!isB00104CheckpointRecorded(result, request.workerRun.runId))
        throw new Error('Penyimpanan checkpoint belum terkonfirmasi. Muat ulang batch sebelum mencoba kembali.');
      return result;
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['autonomous-batch', batchId] }),
        client.invalidateQueries({ queryKey: ['autonomous-batches'] }),
      ]);
    },
  });
  const sameScope = owner && isB00104FunctionalTarget(window.location.hostname, batchId, jobKey);
  const sameLink = checkpoint.variables?.bridgeJobId === bridgeJobId && checkpoint.variables?.callbackId === callbackId;
  if (!sameScope || (!allowed && !(checkpoint.isSuccess && sameLink))) return null;
  return <section className="mt-4 space-y-3 rounded-lg border p-4" aria-labelledby="b00104-checkpoint-title">
    <h2 id="b00104-checkpoint-title" className="font-semibold">Uji pemulihan terkontrol B001-04</h2>
    {checkpoint.isSuccess ? <p role="status" className="text-sm text-green-700">
      Checkpoint run <code className="break-all">{checkpoint.data.runId}</code> {checkpoint.data.duplicate ? 'sudah tercatat' : 'tersimpan'} sebagai PARTIAL. Riwayat bukti dipertahankan.
    </p> : <>
      <p className="text-sm text-muted-foreground">Catat langkah awal yang benar-benar selesai di OpenClaw DELL. Jeda ini sengaja dilakukan untuk menguji kelanjutan pekerjaan dari checkpoint.</p>
      <div className="space-y-1">
        <Label htmlFor="b00104-native-report">Laporan JSON asli OpenClaw</Label>
        <Textarea id="b00104-native-report" rows={7} className="font-mono text-xs" value={rawReport} maxLength={262144} disabled={checkpoint.isPending}
          placeholder="Tempel keluaran JSON asli dari run OpenClaw DELL yang telah diperiksa."
          onChange={event => { setRawReport(event.target.value); checkpoint.reset(); }} />
      </div>
      {preview.error && <p role="alert" className="text-sm text-red-600">{preview.error}</p>}
      {preview.value && <div className="space-y-2 text-sm">
        <p>Run OpenClaw: <code className="break-all">{preview.value.runId}</code></p>
        <p>Sesi: <code className="break-all">{preview.value.sessionId}</code></p>
        <p><strong>Langkah yang sudah selesai:</strong> {preview.value.completedStep}</p>
        <p><strong>Langkah yang masih perlu dilanjutkan:</strong> {preview.value.remainingStep}</p>
        <p>Commit sumber: <code className="break-all">{preview.value.sourceCommit}</code></p>
        <p>File bukti: <code className="break-all">{preview.value.evidenceFile.path}</code></p>
        <p>SHA-256 bukti: <code className="break-all">{preview.value.evidenceFile.sha256}</code></p>
        <ul className="list-disc space-y-1 pl-5">{preview.value.evidence.map((evidence, index) => <li key={index} className="break-words">{evidence}</li>)}</ul>
        <div className="flex items-start gap-2 pt-2">
          <Checkbox id="b00104-controlled-pause-confirm" checked={acknowledged} disabled={checkpoint.isPending} onCheckedChange={value => setAcknowledged(value === true)} />
          <Label htmlFor="b00104-controlled-pause-confirm" className="font-normal leading-relaxed">Saya telah memeriksa laporan ini: langkah awal sudah dijalankan oleh OpenClaw DELL dan jeda tersebut merupakan uji pemulihan terkontrol.</Label>
        </div>
        <p className="text-xs text-muted-foreground">Penyimpanan mencatat status PARTIAL beserta bukti langkah awal. Recovery melanjutkan langkah yang tersisa setelah masa penugasan awal berakhir.</p>
        <Button size="sm" disabled={!acknowledged || checkpoint.isPending} onClick={() => {
          if (preview.value) checkpoint.mutate(preview.value.request);
        }}>{checkpoint.isPending ? 'Menyimpan checkpoint…' : 'Catat checkpoint PARTIAL (Owner)'}</Button>
      </div>}
      {checkpoint.isError && <p role="alert" className="text-sm text-red-600">{checkpoint.error.message}</p>}
    </>}
  </section>;
}
