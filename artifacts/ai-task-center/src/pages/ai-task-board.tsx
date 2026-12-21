import { useState, useMemo, useRef, useEffect } from "react";
import { getStoredToken } from "@/lib/auth-api";
import { BridgeJobVisibility } from "@/components/bridge-job-visibility";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerEvents } from "@/hooks/use-server-events";
import { formatDistanceToNow } from "date-fns";
import { id } from "date-fns/locale";
import { Link } from "wouter";
import {
  Search, RefreshCw, Filter, ChevronDown, Plus, X, Calendar, AlertCircle,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

// ─── Types ────────────────────────────────────────────────────────────────────

interface ExecutionJobLite {
  id: string;
  taskId: number | null;
  status: string;
  progress: number;
  workerId: string | null;
  assignedClientId: string | null;
  callbackVerified: boolean;
  attestationVerified: boolean;
  finalAckVerified: boolean;
}

interface ExecutionMapPayload {
  byTask: Record<string, ExecutionJobLite>;
  bridgeConfigured: boolean;
}

interface AiTask {
  id: number;
  taskNumber: string | null;
  companyId: string | null;
  source?: string;
  customerName: string | null;
  customerPhone: string | null;
  title: string;
  description: string | null;
  category: string | null;
  division: string | null;
  priority: string;
  status: string;
  assignedTo: string | null;
  assignedRole: string | null;
  aiSummary: string | null;
  aiIntent: string | null;
  auditStatus: string | null;
  latestMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const STATUSES = [
  "New Inquiry", "Waiting Documents", "Ready for Review",
  "Assigned", "In Progress", "Completed", "Cancelled",
] as const;

type TaskStatus = typeof STATUSES[number];

const STATUS_CONFIG: Record<TaskStatus, { dot: string; badge: string; cardBorder: string; cardText: string }> = {
  "New Inquiry":       { dot: "bg-blue-500",   badge: "bg-blue-100 text-blue-700",    cardBorder: "border-blue-200",   cardText: "text-blue-700"   },
  "Waiting Documents": { dot: "bg-amber-500",  badge: "bg-amber-100 text-amber-700",  cardBorder: "border-amber-200",  cardText: "text-amber-700"  },
  "Ready for Review":  { dot: "bg-violet-500", badge: "bg-violet-100 text-violet-700",cardBorder: "border-violet-200", cardText: "text-violet-700" },
  "Assigned":          { dot: "bg-indigo-500", badge: "bg-indigo-100 text-indigo-700",cardBorder: "border-indigo-200", cardText: "text-indigo-700" },
  "In Progress":       { dot: "bg-orange-500", badge: "bg-orange-100 text-orange-700",cardBorder: "border-orange-200", cardText: "text-orange-700" },
  "Completed":         { dot: "bg-green-500",  badge: "bg-green-100 text-green-700",  cardBorder: "border-green-200",  cardText: "text-green-700"  },
  "Cancelled":         { dot: "bg-gray-500",   badge: "bg-gray-100 text-gray-700",    cardBorder: "border-gray-200",   cardText: "text-gray-700"   },
};

const PRIORITY_BADGE: Record<string, string> = {
  urgent: "bg-red-100 text-red-700 border border-red-200",
  high:   "bg-red-100 text-red-700 border border-red-200",
  medium: "bg-amber-100 text-amber-700 border border-amber-200",
  low:    "bg-green-100 text-green-700 border border-green-200",
};

const CATEGORIES = [
  "Import", "Export", "Trucking", "Customs", "Warehouse",
  "Freight", "Product Sales", "Complaint", "Finance", "General Inquiry",
];

const DIVISIONS = [
  "Import", "Export", "Trucking", "Customs Clearance", "Warehouse",
  "Finance", "CS", "Sales", "Operasional",
];

// ─── Status normalization ─────────────────────────────────────────────────────

function normalizeStatus(status: string): TaskStatus {
  if (STATUS_CONFIG[status as TaskStatus]) return status as TaskStatus;
  if (status === "pending" || status === "draft" || status === "new" || status === "new_inquiry") return "New Inquiry";
  if (status === "waiting_documents" || status === "waiting_doc") return "Waiting Documents";
  if (status === "documents_received" || status === "audit_in_progress" || status === "missing_data" || status === "ready_for_review" || status === "review") return "Ready for Review";
  if (status === "assigned") return "Assigned";
  if (status === "in_progress" || status === "processing" || status === "waiting_customer" || status === "waiting_vendor" || status === "quotation_ready" || status === "approved_by_customer") return "In Progress";
  if (status === "completed" || status === "done" || status === "paid") return "Completed";
  if (status === "cancelled" || status === "canceled") return "Cancelled";
  return "New Inquiry";
}

const STATUS_LABELS: Record<TaskStatus, string> = {
  "New Inquiry": "Baru masuk",
  "Waiting Documents": "Menunggu dokumen",
  "Ready for Review": "Siap diperiksa",
  "Assigned": "Sudah ditugaskan",
  "In Progress": "Sedang dikerjakan",
  "Completed": "Selesai",
  "Cancelled": "Dibatalkan",
};

const CATEGORY_LABELS: Record<string, string> = {
  Import: "Impor",
  Export: "Ekspor",
  Trucking: "Angkutan truk",
  Customs: "Kepabeanan",
  Warehouse: "Gudang",
  Freight: "Pengiriman",
  "Product Sales": "Penjualan produk",
  Complaint: "Keluhan",
  Finance: "Keuangan",
  "General Inquiry": "Pertanyaan umum",
};

const DIVISION_LABELS: Record<string, string> = {
  Import: "Impor",
  Export: "Ekspor",
  Trucking: "Angkutan truk",
  "Customs Clearance": "Bea cukai",
  Warehouse: "Gudang",
  Finance: "Keuangan",
  CS: "Layanan pelanggan",
  "Customer Service": "Layanan pelanggan",
  Sales: "Penjualan",
  Operasional: "Operasional",
  Operations: "Operasional",
};

function displayStatus(status: string): string {
  return STATUS_LABELS[normalizeStatus(status)];
}

function displayPriority(priority: string): string {
  const labels: Record<string, string> = {
    urgent: "Mendesak",
    high: "Tinggi",
    medium: "Sedang",
    low: "Rendah",
  };
  return labels[priority.toLowerCase()] ?? "Biasa";
}

function displayCategory(value: string | null | undefined): string {
  return value ? CATEGORY_LABELS[value] ?? value : "—";
}

function displayDivision(value: string | null | undefined): string {
  return value ? DIVISION_LABELS[value] ?? value : "—";
}

function displayExecutionStatus(value: string | undefined): string {
  const labels: Record<string, string> = {
    "not started": "Belum dimulai",
    pending: "Menunggu",
    queued: "Dalam antrean",
    running: "Sedang dikerjakan",
    in_progress: "Sedang dikerjakan",
    completed: "Selesai",
    failed: "Gagal",
    blocked: "Terhambat",
    waiting_for_ack: "Menunggu hasil",
  };
  return value ? labels[value.toLowerCase()] ?? "Sedang diproses" : "Belum dimulai";
}

function displayAuditStatus(value: string): string {
  const labels: Record<string, string> = {
    passed: "Lulus",
    incomplete: "Belum lengkap",
    failed: "Tidak lulus",
    pending: "Menunggu pemeriksaan",
  };
  return labels[value.toLowerCase()] ?? "Perlu diperiksa";
}

// ─── API helpers ──────────────────────────────────────────────────────────────

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers as Record<string, string> | undefined ?? {}),
    },
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => res.statusText);
    throw new Error(`${res.status}: ${msg}`);
  }
  return res.json() as Promise<T>;
}

interface TaskFilters {
  category?: string;
  division?: string;
  priority?: string;
  status?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
}

async function fetchAiTasks(filters: TaskFilters = {}): Promise<AiTask[]> {
  const qs = new URLSearchParams();
  if (filters.category && filters.category !== "all") qs.set("category", filters.category);
  if (filters.division && filters.division !== "all") qs.set("division", filters.division);
  if (filters.priority && filters.priority !== "all") qs.set("priority", filters.priority);
  if (filters.status   && filters.status   !== "all") qs.set("status",   filters.status);
  if (filters.search)   qs.set("search",   filters.search);
  if (filters.dateFrom) qs.set("dateFrom", filters.dateFrom);
  if (filters.dateTo)   qs.set("dateTo",   filters.dateTo);
  return apiFetch<AiTask[]>(`${BASE}/api/ai-tasks${qs.toString() ? `?${qs}` : ""}`);
}

// ─── Status summary cards ─────────────────────────────────────────────────────

function StatusCards({
  tasks, activeFilter, onFilter,
}: { tasks: AiTask[]; activeFilter: string; onFilter: (s: string) => void }) {
  const counts = useMemo(() => {
    const map = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<TaskStatus, number>;
    for (const t of tasks) map[normalizeStatus(t.status)]++;
    return map;
  }, [tasks]);

  return (
    <div className="grid grid-cols-3 sm:grid-cols-7 gap-2">
      {STATUSES.map((s) => {
        const cfg = STATUS_CONFIG[s];
        const active = activeFilter === s;
        return (
          <button
            key={s}
            onClick={() => onFilter(active ? "all" : s)}
            className={`flex flex-col items-start p-3 rounded-lg border text-left transition-all
              ${active
                ? `${cfg.cardBorder} bg-white shadow-sm ring-2 ring-offset-1 ring-current ${cfg.cardText}`
                : "border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm"
              }`}
          >
            <div className="flex items-center gap-1.5 mb-1">
              <span className={`w-2 h-2 rounded-full flex-shrink-0 ${cfg.dot}`} />
              <span className={`text-[11px] font-medium truncate ${active ? cfg.cardText : "text-gray-500"}`}>{displayStatus(s)}</span>
            </div>
            <span className={`text-xl font-bold tabular-nums ${active ? cfg.cardText : "text-gray-800"}`}>
              {counts[s]}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ─── Task Row ─────────────────────────────────────────────────────────────────

function canArchiveTask(task: AiTask, execution?: ExecutionJobLite): boolean {
  if (execution) return execution.status.toLowerCase() === "completed" && execution.callbackVerified && execution.attestationVerified && execution.finalAckVerified;
  return normalizeStatus(task.status) === "Completed";
}
function TaskRow({ task, highlight, execution, selected, onSelect, allowRestore, showTechnicalDetails }: { task: AiTask; highlight?: string; execution?: ExecutionJobLite; selected?: boolean; onSelect?: (checked:boolean)=>void; allowRestore?: boolean; showTechnicalDetails: boolean }) {
  const normalized = normalizeStatus(task.status);
  const cfg = STATUS_CONFIG[normalized];
  const age = formatDistanceToNow(new Date(task.createdAt), { addSuffix: true, locale: id });
  const customerLabel = task.customerName?.trim() || task.customerPhone?.trim() || "Pelanggan";

  function hl(text: string) {
    if (!highlight?.trim()) return <>{text}</>;
    const idx = text.toLowerCase().indexOf(highlight.toLowerCase());
    if (idx === -1) return <>{text}</>;
    return (
      <>
        {text.slice(0, idx)}
        <mark className="bg-yellow-200 rounded px-0.5">{text.slice(idx, idx + highlight.length)}</mark>
        {text.slice(idx + highlight.length)}
      </>
    );
  }

  return (
    <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
      <td className="px-3 py-2.5"><input type="checkbox" aria-label={`Pilih pekerjaan ${task.id}`} checked={Boolean(selected)} disabled={false} onChange={e=>onSelect?.(e.target.checked)} /></td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        <Link href={`/ai-tasks/${task.id}`}>
          <span className="text-sm font-mono text-blue-600 hover:underline cursor-pointer">
            {task.taskNumber ?? `#${task.id}`}
          </span>
        </Link>
        <div className="text-[11px] text-gray-400">{age}</div>
      </td>
      <td className="px-3 py-2.5">
        <div className="text-sm font-medium text-gray-800 truncate max-w-[120px]">
          {hl(customerLabel)}
        </div>
        {task.customerPhone && (
          <div className="text-[11px] text-gray-400">{hl(task.customerPhone)}</div>
        )}
      </td>
      <td className="px-3 py-2.5 max-w-[200px]">
        <Link href={`/ai-tasks/${task.id}`}>
          <span className="text-sm text-blue-700 hover:underline cursor-pointer line-clamp-2 leading-snug">
            {hl(task.title)}
          </span>
        </Link>
        {task.description && (
          <div className="text-[11px] text-gray-400 line-clamp-1 mt-0.5">{task.description}</div>
        )}
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium ${cfg.badge}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
          {displayStatus(normalized)}
        </span>
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        <div className="min-w-[110px]">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium capitalize text-gray-600">{displayExecutionStatus(execution?.status)}</span>
            <span className="text-[11px] tabular-nums text-gray-400">{execution?.progress ?? 0}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-gray-100">
            <div className="h-full rounded-full bg-blue-500" style={{ width: `${execution?.progress ?? 0}%` }} />
          </div>
        </div>
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold capitalize ${PRIORITY_BADGE[task.priority] ?? "bg-gray-100 text-gray-700"}`}>
          {displayPriority(task.priority)}
        </span>
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap">
        <span className="text-xs text-gray-600">{displayCategory(task.category)}</span>
      </td>
      {showTechnicalDetails && <>
        <td className="px-3 py-2.5 whitespace-nowrap">
          <span className="text-xs text-gray-600">{displayDivision(task.division)}</span>
        </td>
        <td className="px-3 py-2.5">
          <span className="text-xs text-gray-500 line-clamp-1">{task.aiIntent ?? "—"}</span>
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          {task.auditStatus
            ? <span className="text-xs text-gray-600">{displayAuditStatus(task.auditStatus)}</span>
            : <span className="text-xs text-gray-300">—</span>}
        </td>
        <td className="px-3 py-2.5 max-w-[140px]">
          <span className="text-xs text-gray-500 line-clamp-1">{task.latestMessage ?? "—"}</span>
        </td>
      </>}
      <td className="px-3 py-2.5 whitespace-nowrap">
        {task.assignedTo
          ? <span className="text-xs font-medium text-gray-700">{task.assignedTo}</span>
          : <span className="text-xs text-gray-300 italic">Belum</span>}
      </td>
    </tr>
  );
}

// ─── Table Skeleton ───────────────────────────────────────────────────────────

function TableSkeleton({ columns = 9 }: { columns?: number }) {
  return (
    <tbody>
      {Array.from({ length: 8 }).map((_, i) => (
        <tr key={i} className="border-b border-gray-100">
          {Array.from({ length: columns }).map((__, j) => (
            <td key={j} className="px-3 py-2.5">
              <Skeleton className="h-4 w-full rounded" />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

// ─── Add Task Dialog ──────────────────────────────────────────────────────────

interface NewTaskForm {
  title: string;
  customerName: string;
  customerPhone: string;
  category: string;
  division: string;
  priority: string;
  description: string;
}

const EMPTY_FORM: NewTaskForm = {
  title: "", customerName: "", customerPhone: "",
  category: "", division: "", priority: "medium", description: "",
};

function AddTaskDialog({
  open, onClose, onSuccess,
}: { open: boolean; onClose: () => void; onSuccess: () => void }) {
  const [form, setForm] = useState<NewTaskForm>(EMPTY_FORM);
  const [error, setError] = useState("");

  const mutation = useMutation({
    mutationFn: (data: NewTaskForm) =>
      apiFetch<AiTask>(`${BASE}/api/ai-tasks`, {
        method: "POST",
        body: JSON.stringify({
          title:         data.title,
          customerName:  data.customerName || undefined,
          customerPhone: data.customerPhone || undefined,
          category:      data.category || undefined,
          division:      data.division || undefined,
          priority:      data.priority,
          description:   data.description || undefined,
          status:        "new_inquiry",
        }),
      }),
    onSuccess: () => {
      setForm(EMPTY_FORM);
      setError("");
      onSuccess();
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });

  function set(field: keyof NewTaskForm) {
    return (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setForm((f) => ({ ...f, [field]: e.target.value }));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) { setError("Judul wajib diisi"); return; }
    setError("");
    mutation.mutate(form);
  }

  function handleClose() {
    if (!mutation.isPending) { setForm(EMPTY_FORM); setError(""); onClose(); }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Buat Pekerjaan Baru</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              {error}
            </div>
          )}

          {/* Judul */}
          <div className="space-y-1.5">
            <Label htmlFor="title">Judul <span className="text-red-500">*</span></Label>
            <Input
              id="title"
              placeholder="Misal: Pengiriman barang ke Jakarta"
              value={form.title}
              onChange={set("title")}
              required
            />
          </div>

          {/* Pelanggan */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="customerName">Nama Pelanggan</Label>
              <Input id="customerName" placeholder="Budi Santoso" value={form.customerName} onChange={set("customerName")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="customerPhone">Nomor HP Pelanggan</Label>
              <Input id="customerPhone" placeholder="628111222333" value={form.customerPhone} onChange={set("customerPhone")} />
            </div>
          </div>

          {/* Kategori & Divisi */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Kategori</Label>
              <select
                value={form.category}
                onChange={set("category")}
                className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
              >
                <option value="">— Pilih Kategori —</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{displayCategory(c)}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Divisi</Label>
              <select
                value={form.division}
                onChange={set("division")}
                className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
              >
                <option value="">— Pilih Divisi —</option>
                {DIVISIONS.map((d) => <option key={d} value={d}>{displayDivision(d)}</option>)}
              </select>
            </div>
          </div>

          {/* Prioritas */}
          <div className="space-y-1.5">
            <Label>Prioritas</Label>
            <Select value={form.priority} onValueChange={(v) => setForm((f) => ({ ...f, priority: v }))}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">🟢 Rendah</SelectItem>
                <SelectItem value="medium">🟡 Sedang</SelectItem>
                <SelectItem value="high">🔴 Tinggi</SelectItem>
                <SelectItem value="urgent">🚨 Mendesak</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Deskripsi */}
          <div className="space-y-1.5">
            <Label htmlFor="description">Deskripsi</Label>
            <Textarea
              id="description"
              placeholder="Keterangan tambahan tentang pekerjaan ini..."
              value={form.description}
              onChange={set("description")}
              rows={3}
              className="resize-none"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose} disabled={mutation.isPending}>
              Batal
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Menyimpan..." : "Buat Pekerjaan"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Active filter badge ──────────────────────────────────────────────────────

function FilterBadge({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-[11px] text-blue-700 font-medium">
      {label}
      <button onClick={onRemove} className="ml-0.5 hover:text-blue-900">
        <X className="w-3 h-3" />
      </button>
    </span>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function AiTaskBoard() {
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialStatus = initialParams.get("status");
  const initialView = initialParams.get("view");
  const requestedOwnerFilter = initialParams.get("ownerFilter");
  const validOwnerFilters = ["all", "fresh", "working", "completed", "attention"] as const;
  type OwnerFilter = typeof validOwnerFilters[number];

  const [search, setSearch]           = useState("");
  const [debouncedSearch, setDebounced] = useState("");
  const [categoryFilter, setCategory] = useState("all");
  const [divisionFilter, setDivision] = useState("all");
  const [priorityFilter, setPriority] = useState("all");
  const [statusFilter,   setStatus]   = useState(
    initialStatus && (STATUSES as readonly string[]).includes(initialStatus) ? initialStatus : "all",
  );
  const [ownerFilter, setOwnerFilter] = useState<OwnerFilter>(
    validOwnerFilters.includes(requestedOwnerFilter as OwnerFilter) ? requestedOwnerFilter as OwnerFilter : "all",
  );
  const [dateFrom,       setDateFrom] = useState("");
  const [dateTo,         setDateTo]   = useState("");
  const [addOpen,        setAddOpen]  = useState(false);
  const [storageView, setStorageView] = useState<"active" | "archive" | "trash">("active");
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [storageError, setStorageError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  // Debounce search 300ms
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(debounceRef.current);
  }, [search]);

  // Derive unique divisions from loaded data untuk filter dinamis
  const queryKey = useMemo(
    () => ["ai-tasks", categoryFilter, divisionFilter, priorityFilter, dateFrom, dateTo],
    [categoryFilter, divisionFilter, priorityFilter, dateFrom, dateTo],
  );

  const { data: allTasks = [], isLoading, isFetching, refetch } = useQuery<AiTask[]>({
    queryKey,
    queryFn: () => fetchAiTasks({ category: categoryFilter, division: divisionFilter, priority: priorityFilter, dateFrom, dateTo }),
    refetchInterval: 60_000,
    staleTime: 15_000,
  });

  const { data: stored = [], isError: storageUnavailable, isLoading: storageLoading } = useQuery<Array<{task_id:number;location:string;updated_at:string;snapshot_original_bytes:number|null;snapshot_compressed_bytes:number|null}>>({
    queryKey: ["ai-task-storage"],
    queryFn: () => apiFetch(`${BASE}/api/ai-tasks/storage`),
    refetchInterval: 30_000,
  });
  const storageMap = useMemo(() => new Map(stored.map(item=>[item.task_id,item.location])), [stored]);
  const storageMutation = useMutation({
    mutationFn: (location:"archive"|"trash"|"active") => apiFetch(`${BASE}/api/ai-tasks/storage`, {
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({taskIds:selectedIds,location}),
    }),
    onSuccess: () => { setSelectedIds([]); setStorageError(null); void queryClient.invalidateQueries({queryKey:["ai-task-storage"]}); void queryClient.invalidateQueries({queryKey:["ai-tasks"]}); },
    onError: (err) => setStorageError(String(err)),
  });

  const { data: executionMapData } = useQuery<ExecutionMapPayload>({
    queryKey: ["ai-task-execution-map"],
    queryFn: () => apiFetch<ExecutionMapPayload>(`${BASE}/api/executions/active-map`),
    refetchInterval: 10_000,
    staleTime: 3_000,
  });

  // SSE realtime — invalidate saat ada task baru / update
  useServerEvents({
    new_task:     () => void queryClient.invalidateQueries({ queryKey: ["ai-tasks"] }),
    task_updated: () => void queryClient.invalidateQueries({ queryKey: ["ai-tasks"] }),
    execution_updated: () => void queryClient.invalidateQueries({ queryKey: ["ai-task-execution-map"] }),
  });

  // Client-side filter: status + search (debounced)
  const filtered = useMemo(() => {
    let result = storageUnavailable || storageLoading ? [] : allTasks.filter(t => (storageMap.get(t.id) ?? "active") === storageView);
    if (initialView === "active" && storageView === "active") {
      result = result.filter((t) => !["Completed", "Cancelled"].includes(normalizeStatus(t.status)));
    }
    if (ownerFilter !== "all") {
      const statusGroups: Record<Exclude<OwnerFilter, "all">, string[]> = {
        fresh: ["new", "new_inquiry", "pending"],
        working: ["assigned", "in_progress", "processing", "waiting_customer", "waiting_vendor"],
        completed: ["completed", "done", "paid"],
        attention: ["failed", "blocked", "error", "needs_attention"],
      };
      result = result.filter((task) => statusGroups[ownerFilter].includes(
        task.status.trim().toLowerCase().replace(/[\s-]+/g, "_"),
      ));
    }
    if (statusFilter !== "all") {
      result = result.filter((t) => normalizeStatus(t.status) === statusFilter);
    }
    if (debouncedSearch.trim()) {
      const q = debouncedSearch.toLowerCase();
      result = result.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.customerName ?? "").toLowerCase().includes(q) ||
          (t.customerPhone ?? "").toLowerCase().includes(q) ||
          (t.taskNumber ?? "").toLowerCase().includes(q) ||
          (t.description ?? "").toLowerCase().includes(q),
      );
    }
    return result;
  }, [allTasks, debouncedSearch, statusFilter, ownerFilter, initialView, storageView, storageMap, storageUnavailable, storageLoading]);

  const selectedNotCompleted = storageView === "active" ? selectedIds.filter(id => { const task = allTasks.find(t=>t.id===id); return !task || !canArchiveTask(task, executionMapData?.byTask[String(id)]); }).length : 0;

  // Hitung berapa filter aktif (selain search)
  const activeServerFilters = [
    categoryFilter !== "all" && `Kategori: ${displayCategory(categoryFilter)}`,
    divisionFilter !== "all" && `Divisi: ${displayDivision(divisionFilter)}`,
    priorityFilter !== "all" && `Prioritas: ${displayPriority(priorityFilter)}`,
    dateFrom && `Dari: ${dateFrom}`,
    dateTo   && `S/d: ${dateTo}`,
  ].filter(Boolean) as string[];

  function resetAllFilters() {
    setCategory("all"); setDivision("all"); setPriority("all");
    setDateFrom(""); setDateTo(""); setStatus("all"); setOwnerFilter("all"); setSearch("");
  }

  const hasFilters = activeServerFilters.length > 0 || statusFilter !== "all" || ownerFilter !== "all" || initialView === "active" || search;
  const ownerFilterLabels: Record<OwnerFilter, string> = {
    all: "Semua pekerjaan",
    fresh: "Baru masuk",
    working: "Sedang dikerjakan",
    completed: "Sudah selesai",
    attention: "Perlu perhatian",
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* ── Top bar ── */}
      <div className="flex-shrink-0 px-6 pt-5 pb-3 border-b bg-white space-y-3">
        {/* Header row */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">Daftar Pekerjaan</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              {filtered.length !== allTasks.length
                ? <><span className="font-medium text-blue-600">{filtered.length}</span> dari {allTasks.length} pekerjaan</>
                : <>{allTasks.length} pekerjaan</>}
              {isFetching && <span className="ml-2 text-[11px] text-gray-400 animate-pulse">memperbarui…</span>}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} className="gap-2">
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin" : ""}`} />
              Muat Ulang
            </Button>
            <Button size="sm" onClick={() => setAddOpen(true)} className="gap-2">
              <Plus className="w-3.5 h-3.5" />
              Buat Pekerjaan
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["active","archive","trash"] as const).map(v=>(
            <Button key={v} size="sm" className={`bg-blue-600 text-white hover:bg-blue-700 font-semibold ${storageView===v?"ring-2 ring-blue-300":"opacity-85"}`} onClick={()=>{setStorageView(v);setSelectedIds([]);setStorageError(null);}}>
              {v==="active"?"Pekerjaan Aktif":v==="archive"?"Arsip":"Sampah"}
            </Button>
          ))}
          <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={filtered.length>0 && filtered.every(t=>selectedIds.includes(t.id))} onChange={e=>setSelectedIds(e.target.checked?filtered.map(t=>t.id):[])} /> Pilih Semua</label>
          {storageUnavailable && <span role="alert" className="text-xs text-red-600">Arsip belum tersedia. Pekerjaan disembunyikan sementara agar tidak terjadi kesalahan.</span>}
          {storageLoading && <span className="text-xs text-gray-500">Memuat informasi arsip…</span>}
          <span className="text-xs text-gray-500">{selectedIds.length} dipilih</span>
          {selectedNotCompleted>0 && <span role="status" className="text-xs text-amber-700">{selectedNotCompleted} pekerjaan belum selesai dan diverifikasi; belum dapat diarsipkan atau dipindahkan</span>}
          {storageView==="active" ? <>
            <Button size="sm" disabled={!selectedIds.length || selectedNotCompleted>0 || storageMutation.isPending} onClick={()=>storageMutation.mutate("archive")}>Simpan ke Arsip</Button>
            <Button size="sm" variant="outline" disabled={!selectedIds.length || selectedNotCompleted>0 || storageMutation.isPending} onClick={()=>storageMutation.mutate("trash")}>Pindahkan ke Sampah</Button>
          </> : <Button size="sm" disabled={!selectedIds.length || storageMutation.isPending} onClick={()=>storageMutation.mutate("active")}>Pulihkan</Button>}
          {storageError && <span role="alert" className="text-xs text-red-600">{storageError}</span>}
        </div>
        {/* Status summary cards */}
        <StatusCards
          tasks={allTasks}
          activeFilter={statusFilter}
          onFilter={(nextStatus) => { setStatus(nextStatus); setOwnerFilter("all"); }}
        />

        <BridgeJobVisibility location="ai-tasks" />

        {/* Pencarian dan penyaringan */}
        <label className="flex items-center gap-2 text-xs text-gray-600">
          <input type="checkbox" checked={showTechnicalDetails} onChange={(event) => setShowTechnicalDetails(event.target.checked)} />
          Tampilkan informasi tambahan
        </label>

        <div className="flex gap-2 flex-wrap items-center">
          {/* Search */}
          <div className="relative flex-1 min-w-52">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
            <Input
              placeholder="Cari judul, nama pelanggan, atau nomor pekerjaan..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 h-8 text-sm pr-8"
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Pilihan penyaringan */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant={activeServerFilters.length > 0 ? "default" : "outline"}
                size="sm"
                className="h-8 gap-1.5 text-sm"
              >
                <Filter className="w-3.5 h-3.5" />
                Saring
                {activeServerFilters.length > 0 && (
                  <span className="ml-0.5 bg-white text-blue-700 text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                    {activeServerFilters.length}
                  </span>
                )}
                <ChevronDown className="w-3 h-3 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64 p-3 space-y-3" onCloseAutoFocus={(e) => e.preventDefault()}>
              {/* Kategori */}
              <div>
                <p className="text-[11px] text-gray-500 font-semibold mb-1.5 uppercase tracking-wide">Kategori</p>
                <Select value={categoryFilter} onValueChange={setCategory}>
                  <SelectTrigger className="h-7 text-xs">
                    <SelectValue placeholder="Semua Kategori" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Semua Kategori</SelectItem>
                    {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{displayCategory(c)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              {/* Divisi */}
              <div>
                <p className="text-[11px] text-gray-500 font-semibold mb-1.5 uppercase tracking-wide">Divisi</p>
                <Select value={divisionFilter} onValueChange={setDivision}>
                  <SelectTrigger className="h-7 text-xs">
                    <SelectValue placeholder="Semua Divisi" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Semua Divisi</SelectItem>
                    {DIVISIONS.map((d) => <SelectItem key={d} value={d}>{displayDivision(d)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              {/* Prioritas */}
              <div>
                <p className="text-[11px] text-gray-500 font-semibold mb-1.5 uppercase tracking-wide">Prioritas</p>
                <Select value={priorityFilter} onValueChange={setPriority}>
                  <SelectTrigger className="h-7 text-xs">
                    <SelectValue placeholder="Semua Prioritas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Semua Prioritas</SelectItem>
                    <SelectItem value="urgent">🚨 Mendesak</SelectItem>
                    <SelectItem value="high">🔴 Tinggi</SelectItem>
                    <SelectItem value="medium">🟡 Sedang</SelectItem>
                    <SelectItem value="low">🟢 Rendah</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Rentang tanggal */}
              <div>
                <p className="text-[11px] text-gray-500 font-semibold mb-1.5 uppercase tracking-wide flex items-center gap-1">
                  <Calendar className="w-3 h-3" /> Rentang Tanggal
                </p>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-gray-400 w-8">Dari</span>
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      max={dateTo || undefined}
                      className="flex-1 h-7 rounded-md border border-input bg-background px-2 text-xs shadow-sm"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-gray-400 w-8">S/d</span>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      min={dateFrom || undefined}
                      className="flex-1 h-7 rounded-md border border-input bg-background px-2 text-xs shadow-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Reset */}
              {activeServerFilters.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full h-7 text-xs text-gray-500"
                  onClick={() => { setCategory("all"); setDivision("all"); setPriority("all"); setDateFrom(""); setDateTo(""); }}
                >
                  <X className="w-3 h-3 mr-1" /> Hapus Saringan
                </Button>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Hapus semua penyaringan */}
          {hasFilters && (
            <Button variant="ghost" size="sm" className="h-8 text-xs text-gray-500 gap-1" onClick={resetAllFilters}>
              <X className="w-3 h-3" /> Hapus Semua
            </Button>
          )}
        </div>

        {/* Penanda penyaringan aktif */}
        {(activeServerFilters.length > 0 || statusFilter !== "all" || ownerFilter !== "all") && (
          <div className="flex flex-wrap gap-1.5 -mt-1">
            {ownerFilter !== "all" && (
              <FilterBadge label={"Ringkasan: " + ownerFilterLabels[ownerFilter]} onRemove={() => setOwnerFilter("all")} />
            )}
            {initialView === "active" && (
              <FilterBadge
                label="Tampilan: Pekerjaan Aktif"
                onRemove={() => {
                  const url = new URL(window.location.href);
                  url.searchParams.delete("view");
                  window.history.replaceState({}, "", url.pathname + url.search);
                  window.location.reload();
                }}
              />
            )}
            {statusFilter !== "all" && (
              <FilterBadge label={`Status: ${displayStatus(statusFilter)}`} onRemove={() => setStatus("all")} />
            )}
            {categoryFilter !== "all" && (
              <FilterBadge label={`Kategori: ${displayCategory(categoryFilter)}`} onRemove={() => setCategory("all")} />
            )}
            {divisionFilter !== "all" && (
              <FilterBadge label={`Divisi: ${displayDivision(divisionFilter)}`} onRemove={() => setDivision("all")} />
            )}
            {priorityFilter !== "all" && (
              <FilterBadge label={`Prioritas: ${displayPriority(priorityFilter)}`} onRemove={() => setPriority("all")} />
            )}
            {dateFrom && (
              <FilterBadge label={`Dari: ${dateFrom}`} onRemove={() => setDateFrom("")} />
            )}
            {dateTo && (
              <FilterBadge label={`S/d: ${dateTo}`} onRemove={() => setDateTo("")} />
            )}
          </div>
        )}
      </div>

      {/* ── Daftar pekerjaan ── */}
      <div className="flex-1 overflow-auto">
        <table className={`w-full text-left border-collapse ${showTechnicalDetails ? "min-w-[1120px]" : "min-w-[760px]"}`}>
          <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200">
            <tr>
              {["Pilih", "Nomor", "Pelanggan", "Judul Pekerjaan", "Status", "Kemajuan", "Prioritas", "Kategori", ...(showTechnicalDetails ? ["Divisi", "Kategori Otomatis", "Pemeriksaan", "Pesan Terakhir"] : []), "Penanggung Jawab"].map((h) => (
                <th key={h} className="px-3 py-2 text-[11px] font-semibold text-gray-500 uppercase tracking-wide whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          {isLoading ? (
            <TableSkeleton columns={showTechnicalDetails ? 13 : 9} />
          ) : filtered.length === 0 ? (
            <tbody>
              <tr>
                <td colSpan={showTechnicalDetails ? 13 : 9} className="px-3 py-16 text-center">
                  <div className="flex flex-col items-center gap-3 text-gray-400">
                    <Search className="w-10 h-10 opacity-25" />
                    <div>
                      <p className="text-sm font-medium text-gray-500">
                        {hasFilters ? "Tidak ada pekerjaan yang sesuai saringan" : "Belum ada pekerjaan"}
                      </p>
                      <p className="text-xs text-gray-400 mt-1 text-center">
                        {hasFilters
                          ? "Coba ubah atau hapus saringan untuk melihat semua pekerjaan"
                          : "Pekerjaan akan tercatat otomatis saat ada pesan masuk, atau buat pekerjaan baru melalui tombol di kanan atas"}
                      </p>
                    </div>
                    {hasFilters && (
                      <Button variant="ghost" size="sm" onClick={resetAllFilters} className="text-xs">
                        Hapus semua saringan
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            </tbody>
          ) : (
            <tbody>
              {filtered.map((task) => (
                <TaskRow key={task.id} task={task} highlight={debouncedSearch} execution={executionMapData?.byTask[String(task.id)]} showTechnicalDetails={showTechnicalDetails}
                  selected={selectedIds.includes(task.id)} allowRestore={storageView!=="active"}
                  onSelect={checked=>setSelectedIds(old=>checked?[...old,task.id]:old.filter(id=>id!==task.id))} />
              ))}
            </tbody>
          )}
        </table>
      </div>

      {/* ── Formulir pekerjaan baru ── */}
      <AddTaskDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSuccess={() => void queryClient.invalidateQueries({ queryKey: ["ai-tasks"] })}
      />
    </div>
  );
}
