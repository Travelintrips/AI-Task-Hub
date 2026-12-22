import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  AlertCircle,
  ArrowRight,
  BriefcaseBusiness,
  CheckCircle2,
  Clock3,
  FileText,
  MessageSquare,
  RefreshCw,
  Users,
} from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { getStoredToken } from "@/lib/auth-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type OwnerTask = {
  id: number;
  taskNumber: string | null;
  title: string;
  status: string;
  priority: string;
  assignedTo: string | null;
  customerName: string | null;
  createdAt: string;
  updatedAt: string;
};

type OwnerTaskStorage = {
  task_id: number;
  location: "active" | "archive" | "trash";
};

const STATUS_LABELS: Record<string, string> = {
  new_inquiry: "Baru masuk",
  new: "Baru masuk",
  pending: "Menunggu",
  waiting_documents: "Menunggu dokumen",
  waiting_doc: "Menunggu dokumen",
  ready_for_review: "Siap diperiksa",
  review: "Siap diperiksa",
  assigned: "Sudah ditugaskan",
  in_progress: "Sedang dikerjakan",
  processing: "Sedang dikerjakan",
  waiting_customer: "Menunggu pelanggan",
  waiting_vendor: "Menunggu pemasok",
  completed: "Selesai",
  done: "Selesai",
  paid: "Selesai",
  failed: "Gagal",
  error: "Gagal",
  needs_attention: "Perlu perhatian",
  blocked: "Terhambat",
  cancelled: "Dibatalkan",
  canceled: "Dibatalkan",
};

function statusKey(status: string): string {
  return status.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function statusLabel(status: string): string {
  const key = statusKey(status);
  return STATUS_LABELS[key] ?? "Dalam proses";
}

function statusTone(status: string): "default" | "secondary" | "destructive" | "outline" {
  const key = statusKey(status);
  if (["completed", "done", "paid"].includes(key)) return "default";
  if (["failed", "blocked"].includes(key)) return "destructive";
  if (["in_progress", "processing", "assigned"].includes(key)) return "outline";
  return "secondary";
}

function priorityLabel(priority: string): string {
  const key = priority.trim().toLowerCase();
  if (key === "urgent") return "Mendesak";
  if (key === "high") return "Tinggi";
  if (key === "medium") return "Sedang";
  if (key === "low") return "Rendah";
  return "Biasa";
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Tanggal belum tersedia";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date) + " WIB";
}

async function fetchOwnerTasks(): Promise<OwnerTask[]> {
  const token = getStoredToken();
  const response = await fetch("/api/ai-tasks", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) throw new Error("Daftar pekerjaan belum dapat dimuat.");
  return response.json() as Promise<OwnerTask[]>;
}

async function fetchOwnerTaskStorage(): Promise<OwnerTaskStorage[]> {
  const token = getStoredToken();
  const response = await fetch("/api/ai-tasks/storage", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) throw new Error("Status penyimpanan pekerjaan belum dapat dimuat.");
  return response.json() as Promise<OwnerTaskStorage[]>;
}

function SummaryCard({
  title,
  count,
  description,
  icon: Icon,
  href,
  tone = "blue",
}: {
  title: string;
  count: number;
  description: string;
  icon: typeof BriefcaseBusiness;
  href: string;
  tone?: "blue" | "green" | "amber" | "red" | "slate";
}) {
  const tones = {
    blue: "bg-blue-50 text-blue-700",
    green: "bg-green-50 text-green-700",
    amber: "bg-amber-50 text-amber-700",
    red: "bg-red-50 text-red-700",
    slate: "bg-slate-100 text-slate-700",
  };
  return (
    <Link
      href={href}
      aria-label={title + ": " + count + " pekerjaan. Buka daftar pekerjaan."}
      className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
    >
      <Card className="h-full border-slate-200 shadow-sm transition-all group-hover:-translate-y-0.5 group-hover:border-blue-300 group-hover:shadow-md group-focus-visible:border-blue-500">
        <CardContent className="relative flex h-full items-center gap-3 p-4 sm:p-5">
          <div className={"flex h-11 w-11 shrink-0 items-center justify-center rounded-xl " + tones[tone]}>
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted-foreground">{title}</p>
            <p className="text-2xl font-semibold tabular-nums">{count}</p>
            <p className="text-xs text-muted-foreground">{description}</p>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-1 group-hover:text-blue-600" aria-hidden="true" />
        </CardContent>
      </Card>
    </Link>
  );
}

export default function OwnerDashboard() {
  const { user } = useAuth();
  const tasksQuery = useQuery({
    queryKey: ["owner-dashboard", "tasks"],
    queryFn: fetchOwnerTasks,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  const storageQuery = useQuery({
    queryKey: ["owner-dashboard", "storage"],
    queryFn: fetchOwnerTaskStorage,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  const tasks = tasksQuery.data ?? [];
  const storageMap = useMemo(
    () => new Map((storageQuery.data ?? []).map((item) => [item.task_id, item.location])),
    [storageQuery.data],
  );
  const activeTasks = useMemo(() => {
    if (!storageQuery.isSuccess) return [];
    return tasks.filter((task) => (storageMap.get(task.id) ?? "active") === "active");
  }, [tasks, storageMap, storageQuery.isSuccess]);

  const summary = useMemo(() => {
    const keys = activeTasks.map((task) => statusKey(task.status));
    return {
      total: activeTasks.length,
      fresh: keys.filter((key) => ["new", "new_inquiry", "pending"].includes(key)).length,
      working: keys.filter((key) => ["assigned", "in_progress", "processing", "waiting_customer", "waiting_vendor"].includes(key)).length,
      completed: keys.filter((key) => ["completed", "done", "paid"].includes(key)).length,
      attention: keys.filter((key) => ["failed", "blocked", "error", "needs_attention"].includes(key)).length,
    };
  }, [activeTasks]);

  const recentTasks = useMemo(
    () => [...activeTasks].sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt)).slice(0, 6),
    [activeTasks],
  );

  const summaryLoading = tasksQuery.isLoading || storageQuery.isLoading;
  const summaryReady = tasksQuery.isSuccess && storageQuery.isSuccess && !tasksQuery.isError && !storageQuery.isError;
  const firstName = user?.name?.trim().split(/\s+/)[0] || "Pemilik";

  return (
    <div className="min-h-full bg-slate-50/70">
      <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <section className="rounded-2xl bg-gradient-to-r from-slate-900 via-blue-950 to-blue-900 px-5 py-6 text-white shadow-sm sm:px-7">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm text-blue-100">Pusat pekerjaan CST</p>
              <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">Selamat datang, {firstName}</h1>
              <p className="mt-2 max-w-2xl text-sm text-slate-200">
                Pantau pekerjaan, lihat yang perlu diperhatikan, dan lanjutkan dari satu tempat.
              </p>
            </div>
            <Button asChild className="bg-white text-slate-900 hover:bg-blue-50">
              <Link href="/ai-tasks">Lihat semua pekerjaan <ArrowRight className="ml-2 h-4 w-4" /></Link>
            </Button>
          </div>
        </section>

        {summaryReady ? (
        <section aria-label="Ringkasan pekerjaan" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <SummaryCard title="Semua pekerjaan" count={summary.total} description="Dalam daftar aktif" icon={BriefcaseBusiness} href="/ai-tasks?ownerFilter=all" />
          <SummaryCard title="Baru masuk" count={summary.fresh} description="Belum mulai dikerjakan" icon={Clock3} href="/ai-tasks?ownerFilter=fresh" tone="blue" />
          <SummaryCard title="Sedang dikerjakan" count={summary.working} description="Dalam penanganan" icon={RefreshCw} href="/ai-tasks?ownerFilter=working" tone="amber" />
          <SummaryCard title="Sudah selesai" count={summary.completed} description="Pekerjaan dituntaskan" icon={CheckCircle2} href="/ai-tasks?ownerFilter=completed" tone="green" />
          <SummaryCard title="Perlu perhatian" count={summary.attention} description="Ada kendala yang perlu dicek" icon={AlertCircle} href="/ai-tasks?ownerFilter=attention" tone="red" />
        </section>
        ) : (
          <section aria-label="Ringkasan pekerjaan" role={summaryLoading ? "status" : "alert"} className="rounded-xl border bg-white p-4 text-sm text-muted-foreground">
            {summaryLoading ? "Memuat ringkasan pekerjaan…" : "Ringkasan pekerjaan belum tersedia. Coba muat ulang daftar pekerjaan."}
          </section>
        )}

        <section className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)]">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="text-lg">Pekerjaan terbaru</CardTitle>
                <CardDescription>Enam pekerjaan terakhir yang diperbarui.</CardDescription>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/ai-tasks">Lihat semua</Link>
              </Button>
            </CardHeader>
            <CardContent>
              {tasksQuery.isLoading || storageQuery.isLoading ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Memuat daftar pekerjaan…</p>
              ) : tasksQuery.isError || storageQuery.isError ? (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                  {tasksQuery.error instanceof Error
                    ? tasksQuery.error.message
                    : storageQuery.error instanceof Error
                      ? storageQuery.error.message
                      : "Ringkasan pekerjaan belum dapat dimuat."}
                  <div className="mt-3">
                    <Button variant="outline" size="sm" onClick={() => { void tasksQuery.refetch(); void storageQuery.refetch(); }}>Coba lagi</Button>
                  </div>
                </div>
              ) : recentTasks.length === 0 ? (
                <div className="py-10 text-center">
                  <BriefcaseBusiness className="mx-auto h-9 w-9 text-slate-300" />
                  <p className="mt-3 font-medium">Belum ada pekerjaan</p>
                  <p className="mt-1 text-sm text-muted-foreground">Pekerjaan baru akan muncul di sini setelah dicatat.</p>
                  <Button asChild className="mt-4" size="sm"><Link href="/ai-tasks">Buka daftar pekerjaan</Link></Button>
                </div>
              ) : (
                <div className="divide-y">
                  {recentTasks.map((task) => (
                    <Link key={task.id} href={`/ai-tasks/${task.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 hover:bg-slate-50">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">{task.title}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {task.taskNumber || `Pekerjaan #${task.id}`} · {task.customerName || "Pelanggan belum dicantumkan"}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">{formatDate(task.updatedAt || task.createdAt)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={statusTone(task.status)}>{statusLabel(task.status)}</Badge>
                        <span className="hidden text-xs text-muted-foreground sm:inline">{priorityLabel(task.priority)}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="space-y-5">
            <Card className="border-slate-200 shadow-sm">
              <CardHeader>
                <CardTitle className="text-lg">Akses cepat</CardTitle>
                <CardDescription>Menu yang paling sering digunakan.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2">
                <Button asChild variant="outline" className="justify-start">
                  <Link href="/ai-tasks"><BriefcaseBusiness className="mr-2 h-4 w-4" /> Daftar pekerjaan</Link>
                </Button>
                <Button asChild variant="outline" className="justify-start">
                  <Link href="/messages"><MessageSquare className="mr-2 h-4 w-4" /> Pesan masuk</Link>
                </Button>
                <Button asChild variant="outline" className="justify-start">
                  <Link href="/documents"><FileText className="mr-2 h-4 w-4" /> Dokumen</Link>
                </Button>
                <Button asChild variant="outline" className="justify-start">
                  <Link href="/team"><Users className="mr-2 h-4 w-4" /> Tim</Link>
                </Button>
              </CardContent>
            </Card>

            <Card className="border-slate-200 shadow-sm">
              <CardHeader>
                <CardTitle className="text-lg">Yang perlu diperhatikan</CardTitle>
                <CardDescription>Ringkasan pekerjaan yang bermasalah.</CardDescription>
              </CardHeader>
              <CardContent>
                {!summaryReady ? (
                  <p className="text-sm text-muted-foreground">{summaryLoading ? "Memuat status pekerjaan…" : "Status pekerjaan belum dapat dipastikan."}</p>
                ) : summary.attention > 0 ? (
                  <div className="space-y-2">
                    <p className="text-3xl font-semibold text-red-700">{summary.attention}</p>
                    <p className="text-sm text-muted-foreground">Pekerjaan gagal atau terhambat. Periksa penyebabnya sebelum melanjutkan.</p>
                    <Button asChild variant="outline" size="sm"><Link href="/ai-tasks?ownerFilter=attention">Periksa pekerjaan <ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 py-2">
                    <CheckCircle2 className="h-8 w-8 text-green-600" />
                    <p className="text-sm text-muted-foreground">Tidak ada pekerjaan gagal atau terhambat yang tercatat.</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </section>

        <p className="text-xs text-muted-foreground">
          Ringkasan ini hanya menampilkan pekerjaan yang berhasil dibaca dari sistem. Status pekerjaan tidak otomatis berarti pembayaran, persetujuan, atau hasil bisnis telah diterima.
        </p>
      </div>
    </div>
  );
}
