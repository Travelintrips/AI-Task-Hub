import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/contexts/auth-context";
import { getStoredToken } from "@/lib/auth-api";
import { isPassiveBridgeEvent, type PassiveEventClassification } from "@/lib/bridge-queue-presentation";
import { isEmployeeKasbonTask, isPendingBusinessTask, canNavigateToDevKasbonFinance, DEV_KASBON_FINANCE_URL, kasbonWorkflowState, kasbonWorkflowCounts, type KasbonWorkflowState } from "@/lib/business-task-presentation";
import { BridgeSourceGap, type SourceSyncGap } from "@/components/bridge-source-gap";
import { OnboardingBanner } from "@/components/onboarding-banner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RefreshCw, Search, Plus, ChevronDown, ChevronUp, ClipboardList, Network, Info } from "lucide-react";

type AiTask = {
  id: number; taskNumber: string | null; title: string; status: string;
  source?: string; assignedTo: string | null; assignedToId?: number | null; customerName: string | null;
  companyId: string | null; priority: string; description: string | null;
  createdAt: string; updatedAt: string;
};
type BridgeJob = {
  id: string; source: string; external_id: string; title: string; status: string;
  owner: string | null; created_at: string; updated_at: string;
  callback_received_at: string | null; result_verified_at: string | null;
  queue_classification?: string | null;
};
type Session = {
  source: string; session_id: string; state: string; owner: string | null;
  job_id: string | null; last_seen_at: string; heartbeat_recent: boolean;
};
type JobEvent = { event_id: string; kind: string; sender: string; received_at: string };
type SourceFilter = "all" | "task" | "bridge" | "session";
type StatusFilter = "all" | "new" | "running" | "completed" | "attention" | "passive" | "business";

type WorkRow = {
  key: string; kind: "task" | "bridge"; rawId: string;
  title: string; sourceLabel: string; sourceType: string;
  owner: string; status: string; bucket: Exclude<StatusFilter, "all">;
  date: string; ack: boolean; task?: AiTask; job?: BridgeJob;
};
const stamp = (utc: string | null) => {
  if (!utc) return "—";
  const parsed = new Date(utc);
  return Number.isFinite(parsed.getTime()) ? new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(parsed) + " WIB" : "—";
};

function bucket(status: string): Exclude<StatusFilter, "all"> {
  const normalized = status.toLowerCase().trim().replace(/[\s-]+/g, "_");
  if (["completed", "done", "paid"].includes(normalized)) return "completed";
  if (["failed", "blocked", "suspected_stall", "error"].includes(normalized)) return "attention";
  if (["running", "in_progress", "processing", "assigned", "waiting_for_ack", "claimed"].includes(normalized)) return "running";
  return "new";
}
const badgeVariant = (status: string): "default" | "secondary" | "destructive" | "outline" => {
  const type = bucket(status);
  return type === "attention" ? "destructive" :
    type === "completed" ? "default" : type === "running" ? "outline" : "secondary";
};
async function getJson<T>(endpoint: string): Promise<T> {
  const token = getStoredToken();
  const result = await fetch(endpoint, { headers: token ? { Authorization: "Bearer " + token } : {} });
  if (!result.ok) throw new Error("HTTP " + result.status);
  return result.json() as Promise<T>;
}

async function postAdminCleanup<T>(endpoint: string, body: unknown): Promise<T> {
  const token = getStoredToken();
  const result = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: JSON.stringify(body),
  });
  if (!result.ok) {
    const details = await result.json().catch(() => ({})) as { error?: string };
    throw new Error(details.error || "HTTP " + result.status);
  }
  return result.json() as Promise<T>;
}
const deletableSession = (s: Session) =>
  !s.heartbeat_recent && ["IDLE", "DISCONNECTED", "AUTH_REQUIRED"].includes(s.state) &&
  Date.now() - Date.parse(s.last_seen_at) >= 5 * 60 * 1000;

export default function UnifiedDashboard() {
  const { user } = useAuth();
  const canSeeBridge = user?.role === "super_admin";
  const [source, setSource] = useState<SourceFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [kasbonFilter, setKasbonFilter] = useState<KasbonWorkflowState | "all">("all");
  const [search, setSearch] = useState("");
  const [openedJob, setOpenedJob] = useState<string | null>(null);
  const [openedSession, setOpenedSession] = useState<string | null>(null);
  const [selectedJobs, setSelectedJobs] = useState<string[]>([]);
  const [selectedTasks, setSelectedTasks] = useState<number[]>([]);
  const [selectedSessions, setSelectedSessions] = useState<string[]>([]);
  const [cleanupPending, setCleanupPending] = useState(false);
  const [cleanupMessage, setCleanupMessage] = useState("");
  const activeBridgeId = openedJob?.startsWith("bridge:") ? openedJob.slice("bridge:".length) : null;

  // Read both sources directly. Never create a mirror task or modify original records.
  const tasks = useQuery({
    queryKey: ["unified-dashboard", "ai-tasks"],
    queryFn: () => getJson<AiTask[]>("/api/ai-tasks"),
    retry: false, refetchInterval: false, refetchOnWindowFocus: false,
  });
  const bridge = useQuery({
    queryKey: ["bridge-admin-jobs"],
    queryFn: () => getJson<{ jobs: BridgeJob[]; hiddenTaskIds?: number[]; passiveEventClassification?: PassiveEventClassification; sourceSyncGap?: SourceSyncGap }>("/api/bridge/admin/jobs"),
    queryFn: () => getJson<{ jobs: BridgeJob[]; hiddenTaskIds?: number[] }>("/api/bridge/admin/jobs"),
    enabled: canSeeBridge, retry: false, refetchInterval: false, refetchOnWindowFocus: false,
  });
  const sessions = useQuery({
    queryKey: ["bridge-admin-sessions"],
    queryFn: () => getJson<{ sessions: Session[] }>("/api/bridge/admin/sessions"),
    enabled: canSeeBridge, retry: false, refetchInterval: false, refetchOnWindowFocus: false,
  });
  const events = useQuery({
    queryKey: ["bridge-admin-job-events", activeBridgeId],
    queryFn: () => getJson<{ events: JobEvent[] }>(
      "/api/bridge/admin/jobs/" + encodeURIComponent(activeBridgeId ?? "") + "/events"
    ),
    enabled: canSeeBridge && activeBridgeId !== null,
    retry: false, refetchInterval: false, refetchOnWindowFocus: false,
  });

  const rows = useMemo<WorkRow[]>(() => {
    const hiddenTaskIds = new Set(bridge.data?.hiddenTaskIds ?? []);
    const native = (tasks.data ?? []).filter(t => !canSeeBridge || !hiddenTaskIds.has(t.id));
    const nativeIds = new Set(native.map(t => String(t.id)));
    const nativeRows: WorkRow[] = native.map(t => ({
      key: "task:" + t.id, kind: "task", rawId: String(t.id),
      title: t.title, sourceLabel: "AI Tasks", sourceType: "AI Tasks",
      owner: t.assignedTo || "Belum ditugaskan", status: t.status,
      bucket: isPendingBusinessTask(t) ? "business" : bucket(t.status), date: t.createdAt, ack: false, task: t,
    }));
    const bridgeRows: WorkRow[] = (canSeeBridge ? bridge.data?.jobs ?? [] : [])
      // Suppress only verifiable 1:1 references; do not guess cross-system identity.
      .filter(j => {
        const match = j.source === "AI_TASK" ? /^ai-task:(\d+)$/.exec(j.external_id) : null;
        return !match || !nativeIds.has(match[1]);
      })
      .map(j => ({
        key: "bridge:" + j.id, kind: "bridge", rawId: j.id,
        title: j.title, sourceLabel: j.source === "AI_CORE" ? "AI Core" : j.source,
        sourceType: j.source, owner: j.owner || "—", status: j.status,
        bucket: isPassiveBridgeEvent(j) ? "passive" : bucket(j.status), date: j.created_at,
        ack: Boolean(j.callback_received_at && j.result_verified_at), job: j,
      }));
    return [...nativeRows, ...bridgeRows].sort((a, b) =>
      (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)
    );
  }, [tasks.data, bridge.data, canSeeBridge]);

  const filtered = useMemo(() => rows.filter(row => {
    if (source === "session") return false;
    if (source !== "all" && source !== row.kind) return false;
    if (status !== "all" && row.bucket !== status) return false;
    if (status === "business" && kasbonFilter !== "all" &&
        (!tasks.isSuccess || tasks.isFetching || row.kind !== "task" || kasbonWorkflowState(row.task) !== kasbonFilter)) return false;
    const q = search.trim().toLowerCase();
    return !q || [row.title, row.sourceLabel, row.rawId, row.job?.external_id ?? "",
      row.task?.taskNumber ?? "", row.task?.customerName ?? ""].some(v => v.toLowerCase().includes(q));
  }), [rows, source, status, search, kasbonFilter, tasks.isSuccess, tasks.isFetching]);

  const loading = tasks.isLoading || (canSeeBridge && bridge.isLoading);
  const errors = [
    tasks.isError ? "AI Tasks: " + (tasks.error instanceof Error ? tasks.error.message : "gagal dibaca") : null,
    canSeeBridge && bridge.isError ? "AI Core: " + (bridge.error instanceof Error ? bridge.error.message : "gagal dibaca") : null,
  ].filter(Boolean);
  const activeSessions = sessions.data?.sessions ?? [];
  // Keep clickable status counts consistent with the selected data source.
  const sourceRows = source === "task" || source === "bridge"
    ? rows.filter(r => r.kind === source) : rows;
  const kasbonCounts = tasks.isSuccess && !tasks.isFetching
    ? kasbonWorkflowCounts(sourceRows.filter(r => r.kind === "task").map(r => r.task)) : null;
  const stats: Array<{ key: StatusFilter; name: string; count: number }> = [
    { key: "all", name: "Semua pekerjaan", count: sourceRows.length },
    { key: "new", name: "Baru / Antrean", count: sourceRows.filter(r => r.bucket === "new").length },
    { key: "running", name: "Dalam proses", count: sourceRows.filter(r => r.bucket === "running").length },
    ...(source !== "bridge" ? [{ key: "business" as const, name: "Alur kasbon belum selesai", count: sourceRows.filter(r => r.bucket === "business").length }] : []),
    { key: "completed", name: "Selesai", count: sourceRows.filter(r => r.bucket === "completed").length },
    { key: "attention", name: "Perlu perhatian", count: sourceRows.filter(r => r.bucket === "attention").length },
    ...(canSeeBridge && source !== "task" && (bridge.data?.passiveEventClassification === "AVAILABLE" || sourceRows.some(r => r.bucket === "passive")) ?
      [{ key: "passive" as const, name: "Event pasif", count: sourceRows.filter(r => r.bucket === "passive").length }] : []),
  ];
  const sourceTabs: Array<{ key: SourceFilter; name: string }> = [
    { key: "all", name: "Semua sumber" },
    { key: "task", name: "AI Tasks" },
    ...(canSeeBridge ? [
      { key: "bridge" as const, name: "ChatGPT / AI Core" },
      { key: "session" as const, name: "Sesi" },
    ] : []),
  ];
  const eligibleJobIds = filtered.filter(r => r.kind === "bridge" &&
    ["COMPLETED", "FAILED"].includes(r.status)).map(r => r.rawId);
  const eligibleTaskIds = filtered.filter(r => r.kind === "task" && r.status === "new_inquiry" &&
    !r.task?.assignedTo && !r.task?.assignedToId).map(r => Number(r.rawId));
  const selectedCount = selectedJobs.length + selectedTasks.length;
  const eligibleSessionKeys = activeSessions.filter(deletableSession)
    .map(s => s.source + ":" + s.session_id);
  const toggleAllJobs = (checked: boolean) => {
    setSelectedJobs(checked ? eligibleJobIds : []);
    setSelectedTasks(checked ? eligibleTaskIds : []);
  };
  const toggleAllSessions = (checked: boolean) => setSelectedSessions(checked ? eligibleSessionKeys : []);
  const archiveSelected = async () => {
    if (!selectedCount || cleanupPending ||
        !window.confirm("Sembunyikan " + selectedCount +
          " pekerjaan dari Dashboard? Ini tidak membatalkan task/command atau menghapus hasil/ACK.")) return;
    setCleanupPending(true);
    setCleanupMessage("");
    try {
      const result = await postAdminCleanup<{ archivedJobs: number; hiddenTasks: number; message: string }>(
        "/api/bridge/admin/hide-dashboard-items", { jobIds: selectedJobs, taskIds: selectedTasks });
      setCleanupMessage(result.message);
      setSelectedJobs([]);
      setSelectedTasks([]);
      setOpenedJob(null);
      await bridge.refetch();
    } catch (e) {
      setCleanupMessage("Gagal mengarsipkan: " + (e instanceof Error ? e.message : "kesalahan API"));
    } finally { setCleanupPending(false); }
  };
  const deleteSelectedSessions = async () => {
    const keys = activeSessions.filter(s => selectedSessions.includes(s.source + ":" + s.session_id));
    if (!keys.length || cleanupPending ||
        !window.confirm("Hapus permanen " + keys.length +
          " sesi tidak aktif terpilih? Job dan riwayat ACK tidak dihapus.")) return;
    setCleanupPending(true);
    setCleanupMessage("");
    try {
      const result = await postAdminCleanup<{ deleted: number }>(
        "/api/bridge/admin/delete-sessions",
        { sessions: keys.map(s => ({ source: s.source, sessionId: s.session_id })) });
      setCleanupMessage(result.deleted + " sesi tidak aktif telah dihapus.");
      setSelectedSessions([]);
      setOpenedSession(null);
      await sessions.refetch();
    } catch (e) {
      setCleanupMessage("Gagal menghapus sesi: " + (e instanceof Error ? e.message : "kesalahan API"));
    } finally { setCleanupPending(false); }
  };
  const chooseSource = (next: SourceFilter) => {
    setSource(next);
    setStatus("all");
    setKasbonFilter("all");
    setOpenedJob(null);
    setSelectedJobs([]);
    setSelectedTasks([]);
    setSelectedSessions([]);
    setCleanupMessage("");
  };
  const chooseKasbonWorkflow = (next: KasbonWorkflowState) => {
    chooseSource("task");
    setStatus("business");
    setKasbonFilter(next);
    setSearch("");
  };
  const refreshAll = () => {
    void tasks.refetch();
    if (canSeeBridge) {
      void bridge.refetch();
      void sessions.refetch();
      if (openedJob) void events.refetch();
    }
  };

  return (
    <div className="flex flex-col min-h-0 h-full" data-testid="unified-dashboard">
      <div className="px-4 sm:px-6 pt-4"><OnboardingBanner /></div>
      <main className="px-4 sm:px-6 py-5 space-y-5">
        <div className="flex flex-wrap justify-between gap-3 items-center">
          <div>
            <h1 className="text-2xl font-bold">Dashboard Pekerjaan</h1>
            <p className="text-sm text-muted-foreground">
              Satu tempat untuk memantau AI Tasks dan pekerjaan yang dikirim melalui AI Core / ChatGPT.
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {tasks.data?.length ?? "—"} AI Tasks tercatat ({rows.filter(r => r.kind === "task").length} tampil di Dashboard)
              {canSeeBridge ? " · " + (bridge.data?.jobs.length ?? "—") + " job integrasi terbaru (maks. 100)" : ""}
              {" · Dibaca langsung, tanpa membuat tugas duplikat"}
            </p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={refreshAll} disabled={tasks.isFetching || bridge.isFetching}>
              <RefreshCw className="w-4 h-4 mr-2" /> Refresh
            </Button>
            <Link href="/ai-tasks">
              <Button type="button"><Plus className="w-4 h-4 mr-2" /> Buat / Kelola Task</Button>
            </Link>
          </div>
        </div>

        {errors.length > 0 && <div role="alert" className="rounded-lg border border-red-300 p-3 text-sm text-red-700">
          {errors.join("; ")}. Data dari sumber tersebut belum tersedia; angka yang tampil hanya data yang berhasil dibaca.
        </div>}
        {source !== "bridge" && source !== "session" && sourceRows.some(r => r.bucket === "business") &&
          <div className="space-y-2 text-sm text-muted-foreground" data-testid="business-workflow-note">
            <p>Alur kasbon belum selesai dipisahkan dari antrean dan pekerjaan dalam proses. Status berasal dari AI Tasks, bukan bukti worker aktif, persetujuan Owner, pencairan dana, atau posting jurnal.</p>
            {kasbonCounts !== null && <div className="flex flex-wrap gap-2 items-center" role="group" aria-label="Filter status alur kasbon">
              <Button type="button" size="sm" variant={status === "business" && kasbonFilter === "ready_for_review" ? "default" : "outline"}
                aria-pressed={status === "business" && kasbonFilter === "ready_for_review"}
                onClick={() => chooseKasbonWorkflow("ready_for_review")} data-testid="kasbon-review-filter">
                Menunggu review ({kasbonCounts.ready_for_review})
              </Button>
              <Button type="button" size="sm" variant={status === "business" && kasbonFilter === "in_progress" ? "default" : "outline"}
                aria-pressed={status === "business" && kasbonFilter === "in_progress"}
                onClick={() => chooseKasbonWorkflow("in_progress")} data-testid="kasbon-in-progress-filter">
                Alur dalam proses ({kasbonCounts.in_progress})
              </Button>
              <span className="text-xs">Status tugas tercatat saja; periksa bukti Finance terpisah.</span>
            </div>}
            {typeof window !== "undefined" && canNavigateToDevKasbonFinance(window.location.hostname, user?.role) &&
              <div className="flex flex-wrap items-center gap-2">
                <a href={DEV_KASBON_FINANCE_URL} target="_blank" rel="noopener noreferrer"
                  referrerPolicy="no-referrer" data-testid="dev-kasbon-finance-link"
                  className="font-medium text-blue-700 underline">Lihat status Finance di BizPortal DEV</a>
                <span>Gunakan sesi OTP BizPortal sendiri dan pilih perusahaan CST. Tautan ini tidak memberikan hak akses Finance.</span>
              </div>}
          </div>}
        {bridge.data?.passiveEventClassification === "UNAVAILABLE" && <p role="alert" className="text-sm text-amber-700">Klasifikasi event pasif belum dapat diverifikasi; antrean belum dipisahkan.</p>}
        {canSeeBridge && <BridgeSourceGap gap={bridge.data?.sourceSyncGap} />}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-7 gap-3">
          {stats.map(s => <button type="button" key={s.key} onClick={() => {setSource(source === "session" ? "all" : source); setSelectedJobs([]); setSelectedTasks([]); setKasbonFilter("all"); setStatus(current => current === s.key && s.key !== "all" && kasbonFilter === "all" ? "all" : s.key);}}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {stats.map(s => <button type="button" key={s.key} onClick={() => {setSource(source === "session" ? "all" : source); setSelectedJobs([]); setSelectedTasks([]); setStatus(current => current === s.key && s.key !== "all" ? "all" : s.key);}}
            aria-pressed={status === s.key && source !== "session"}
            className={"text-left rounded-xl border-2 bg-white p-4 transition-colors hover:border-blue-400 focus-visible:outline-2 focus-visible:outline-blue-600 " +
              (status === s.key && source !== "session" ? "border-blue-500" : "border-slate-200")}>
            <span className="text-xs text-slate-600">{s.name}</span>
            <p className="text-2xl font-bold mt-1">{loading && !rows.length ? "…" : s.count}</p>
          </button>)}
        </div>

        <div className="flex flex-wrap gap-2 border-b pb-3" role="group" aria-label="Sumber pekerjaan">
          {sourceTabs.map(item =>
            <button type="button" key={item.key} onClick={() => chooseSource(item.key)}
              aria-pressed={source === item.key} className={"rounded-full px-4 py-2 text-sm border " +
                (source === item.key ? "bg-blue-600 border-blue-600 text-white" : "bg-white hover:bg-slate-100")}>
              {item.name}{item.key === "session" ? " (" + (sessions.data?.sessions.length ?? "—") + ")" : ""}
            </button>
          )}
        </div>

        {cleanupMessage && <p role="status" className="rounded-md border px-3 py-2 text-sm">{cleanupMessage}</p>}

        {source === "session" ? (
          <section className="rounded-xl border bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">Sesi yang terdaftar</h2>
              <Button type="button" size="sm" variant="destructive" onClick={() => void deleteSelectedSessions()}
                disabled={!selectedSessions.length || cleanupPending}>Hapus Sesi ({selectedSessions.length})</Button>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" aria-label="Check All sesi tidak aktif" disabled={!eligibleSessionKeys.length || cleanupPending}
                checked={eligibleSessionKeys.length > 0 && eligibleSessionKeys.every(k => selectedSessions.includes(k))}
                onChange={e => toggleAllSessions(e.target.checked)} />
              Check All (sesi tidak aktif saja)
            </label>
            <p className="text-xs text-muted-foreground">Sesi di Job Registry berbeda dari heartbeat worker AI Core.</p>
            {sessions.isError && <p role="alert" className="text-red-700 text-sm">Sesi tidak dapat dibaca.</p>}
            {sessions.isLoading && <p>Memuat sesi…</p>}
            {!sessions.isLoading && !sessions.isError && activeSessions.length === 0 &&
              <p className="text-sm text-muted-foreground py-6">Belum ada sesi yang tercatat. Tidak ada sesi yang bisa dibuka saat ini.</p>}
            {activeSessions.map(session => {
              const key = session.source + ":" + session.session_id;
              return <div key={key} className="border-b py-2">
                <label className="inline-flex items-center gap-2 text-xs mb-2">
                  <input type="checkbox" aria-label={"Pilih sesi " + key}
                    disabled={!deletableSession(session) || cleanupPending}
                    checked={selectedSessions.includes(key)}
                    onChange={e => setSelectedSessions(prev => e.target.checked ? [...prev,key] : prev.filter(k => k !== key))} />
                  {deletableSession(session) ? "Pilih sesi" : "Sesi aktif atau belum aman dihapus"}
                </label>
                <button type="button" className="flex w-full flex-wrap items-center justify-between text-left gap-3 hover:text-blue-700"
                  onClick={() => setOpenedSession(old => old === key ? null : key)} aria-expanded={openedSession === key}>
                  <span className="text-sm font-medium">{session.source} · {session.session_id}</span>
                  <Badge variant={session.heartbeat_recent ? "secondary" : "destructive"}>{session.heartbeat_recent ? session.state : "HEARTBEAT_STALE"}</Badge>
                </button>
                {openedSession === key && <div className="text-sm bg-slate-50 rounded p-3 mt-2">
                  <p>Pemilik: {session.owner ?? "—"}</p>
                  <p>Heartbeat: {stamp(session.last_seen_at)}</p>
                  <p>Job: {session.job_id ?? "—"}</p>
                </div>}
              </div>;
            })}
          </section>
        ) : (
          <section className="rounded-xl border bg-white overflow-hidden">
            <div className="p-4 flex flex-wrap justify-between gap-3 items-center">
              <div><h2 className="font-semibold">Daftar pekerjaan terpadu</h2>
                <p className="text-xs text-muted-foreground mt-1">{filtered.length} pekerjaan ditampilkan · klik baris untuk detail dan bukti</p>                <p className="text-xs text-muted-foreground">Bisa disembunyikan: job AI Core COMPLETED/FAILED dan AI Tasks new_inquiry yang belum ditugaskan. QUEUED/RUNNING tetap terkunci; event pasif juga tidak dapat diarsipkan melalui kontrol ini. Riwayat dan ACK tidak dihapus.</p>
                <p className="text-xs text-muted-foreground">Bisa disembunyikan: job AI Core COMPLETED/FAILED dan AI Tasks new_inquiry yang belum ditugaskan. QUEUED/RUNNING tetap terkunci karena terkait eksekusi. Riwayat dan ACK tidak dihapus.</p>
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="destructive"
                  disabled={!selectedCount || cleanupPending} onClick={() => void archiveSelected()}>
                  Hapus dari Dashboard ({selectedCount})
                </Button>
                <Search className="w-4 h-4 text-slate-500" />
                <input type="search" value={search} onChange={e => {setSearch(e.target.value);setSelectedJobs([]);setSelectedTasks([]);}}
                  aria-label="Cari seluruh pekerjaan" placeholder="Cari judul, ID, sumber…"
                  className="border rounded-md px-3 py-2 text-sm w-52 max-w-full" />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-y bg-slate-50 text-slate-600"><tr>
                  <th className="p-3 font-medium w-20">
                    <label className="flex flex-col gap-1 text-xs">
                      <input type="checkbox" aria-label="Check All job yang aman diarsipkan"
                        disabled={eligibleJobIds.length + eligibleTaskIds.length === 0 || cleanupPending}
                        checked={eligibleJobIds.length + eligibleTaskIds.length > 0 &&
                          eligibleJobIds.every(id => selectedJobs.includes(id)) &&
                          eligibleTaskIds.every(id => selectedTasks.includes(id))}
                        onChange={e => toggleAllJobs(e.target.checked)} />
                      Check All
                    </label>
                  </th>
                  <th className="p-3 font-medium">Pekerjaan</th>
                  <th className="p-3 font-medium">Sumber</th>
                  <th className="p-3 font-medium">Pelaksana</th>
                  <th className="p-3 font-medium">Status</th>
                  <th className="p-3 font-medium">Dibuat (WIB)</th>
                  <th className="p-3 font-medium">Hasil / ACK</th>
                </tr></thead>
                <tbody>
                  {filtered.map(row => (
                    <RowWithEvents key={row.key} row={row}
                      selectable={canSeeBridge && (row.kind === "bridge" && ["COMPLETED","FAILED"].includes(row.status) ||
                        row.kind === "task" && row.status === "new_inquiry" &&
                        !row.task?.assignedTo && !row.task?.assignedToId)}
                      selected={row.kind === "bridge" ? selectedJobs.includes(row.rawId) : selectedTasks.includes(Number(row.rawId))}
                      selecting={cleanupPending}
                      onSelect={checked => {
                        if (row.kind === "bridge") setSelectedJobs(prev => checked ? [...prev,row.rawId] : prev.filter(id => id !== row.rawId));
                        else setSelectedTasks(prev => checked ? [...prev,Number(row.rawId)] : prev.filter(id => id !== Number(row.rawId)));
                      }}
                      expanded={openedJob === row.key}
                      onExpand={() => setOpenedJob(current => current === row.key ? null : row.key)}
                      events={row.kind === "bridge" && openedJob === row.key ? events : undefined} />
                  ))}
                  {filtered.length === 0 && <tr><td colSpan={7} className="py-12 text-center text-muted-foreground">
                    {loading || (status === "business" && kasbonFilter !== "all" && tasks.isFetching) ? "Memuat pekerjaan…" : errors.length ? "Sebagian sumber tidak tersedia, atau tidak ada hasil untuk filter ini." : "Tidak ada pekerjaan untuk filter ini."}
                  </td></tr>}
                </tbody>
              </table>
            </div>
            <div className="flex items-center gap-2 p-3 border-t text-xs text-muted-foreground">
              <Info className="h-4 w-4" />
              <span>AI Core menampilkan 100 job terbaru dari Job Registry. Ini bukan total seluruh riwayat; hasil dan ACK berasal dari event resmi.</span>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function RowWithEvents({ row, expanded, onExpand, events, selectable, selected, onSelect, selecting }: {
  row: WorkRow; expanded: boolean; onExpand: () => void;
  selectable: boolean; selected: boolean; onSelect: (checked: boolean) => void; selecting: boolean;
  events?: { data?: { events: JobEvent[] }; isLoading: boolean; isError: boolean };
}) {
  return <>
    <tr className={"border-b " + (expanded ? "bg-blue-50/50" : "")}>
      <td className="p-3">
        <input type="checkbox" aria-label={"Pilih job " + row.title}
          title={selectable ? "Sembunyikan hanya dari Dashboard" : "Pekerjaan aktif/ditugaskan memerlukan prosedur pembatalan terpisah"}
          disabled={!selectable || selecting}
          checked={selectable && selected} onChange={e => onSelect(e.target.checked)} />
      </td>
      <td className="p-3 max-w-[360px]">
        <button type="button" onClick={onExpand} aria-expanded={expanded}
          className="flex items-start gap-2 text-left w-full hover:text-blue-700 focus-visible:underline">
          {expanded ? <ChevronUp className="shrink-0 w-4 h-4 mt-1" /> : <ChevronDown className="shrink-0 w-4 h-4 mt-1" />}
          <span><span className="font-medium block">{row.title}</span>
            <span className="text-xs text-muted-foreground break-all">{row.kind === "task" ?
              row.task?.taskNumber ?? "Task " + row.rawId : row.job?.external_id ?? row.rawId}</span></span>
        </button>
      </td>
      <td className="p-3"><Badge variant="outline">{row.sourceLabel}</Badge></td>
      <td className="p-3">{row.owner}</td>
      <td className="p-3">
        <Badge variant={row.bucket === "business" ? "secondary" : badgeVariant(row.status)}>{row.status}</Badge>
        {row.bucket === "passive" && <span className="block text-xs text-muted-foreground mt-1">Event pasif · bukan antrean worker</span>}
        {row.kind === "task" && row.task && isEmployeeKasbonTask(row.task) &&
          <span className="block text-xs text-muted-foreground mt-1">Alur kasbon · status bisnis</span>}
      </td>
      <td className="p-3 whitespace-nowrap">{stamp(row.date)}</td>
      <td className="p-3">{row.kind === "bridge" ?
        row.ack ? <span className="text-green-700 font-semibold">ACK Terverifikasi</span> : "Belum terverifikasi" :
        <span className="text-muted-foreground">{row.task && isEmployeeKasbonTask(row.task) ? "Status alur · bukan bukti pencairan" : "Status tugas"}</span>}</td>
    </tr>
    {expanded && <tr className="bg-slate-50 border-b"><td colSpan={7} className="p-4">
      <div className="space-y-2 text-sm">
        <p className="font-semibold">Detail pekerjaan</p>
        <p className="text-xs text-muted-foreground break-all">ID {row.rawId} · {row.sourceType}</p>
        {row.kind === "task" ? <>
          <p>Pelanggan: {row.task?.customerName ?? "—"} · Prioritas: {row.task?.priority ?? "—"}</p>
          <p>{row.task?.description ?? "Tidak ada keterangan tambahan."}</p>
          {row.task && isEmployeeKasbonTask(row.task) && <p className="text-xs text-muted-foreground">
            Terakhir diperbarui: {stamp(row.task.updatedAt)}. Konfirmasi persetujuan dan pencairan pada sumber bisnis yang berwenang; tidak disimpulkan dari status task.
          </p>}
          <Link href={"/ai-tasks/" + row.rawId} className="text-blue-700 underline">Buka pengelolaan task</Link>
        </> : <>
          {row.bucket === "passive" && <p className="text-muted-foreground">Catatan EVENT_BINDING dari sumber. Status registry tetap QUEUED; bukan pekerjaan baru untuk worker. Riwayat notifikasi/ACK tetap perlu diperiksa.</p>}
          <p>Hasil terverifikasi: {row.ack ? "Ya" : "Belum"} · Callback: {stamp(row.job?.callback_received_at ?? null)}</p>
          <p className="font-medium">Riwayat event dan ACK</p>
          {events?.isLoading && <p>Memuat event…</p>}
          {events?.isError && <p role="alert" className="text-red-700">Riwayat event tidak dapat dibaca.</p>}
          {!events?.isLoading && !events?.isError && events?.data?.events.length === 0 && <p>Belum ada event.</p>}
          <ol className="space-y-1">
            {(events?.data?.events ?? []).map(ev => <li className="flex flex-wrap gap-3 text-xs border-b py-1" key={ev.event_id}>
              <strong>{ev.kind}</strong><span>{stamp(ev.received_at)}</span><span>{ev.sender}</span>
            </li>)}
          </ol>
          <Link href={"/bridge-jobs?job=" + encodeURIComponent(row.rawId)}
            className="text-blue-700 underline">Buka audit lengkap</Link>
        </>}
      </div>
    </td></tr>}
  </>;
}
