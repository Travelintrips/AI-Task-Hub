import { useState, useRef } from "react";
import { useParams, Link } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { TaskAuditPanel } from "@/components/task-audit-panel";
import { SlaBadge } from "@/components/sla-badge";
import { OperationalChecklist } from "@/components/operational-checklist";
import { ShipmentTrackingPanel } from "@/components/shipment-tracking";
import { formatDistanceToNow, format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import {
  ArrowLeft,
  Upload,
  FileText,
  File,
  Image,
  Trash2,
  Send,
  Clock,
  Paperclip,
  AlertCircle,
  CheckCircle2,
  Loader2,
  User,
  Building2,
  History,
  Link2,
  Copy,
  MessageSquare,
  ChevronDown,
  PhoneOff,
  FlaskConical,
  Brain,
  Shield,
  ChevronRight,
  FileCheck,
  XCircle,
  RefreshCw,
  Eye,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CorrectionDrawer } from "@/components/correction-drawer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { getStoredToken } from "@/lib/auth-api";
import { useAuth } from "@/contexts/auth-context";
import { evaluateGpt02ApprovalReadiness } from "@/lib/gpt02-approval-readiness";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

async function apiFetch(path: string, init?: RequestInit) {
  const token = getStoredToken();
  const res = await fetch(`${BASE}/api${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  if (res.status === 204) return null;
  return res.json();
}

// ─── Template WA ──────────────────────────────────────────────────────────────

const WA_TEMPLATES = [
  {
    id: "konfirmasi_penerimaan",
    label: "✅ Konfirmasi Penerimaan Pesanan",
    build: (task: { taskNumber?: string | null; title: string; customerName?: string | null }) =>
      `Halo${task.customerName ? ` *${task.customerName}*` : ""},\n\nKami telah menerima permintaan Anda.\n\n📋 No. Pekerjaan: *${task.taskNumber ?? "-"}*\n📝 ${task.title}\n\nTim kami sedang memprosesnya. Kami akan segera menghubungi Anda kembali.\n\n_AI Task_`,
  },
  {
    id: "minta_dokumen",
    label: "📄 Permintaan Dokumen",
    build: (task: { taskNumber?: string | null; customerName?: string | null }) =>
      `Halo${task.customerName ? ` *${task.customerName}*` : ""},\n\nUntuk melanjutkan proses pekerjaan *${task.taskNumber ?? "-"}*, kami memerlukan kelengkapan dokumen berikut:\n\n• [ Sebutkan dokumen yang dibutuhkan ]\n\nMohon kirimkan dokumen tersebut sesegera mungkin.\n\nTerima kasih 🙏\n_AI Task_`,
  },
  {
    id: "update_progress",
    label: "⚙️ Pembaruan Kemajuan",
    build: (task: { taskNumber?: string | null; status: string; customerName?: string | null }) =>
      `Halo${task.customerName ? ` *${task.customerName}*` : ""},\n\nBerikut pembaruan terbaru untuk pekerjaan Anda:\n\n📋 No. Pekerjaan: *${task.taskNumber ?? "-"}*\n🔄 Status: *${AI_TASK_STATUSES[task.status] ?? task.status}*\n\nJika ada pertanyaan, jangan ragu untuk menghubungi kami.\n\nTerima kasih 🙏\n_AI Task_`,
  },
  {
    id: "selesai",
    label: "🎉 Pekerjaan Selesai",
    build: (task: { taskNumber?: string | null; title: string; customerName?: string | null }) =>
      `Halo${task.customerName ? ` *${task.customerName}*` : ""},\n\nKami senang memberitahu bahwa pekerjaan Anda telah *selesai* ✅\n\n📋 No. Pekerjaan: *${task.taskNumber ?? "-"}*\n📝 ${task.title}\n\nTerima kasih telah mempercayakan kepada kami. Sampai jumpa di kesempatan berikutnya! 🙏\n_AI Task_`,
  },
  {
    id: "custom",
    label: "✏️ Pesan Kustom",
    build: () => "",
  },
] as const;

// ─── Types ────────────────────────────────────────────────────────────────────

interface AiTask {
  id: number;
  taskNumber: string | null;
  title: string;
  status: string;
  priority: string;
  category: string | null;
  customerName: string | null;
  customerPhone: string | null;
  companyId: string | null;
  assignedTo: string | null;
  assignedToId?: number | null;
  aiSummary: string | null;
  missingData: string | null;
  createdAt: string;
  updatedAt: string;
  dueDate: string | null;
  comments: Comment[];
  // SLA fields
  slaStatus: string | null;
  slaHours: number | null;
  overdueAt: string | null;
  completedAt: string | null;
  // AI training fields
  aiIntent: string | null;
  aiConfidenceScore: string | null;
  customerId: number | null;
}

interface Comment {
  id: number;
  taskId: number;
  comment: string;
  senderName: string | null;
  senderType: string | null;
  createdAt: string;
}

interface Attachment {
  id: number;
  taskId: number;
  fileName: string;
  fileUrl: string | null;
  objectPath: string | null;
  mimeType: string | null;
  fileSize: number | null;
  fileType: string | null;
  documentType: string | null;
  ocrStatus: string | null;
  uploadedBy: string | null;
  createdAt: string;
}

interface ExecutionJob {
  id: string;
  taskId: number | null;
  externalId: string;
  correlationId: string;
  commandId: string | null;
  assignedClientId: string | null;
  workerId: string | null;
  status: string;
  progress: number;
  resultSummary: string | null;
  errorMessage: string | null;
  callbackVerified: boolean;
  attestationVerified: boolean;
  finalAckVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ExecutionEvent {
  id: string;
  eventType: string;
  phase: string | null;
  status: string | null;
  message: string | null;
  workerId: string | null;
  signatureVerified: boolean;
  createdAt: string;
}

interface ExecutionPayload {
  execution: ExecutionJob | null;
  events: ExecutionEvent[];
  bridgeConfigured: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const AI_TASK_STATUSES: Record<string, string> = {
  new: "Baru Masuk",
  draft: "Baru Masuk",
  pending: "Baru Masuk",
  new_inquiry: "Permintaan Baru",
  waiting_documents: "Menunggu Dokumen",
  documents_received: "Dokumen Diterima",
  audit_in_progress: "Sedang Diperiksa",
  missing_data: "Perlu Dilengkapi",
  ready_for_review: "Siap Diperiksa",
  assigned: "Ditugaskan",
  in_progress: "Sedang Dikerjakan",
  waiting_customer: "Menunggu Pelanggan",
  waiting_vendor: "Menunggu Pemasok",
  quotation_ready: "Penawaran Siap",
  approved_by_customer: "Disetujui Pelanggan",
  completed: "Selesai",
  done: "Selesai",
  paid: "Selesai",
  failed: "Gagal",
  blocked: "Terhambat",
  cancelled: "Dibatalkan",
  canceled: "Dibatalkan",
};

function displayTaskStatus(status: string): string {
  const key = status.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return AI_TASK_STATUSES[key] ?? status;
}

const STATUS_COLORS: Record<string, string> = {
  new_inquiry: "bg-blue-100 text-blue-800",
  waiting_documents: "bg-yellow-100 text-yellow-800",
  documents_received: "bg-teal-100 text-teal-800",
  audit_in_progress: "bg-purple-100 text-purple-800",
  missing_data: "bg-orange-100 text-orange-800",
  ready_for_review: "bg-indigo-100 text-indigo-800",
  assigned: "bg-cyan-100 text-cyan-800",
  in_progress: "bg-blue-100 text-blue-800",
  waiting_customer: "bg-amber-100 text-amber-800",
  waiting_vendor: "bg-orange-100 text-orange-800",
  quotation_ready: "bg-green-100 text-green-800",
  approved_by_customer: "bg-emerald-100 text-emerald-800",
  completed: "bg-green-100 text-green-800",
  cancelled: "bg-gray-100 text-gray-600",
};

const TIMELINE_ICONS: Record<string, string> = {
  whatsapp_received: "💬",
  ai_intent_detected: "🤖",
  task_created: "✨",
  document_uploaded: "📎",
  ocr_completed: "🔍",
  audit_completed: "✅",
  missing_data_requested: "❓",
  customer_submitted_data: "📤",
  task_assigned: "👤",
  progress_updated: "📝",
  whatsapp_sent: "📱",
  admin_approved: "✔️",
  task_completed: "🎉",
  status_changed: "🔄",
  quotation_submitted: "💰",
  trucking_info_added: "🚛",
  token_created: "🔗",
};

const PRIORITY_LABELS: Record<string, string> = {
  low: "Rendah",
  medium: "Sedang",
  high: "Tinggi",
  urgent: "Mendesak",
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

const PRIORITY_COLORS: Record<string, string> = {
  low: "bg-gray-100 text-gray-700",
  medium: "bg-blue-100 text-blue-700",
  high: "bg-orange-100 text-orange-700",
  urgent: "bg-red-100 text-red-700",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function FileIcon({ mimeType }: { mimeType: string | null }) {
  if (!mimeType) return <File className="h-5 w-5 text-gray-400" />;
  if (mimeType.startsWith("image/")) return <Image className="h-5 w-5 text-blue-400" />;
  if (mimeType === "application/pdf") return <FileText className="h-5 w-5 text-red-400" />;
  return <FileText className="h-5 w-5 text-gray-400" />;
}

// ─── Document Validation Panel (Sprint 9C) ────────────────────────────────────

const DOC_TYPE_LABELS: Record<string, string> = {
  commercial_invoice: "Commercial Invoice",
  packing_list: "Packing List",
  bl_awb: "B/L - AWB",
  hs_code: "HS Code",
  coa: "COA",
  msds: "MSDS",
  damage_photo: "Foto Kerusakan",
  stnk_kir_insurance: "STNK / KIR / Asuransi",
  fuel_receipt: "Struk BBM",
  maintenance_invoice: "Invoice Bengkel",
  cash_advance_receipt: "Kwitansi Kasbon",
};

interface DocAudit {
  id: number;
  documentType: string;
  fileName: string;
  fileUrl: string;
  validationStatus: "valid" | "incomplete" | "invalid" | "needs_review";
  confidenceScore: string;
  missingFields: string[];
  issueSummary: string | null;
  createdAt: string;
}

function DocumentValidationPanel({ taskId }: { taskId: number }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [docType, setDocType] = useState("commercial_invoice");
  const [fileName, setFileName] = useState("");
  const [fileUrl, setFileUrl] = useState("");

  const { data, isLoading, refetch } = useQuery<{ data: DocAudit[] }>({
    queryKey: ["task-doc-audits", taskId],
    queryFn: () =>
      apiFetch(`/documents/audits?taskId=${taskId}&limit=20`),
  });

  const validateMutation = useMutation({
    mutationFn: (payload: { documentType: string; fileName: string; fileUrl: string }) =>
      apiFetch(`/tasks/${taskId}/documents/validate`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast({ title: "Pemeriksaan dokumen selesai" });
      void queryClient.invalidateQueries({ queryKey: ["task-doc-audits", taskId] });
      setShowForm(false);
      setFileName("");
      setFileUrl("");
    },
    onError: (e: Error) =>
      toast({ title: "Gagal melakukan pemeriksaan", description: e.message, variant: "destructive" }),
  });

  const audits = data?.data ?? [];
  const statusIcon = (s: DocAudit["validationStatus"]) => {
    if (s === "valid") return <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />;
    if (s === "incomplete") return <AlertCircle className="h-3.5 w-3.5 text-yellow-600" />;
    if (s === "invalid") return <XCircle className="h-3.5 w-3.5 text-red-600" />;
    return <Clock className="h-3.5 w-3.5 text-blue-600" />;
  };
  const statusColor = (s: DocAudit["validationStatus"]) =>
    s === "valid" ? "text-green-700" : s === "incomplete" ? "text-yellow-700" : s === "invalid" ? "text-red-700" : "text-blue-700";

  return (
    <div className="border rounded-lg p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold flex items-center gap-1.5">
          <FileCheck className="h-4 w-4 text-primary" />
          Validasi Dokumen AI
        </h3>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => refetch()}>
            <RefreshCw className="h-3 w-3" />
          </Button>
          <Button size="sm" className="h-7 text-xs" onClick={() => setShowForm(!showForm)}>
            <FileCheck className="h-3 w-3 mr-1" />
            Validasi
          </Button>
        </div>
      </div>

      {showForm && (
        <div className="mb-3 p-3 bg-muted/40 rounded-md space-y-2">
          <div>
            <Label className="text-xs">Tipe Dokumen</Label>
            <Select value={docType} onValueChange={setDocType}>
              <SelectTrigger className="h-8 text-xs mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(DOC_TYPE_LABELS).map(([k, v]) => (
                  <SelectItem key={k} value={k} className="text-xs">{v}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Nama Berkas</Label>
            <Input
              className="h-8 text-xs mt-1"
              placeholder="contoh: invoice_001.pdf"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
            />
          </div>
          <div>
            <Label className="text-xs">Tautan Dokumen</Label>
            <Input
              className="h-8 text-xs mt-1"
              placeholder="https://..."
              value={fileUrl}
              onChange={(e) => setFileUrl(e.target.value)}
            />
          </div>
          <div className="flex gap-2 pt-1">
            <Button
              size="sm"
              className="h-7 text-xs flex-1"
              disabled={validateMutation.isPending || !fileName || !fileUrl}
              onClick={() => validateMutation.mutate({ documentType: docType, fileName, fileUrl })}
            >
              {validateMutation.isPending
                ? <><RefreshCw className="h-3 w-3 mr-1 animate-spin" />Memvalidasi...</>
                : <><FileCheck className="h-3 w-3 mr-1" />Jalankan Pemeriksaan</>}
            </Button>
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setShowForm(false)}>Batal</Button>
          </div>
        </div>
      )}

      {isLoading ? (
        <p className="text-xs text-muted-foreground text-center py-3">Memuat...</p>
      ) : audits.length === 0 ? (
        <p className="text-xs text-muted-foreground text-center py-3 italic">
          Belum ada dokumen yang divalidasi untuk task ini
        </p>
      ) : (
        <div className="space-y-2">
          {audits.map((a) => (
            <div key={a.id} className="flex items-start gap-2 text-xs p-2 rounded bg-muted/30 border">
              {statusIcon(a.validationStatus)}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`font-medium ${statusColor(a.validationStatus)}`}>{a.fileName}</span>
                  <span className="text-muted-foreground">{DOC_TYPE_LABELS[a.documentType] ?? a.documentType}</span>
                  <span className="text-muted-foreground">{Math.round(parseFloat(a.confidenceScore) * 100)}% confidence</span>
                </div>
                {a.missingFields.length > 0 && (
                  <p className="text-red-600 mt-0.5">Missing: {a.missingFields.map(f => f.replace(/_/g, " ")).join(", ")}</p>
                )}
                {a.issueSummary && <p className="text-muted-foreground mt-0.5">{a.issueSummary}</p>}
              </div>
              <Button variant="ghost" size="sm" className="h-6 px-1.5" onClick={() => window.open(a.fileUrl, "_blank")}>
                <Eye className="h-3 w-3" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Customer Memory Panel (Sprint 5A) ────────────────────────────────────────

function CustomerMemoryPanel({ customerId, companyId }: { customerId: number; companyId: string }) {
  const { data: memory } = useQuery<{
    customer: { companyName: string; riskTier: string | null; riskScore: number | null; memoryUpdatedAt: string | null };
    activeRisk: { tier: string; riskScore: number } | null;
    latestSnapshot: { freshnessScore: number; aiContextBlock: string; isStale: boolean; lastNIntents: string[] | null } | null;
    preferences: { category: string; key: string; value: string }[];
  } | null>({
    queryKey: ["customer-memory-panel", customerId],
    queryFn: () => apiFetch(`/crm/customers/${customerId}/memory`).catch(() => null),
  });

  if (!memory) return null;
  const { customer, activeRisk, latestSnapshot } = memory;

  const tierColor: Record<string, string> = { low: "text-green-600", medium: "text-yellow-600", high: "text-orange-600", blocked: "text-red-600" };

  return (
    <div className="bg-purple-50 border border-purple-200 rounded-lg p-4 space-y-2.5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-purple-700 uppercase tracking-wide flex items-center gap-1.5">
          <Brain className="h-3.5 w-3.5" /> Memori Pelanggan
        </p>
        <Link href={`/crm/customers/${customerId}/memory`}>
          <Button variant="ghost" size="sm" className="h-6 px-2 text-purple-600 text-xs hover:bg-purple-100">
            Detail <ChevronRight className="h-3 w-3 ml-0.5" />
          </Button>
        </Link>
      </div>

      {activeRisk && (
        <div className="flex items-center gap-2">
          <Shield className="h-3.5 w-3.5 text-gray-400 shrink-0" />
          <span className={`text-xs font-medium ${tierColor[activeRisk.tier] ?? "text-gray-600"}`}>
            Risk: {activeRisk.tier.toUpperCase()} ({activeRisk.riskScore}/100)
          </span>
        </div>
      )}

      {latestSnapshot && !latestSnapshot.isStale && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="flex-1 bg-purple-200 rounded-full h-1"><div className="bg-purple-500 h-1 rounded-full" style={{ width: `${latestSnapshot.freshnessScore}%` }} /></div>
            <span className="text-[10px] text-purple-600">{latestSnapshot.freshnessScore}% fresh</span>
          </div>
          {latestSnapshot.lastNIntents && latestSnapshot.lastNIntents.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {latestSnapshot.lastNIntents.slice(0, 3).map((intent, i) => (
                <span key={i} className="bg-purple-100 text-purple-700 text-[10px] px-1.5 py-0.5 rounded-full">{intent}</span>
              ))}
            </div>
          )}
        </div>
      )}

      {(!latestSnapshot || latestSnapshot.isStale) && (
        <p className="text-[11px] text-purple-500 italic">Snapshot AI belum dibuat. Klik Detail untuk membuat.</p>
      )}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AiTaskDetail() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const { toast } = useToast();
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [comment, setComment] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const [showWaMessages, setShowWaMessages] = useState(false);
  const [showLinkGen, setShowLinkGen] = useState(false);
  const [generatedLinks, setGeneratedLinks] = useState<{ mini?: string; customer?: string }>({});

  // ── Kirim WA dialog ────────────────────────────────────────────────────────
  const [waOpen, setWaOpen]               = useState(false);
  const [waTemplateId, setWaTemplateId]   = useState<string>("konfirmasi_penerimaan");
  const [waMessage, setWaMessage]         = useState("");

  // ── Kirim ke Grup WA dialog ────────────────────────────────────────────────
  const [waGroupOpen, setWaGroupOpen]     = useState(false);
  const [waGroupJid, setWaGroupJid]       = useState("");
  const [waGroupMessage, setWaGroupMessage] = useState("");

  // ── Koreksi AI drawer ───────────────────────────────────────────────────────
  const [correctionOpen, setCorrectionOpen] = useState(false);

  // ── Task query ─────────────────────────────────────────────────────────────

  const { data: task, isLoading: taskLoading } = useQuery<AiTask>({
    queryKey: ["ai-task", id],
    queryFn: () => apiFetch(`/ai-tasks/${id}`),
    refetchInterval: 30000,
  });

  const { data: executionData, isFetching: executionFetching } = useQuery<ExecutionPayload>({
    queryKey: ["ai-task-execution", id],
    queryFn: () => apiFetch(`/ai-tasks/${id}/execution`),
    refetchInterval: (query) => {
      const status = query.state.data?.execution?.status;
      return status && !["completed", "failed", "cancelled"].includes(status) ? 5_000 : 15_000;
    },
  });

  // JOB-04 is administrative coordination on one existing DEV task.
  // Reuse the ordinary app-authenticated API; never request an execution.
  const showJob04 = id === "194" && task?.companyId === "default" &&
    currentUser?.role === "super_admin" && typeof window !== "undefined" &&
    window.location.hostname === "dev-ai-task.cstlogistic.co.id";
  const job04Observation = useQuery<{
    task: {taskId:number; companyId:string}; readOnly:boolean; observationOnly:boolean;
    authorizationGranted:boolean; dispatchPermitted:boolean; resumeAuthorized:boolean; leaseGranted:boolean;
    execution: {status:string} | null;
  }>({
    queryKey:["job04-observation",id],enabled:showJob04,retry:false,
    queryFn:()=>apiFetch("/ai-tasks/194/execution?observeOnly=1&companyId=default"),
  });
  const job04AssignmentPath = "/ai-tasks/194/job04-coordination-assignment?companyId=default";
  const job04Assignment = useQuery<{
    role:string|null;assignmentPersisted:boolean;receiptId:number|null;assignedAt:string|null;
    coordinationOnly:boolean;authorizationGranted:boolean;dispatchPermitted:boolean;
    resumeAuthorized:boolean;leaseGranted:boolean;commandDispatched:boolean;
  }>({
    queryKey:["job04-assignment",id],enabled:showJob04,retry:false,
    queryFn:()=>apiFetch(job04AssignmentPath),
  });
  const job04Assign = useMutation({
    mutationFn:()=>apiFetch(job04AssignmentPath,{method:"POST",
      body:JSON.stringify({role:"openclaw_coordinator",masterIssue:483})}),
    onSuccess:()=>{void queryClient.invalidateQueries({queryKey:["job04-assignment",id]});},
  });
  const job04Observed = job04Observation.data?.task.taskId === 194 &&
    job04Observation.data.task.companyId === "default" &&
    job04Observation.data.readOnly === true && job04Observation.data.observationOnly === true &&
    job04Observation.data.authorizationGranted === false && job04Observation.data.dispatchPermitted === false &&
    job04Observation.data.resumeAuthorized === false && job04Observation.data.leaseGranted === false;
  const job04Persisted = job04Assignment.data?.assignmentPersisted === true &&
    job04Assignment.data.role === "openclaw_coordinator" && job04Assignment.data.receiptId != null &&
    job04Assignment.data.coordinationOnly === true && job04Assignment.data.authorizationGranted === false &&
    job04Assignment.data.dispatchPermitted === false && job04Assignment.data.resumeAuthorized === false &&
    job04Assignment.data.leaseGranted === false && job04Assignment.data.commandDispatched === false;

  // Exact DEV-only recovered result. It does not create an execution.
  const showUji10 = id === "195" && currentUser?.role === "super_admin" &&
    typeof window !== "undefined" && window.location.hostname === "dev-ai-task.cstlogistic.co.id";
  const uji10Query = useQuery<{ reconciliation: null | { status: string; result: string | null;
    resultReceiptId: string | null; ackReceiptId: string | null; finalAckVerified: boolean;
    dispatched: boolean; challengeExpiresAt: string } }>({
    queryKey: ["uji10-task195-reconciliation"], enabled: showUji10, retry: false,
    queryFn: () => apiFetch("/ai-tasks/195/openclaw-reconciliation"),
    refetchInterval: 10_000,
  });
  const uji10Reserve = useMutation<{ledger: Record<string, unknown>}, Error>({
    mutationFn: () => apiFetch("/ai-tasks/195/openclaw-reconciliation/reserve", {method:"POST",body:"{}"}),
    onSuccess: () => {void queryClient.invalidateQueries({queryKey:["uji10-task195-reconciliation"]});},
  });

  // DEV-only assignment view for Super Admin. A team-member record is not
  // approval to dispatch GPT02 or proof of native worker completion.
  const gpt02PicPath = `/ai-tasks/${id}/gpt02-pic-options?companyId=${encodeURIComponent(task?.companyId ?? "")}`;
  const { data: gpt02PicOptions, error: gpt02PicError, isFetching: gpt02PicFetching } = useQuery<{
    taskId: number; taskStatus: string; taskAssignmentPresent: boolean;
    assignmentReady: boolean; selectedMemberId: number | null;
    members: {id: number; name: string}[];
    choicesTruncated: boolean; operatorApprovalGranted: false;
    commandDispatched: false;
  }>({
    queryKey: ["gpt02-pic-options", id, task?.companyId],
    queryFn: () => apiFetch(gpt02PicPath),
    enabled: currentUser?.role === "super_admin" && Boolean(task?.companyId),
    retry: false,
    // A verified PIC may be assigned from a separate administrator session.
    refetchInterval: 30_000,
  });
  const { data: gpt02PicAudit, error: gpt02PicAuditError,
    isFetching: gpt02PicAuditFetching } = useQuery<{
      taskId:number; assignedMemberId:number|null; assignedTo:string|null;
      auditPresent:boolean; auditMatchesCurrent:boolean; assignmentAudited:boolean;
      auditId:number|null; actorId:string|null; actorName:string|null;
      assignedAt:string|null; operatorApprovalGranted:false;
      commandDispatched:false; nativeAckVerified:false;
    }>({
    queryKey:["gpt02-pic-audit",id,task?.companyId],
    queryFn:()=>apiFetch(`/ai-tasks/${id}/gpt02-pic-audit?companyId=${encodeURIComponent(task?.companyId ?? "")}`),
    enabled:currentUser?.role==="super_admin" && Boolean(task?.companyId),
    retry:false,
    refetchInterval:30_000,
  });
  const {data:gpt02Lineage,error:gpt02LineageError,isFetching:gpt02LineageFetching,
    refetch:refreshGpt02Lineage} = useQuery<{
      taskId:number; executionId:string|null; commandId:string|null;
      executionStatus:string|null; coreStatus:string|null;
      coreCommandMatched:boolean; coreTaskIdPresent:boolean;
      attestationVerified:boolean; finalAckVerified:boolean;
      bindingSchemaReady:boolean; diagnosticReasons:string[];
      executionOutcome?: { verified:boolean; status:string; route:string; responseId:string|null; acknowledgedAt:string|null; grantsAuthority:false; readOnly:true };
      nativeLineageAttested:false; dispatchPermitted:false; resumePermitted:false;
      completionPermitted:false; readOnly:true;
    }>({
    queryKey:["gpt02-lineage",id,task?.companyId],
    queryFn:()=>apiFetch(`/ai-tasks/${id}/gpt02-lineage?companyId=${encodeURIComponent(task?.companyId ?? "")}`),
    enabled:currentUser?.role==="super_admin" && Boolean(task?.companyId),
    retry:false,
  });
  const gpt02AssignPicMutation = useMutation({
    mutationFn: (memberId: number) => apiFetch(
      `/ai-tasks/${id}/gpt02-assign-pic?companyId=${encodeURIComponent(task?.companyId ?? "")}`,
      { method: "POST", body: JSON.stringify({ memberId }) }),
    onSuccess: () => {
      toast({title:"PIC GPT02 dicatat",description:"Identitas anggota tim aktif cocok; otorisasi runtime masih perlu diverifikasi."});
      void queryClient.invalidateQueries({queryKey:["ai-task",id]});
      void queryClient.invalidateQueries({queryKey:["ai-tasks"]});
      void queryClient.invalidateQueries({queryKey:["gpt02-pic-options",id]});
      void queryClient.invalidateQueries({queryKey:["gpt02-pic-audit",id]});
    },
    onError: (err: Error) => toast({title:"Gagal menetapkan PIC GPT02",description:err.message,variant:"destructive"}),
  });

  // Same task, independent read-only preparation status. This does NOT claim
  // a signed issuer grant or permission to run GPT02.
  const { data: gpt02PreparationReadiness, error: gpt02PreparationReadinessError,
    isFetching: gpt02PreparationReadinessFetching } = useQuery<{
      taskId:number;preparationEligible:boolean;historicalRepairAvailable:boolean;
      task200FormatRepairAvailable?:boolean;
      featureEnabled:boolean;canRequestPreparation:boolean;reason:string;
      preparerRoleReady:boolean;dedicatedConnectionVerified:boolean;
      readOnly:true;commandDispatched:false;operatorApprovalGranted:false;
      dispatchPermitted:false;issuerGrantReady:false;
    }>({
      queryKey:["gpt02-preparation-readiness",id,task?.companyId],
      queryFn:()=>apiFetch(`/ai-tasks/${id}/gpt02-preparation-readiness?companyId=${encodeURIComponent(task?.companyId ?? "")}`),
      enabled:currentUser?.role==="super_admin" && Boolean(task?.companyId) &&
        gpt02PicAudit?.auditPresent===true,
      // The one-shot DEV preparation window is short; keep its signed
      // read-only readiness visible promptly without granting any authority.
      // POST admission and role checks still fail closed independently.
      retry:false,refetchInterval:10_000,refetchOnWindowFocus:true,
    });
  // Task183 reservation: read-only, never an approval or dispatch grant.
  const {data: task183Postprep, error: task183PostprepError} = useQuery<{
    taskId:number;status:string;reservationExpiryUtc:string|null;
    reservationCurrent:boolean;corePreparations:number;hubJobs:number;
    officialCommandCount:number;validApprovalCount:number;verifiedBindings:number;
    preparerLocked:boolean;dispatchPermitted:false;readOnly:true;
  }>({
    queryKey:["task183-postprepare-readiness",id],
    queryFn:()=>apiFetch("/ai-tasks/183/gpt02-postprepare-readiness?companyId=default"),
    enabled:currentUser?.role==="super_admin" && task?.id===183 &&
      gpt02PicAudit?.auditPresent===true,
    retry:false,refetchInterval:15_000,refetchOnWindowFocus:true,
  });
  // Task183 recovery review request only: signed Super Admin may request
  // independent Owner review; this NEVER approves or issues a command.
  const {data: task183RecoveryReviewStatus} = useQuery<{
    taskId?:number;requested:boolean;requestId?:string;status:string;
    approvalGranted:false;dispatchPermitted:false;readOnly?:true;
  }>({
    queryKey:["task183-recovery-review-status",id],
    queryFn:()=>apiFetch("/ai-tasks/183/gpt02-recovery-review-status?companyId=default"),
    enabled:currentUser?.role==="super_admin" && task?.id===183,
    retry:false,refetchInterval:30_000,
  });
  // Read-only exact reviewer evidence; not a signed approval or nonce.
  const {data: task183RecoveryEvidence, error: task183RecoveryEvidenceError} =
    useQuery<{
      evidence: {
        version:number;environment:string;purpose:string;requestId:string;
        taskId:number;companyId:string;coreTaskId:string;hubExecutionId:string;
        originalAttemptId:string;commandCandidateId:string;
        originalExpiryMs:number;requestedAtMs:number;status:string;
      };
      evidenceSha256:string;readOnly:true;ownerApprovalGranted:false;
      signedApprovalReceived:false;nonceConsumed:false;issuerGrant:false;
      commandIssued:false;dispatchPermitted:false;attemptIssued:false;
    }>({
      queryKey:["task183-recovery-review-evidence",id],
      queryFn:()=>apiFetch("/ai-tasks/183/gpt02-recovery-review-evidence?companyId=default"),
      enabled:currentUser?.role==="super_admin" && task?.id===183 &&
        task183RecoveryReviewStatus?.requested===true,
      retry:false,refetchInterval:30_000,refetchOnWindowFocus:true,
    });
  // A real Super Admin may explicitly attest having read the verified
  // evidence. This does not sign or approve an issuer/command/attempt.
  const {data: task183ReviewAck} = useQuery<{
    recorded:boolean;status:string;evidenceSha256?:string;
    ownerApprovalGranted:false;nonceConsumed?:false;dispatchPermitted?:false;
  }>({
    queryKey:["task183-recovery-review-ack-status",id],
    queryFn:()=>apiFetch("/ai-tasks/183/gpt02-recovery-review-ack-status?companyId=default"),
    enabled:currentUser?.role==="super_admin" && task?.id===183 &&
      task183RecoveryReviewStatus?.requested===true,
    retry:false,refetchInterval:30_000,refetchOnWindowFocus:true,
  });
  const task183ReviewAckMutation = useMutation({
    mutationFn:(evidenceSha256:string)=>apiFetch(
      "/ai-tasks/183/gpt02-recovery-review-ack?companyId=default",{
        method:"POST",
        headers:{"X-GPT02-Intent":"acknowledge-review-only"},
        body:JSON.stringify({evidenceSha256,reviewedOnly:true}),
      }),
    onSuccess:()=>{
      toast({title:"Pembacaan bukti review tercatat",
        description:"Tidak ada persetujuan Owner bertanda tangan, penerbitan attempt, atau dispatch."});
      void queryClient.invalidateQueries({queryKey:["task183-recovery-review-ack-status",id]});
    },
    onError:(err:Error)=>toast({title:"Konfirmasi review ditolak",
      description:err.message,variant:"destructive"}),
  });
  // Explicit Google Super Admin consent to recovery review only. It is
  // challenge-bound, single-use, and never an issuer/Owner Ed25519 grant.
  const {data: task183RecoveryConsentStatus} = useQuery<{
    recorded:boolean;state:string;requestId?:string;
    signedOwnerApproval?:false;issuerAuthority?:false;
    attemptIssued?:false;dispatchPermitted:false;
  }>({
    queryKey:["task183-recovery-consent-status",id],
    queryFn:()=>apiFetch("/ai-tasks/183/gpt02-recovery-consent-status?companyId=default"),
    enabled:currentUser?.role==="super_admin" && task?.id===183 &&
      task183ReviewAck?.recorded===true,
    retry:false,refetchInterval:30_000,refetchOnWindowFocus:true,
  });
  // Live signed Google session is independently mapped to the existing
  // root-owned approval DB operator identity. This does not authorize signing.
  const {data: task183OwnerIdentity, error: task183OwnerIdentityError} = useQuery<{
    eligible:true;taskId:183;googleSessionVerified:true;
    enabledOperatorLinkVerified:true;approvalDecisionCreated:false;
    cryptographicOwnerSignatureVerified:false;issuerAuthorized:false;
    dispatchPermitted:false;readOnly:true;
  }>({
    queryKey:["task183-owner-identity-readiness",id],
    queryFn:()=>apiFetch("/ai-tasks/183/gpt02-owner-identity-readiness?companyId=default"),
    enabled:currentUser?.role==="super_admin" && task?.id===183 &&
      task183RecoveryConsentStatus?.recorded===true,
    retry:false,refetchInterval:30_000,refetchOnWindowFocus:true,
  });
  // Separate final Owner decision: requires an explicit authenticated click.
  // Approval is valid for 120 seconds. Never offer final approval until
  // the real detached signer and trusted receipt broker are already ready.
  const {data: task183OwnerSigningReadiness} = useQuery<{
    taskId:number;signingReady:boolean;decisionDurationSeconds:number;
    successorRequestId?: string | null;
    ownerDecisionStatus?: "not_recorded" | "recorded" | "expired" | "successor_reserved" | "successor_recorded" | "unavailable";
    issuerAuthorized:false;dispatchPermitted:false;readOnly:true;
  }>({
    queryKey:["task183-owner-approval-readiness",id],
    queryFn:()=>apiFetch("/ai-tasks/183/gpt02-owner-approval-readiness?companyId=default"),
    enabled:currentUser?.role==="super_admin" && task?.id===183 &&
      task183OwnerIdentity?.eligible===true,
    retry:false,refetchInterval:5_000,refetchOnWindowFocus:true,
  });
  const task183OwnerDecisionMutation = useMutation({
    mutationFn:(successor:string | null)=>apiFetch("/ai-tasks/183/gpt02-owner-approval?companyId=default",{
      method:"POST",
      headers:{"X-GPT02-Intent":"approve-task183-recovery-attempt2-only",
        ...(successor ? {"X-GPT02-Successor":successor} : {})},
      body:JSON.stringify({approveRecoveryAttempt2:true}),
    }),
    onSuccess:(result:{ownerDecisionStored:boolean;signedEvidenceVerified:boolean;
      manualReviewRequired:boolean;issuerAuthorized:false;dispatchPermitted:false})=>{
      if(result.signedEvidenceVerified===true &&
         result.ownerDecisionStored===true &&
         result.issuerAuthorized===false && result.dispatchPermitted===false){
        toast({title:"Bukti tanda tangan pemulihan Pekerjaan #183 terverifikasi",
          description:"Receipt telah disimpan. Issuer dan dispatch tetap OFF."});
      }else{
        toast({title:"Keputusan Owner tercatat, tanda tangan perlu diperiksa",
          description:"Jangan tekan persetujuan ulang. Proses tidak diulang otomatis untuk mencegah tanda tangan ganda.",
          variant:"destructive"});
      }
    },
    onError:(err:Error)=>toast({title:"Persetujuan Owner ditolak",
      description:err.message,variant:"destructive"}),
  });
  const task183RecoveryConsentMutation = useMutation({
    mutationFn:async (evidenceSha256:string)=>{
      const challenge=(await apiFetch(
        "/ai-tasks/183/gpt02-recovery-consent-challenge?companyId=default",{
          method:"POST",
          headers:{"X-GPT02-Intent":"recovery-consent-challenge-only"},
          body:JSON.stringify({startRecoveryConsent:true}),
        })) as {
          challengeId:string;nonce:string;evidenceSha256:string;
          ownerApprovalGranted:false;dispatchPermitted:false;
        };
      if(challenge.evidenceSha256!==evidenceSha256 ||
         challenge.ownerApprovalGranted!==false ||
         challenge.dispatchPermitted!==false ||
         typeof challenge.nonce!=="string" ||
         typeof challenge.challengeId!=="string")
        throw new Error("Bukti challenge berbeda; otorisasi tidak dilakukan.");
      return apiFetch("/ai-tasks/183/gpt02-recovery-consent?companyId=default",{
        method:"POST",
        headers:{"X-GPT02-Intent":"recovery-consent-record-only"},
        body:JSON.stringify({
          challengeId:challenge.challengeId,
          nonce:challenge.nonce,evidenceSha256,
          authorizeRecoveryOnly:true,
        }),
      });
    },
    onSuccess:()=>{
      toast({title:"Niat pemulihan Super Admin dicatat",
        description:"Menunggu verifikasi pihak independen. Tidak ada job, command, atau dispatch baru."});
      void queryClient.invalidateQueries({queryKey:["task183-recovery-consent-status",id]});
    },
    onError:(err:Error)=>toast({title:"Niat pemulihan ditolak",
      description:err.message,variant:"destructive"}),
  });
  const task183RecoveryReviewMutation = useMutation({
    mutationFn:()=>apiFetch("/ai-tasks/183/gpt02-recovery-review-request?companyId=default",{
      method:"POST",
      headers:{"X-GPT02-Intent":"recovery-review-only"},
      body:JSON.stringify({requestReview:true}),
    }),
    onSuccess:()=>{
      toast({title:"Permintaan review pemulihan dicatat",
        description:"Menunggu review Owner independen. Belum ada persetujuan, command, atau dispatch."});
      void queryClient.invalidateQueries({queryKey:["task183-recovery-review-status",id]});
    },
    onError:(err:Error)=>toast({title:"Permintaan review ditolak",
      description:err.message,variant:"destructive"}),
  });
  const gpt02PrepareOnlyMutation = useMutation({
    mutationFn:()=>apiFetch(
      `/ai-tasks/${id}/gpt02-prepare?companyId=${encodeURIComponent(task?.companyId ?? "")}`,{
        method:"POST",headers:{"X-GPT02-Intent":"prepare-only"},
        body:JSON.stringify({prepareOnly:true}),
      }),
    onSuccess:()=>{
      toast({title:"Pekerjaan Inti disiapkan — tanpa dispatch",
        description:"Reservasi persiapan tercatat; belum ada persetujuan issuer, worker atau ACK."});
      void queryClient.invalidateQueries({queryKey:["ai-task-execution",id]});
      void queryClient.invalidateQueries({queryKey:["gpt02-lineage",id]});
      void queryClient.invalidateQueries({queryKey:["gpt02-preparation-readiness",id]});
    },
    onError:(err:Error)=>toast({
      title:"Persiapan GPT02 ditolak",description:err.message,variant:"destructive",
    }),
  });
  // A DEV-only audited correction for a known historical bridge placeholder.
  // This edits the existing task, never prepares/dispatches a GPT02 command.
  const gpt02RepairInstructionMutation = useMutation({
    mutationFn: () => apiFetch(
      `/ai-tasks/${id}/gpt02-replace-historical-reference?companyId=${encodeURIComponent(task?.companyId ?? "")}`,
      { method: "POST",
        headers: { "X-GPT02-Intent": "replace-historical-reference" },
        body: JSON.stringify({replaceHistoricalReference:true}) }),
    onSuccess: () => {
      toast({title:"Instruksi E2E Task diperbaiki",
        description:"Judul dan instruksi baru dicatat dengan audit. Belum ada command, worker, atau izin dispatch."});
      void queryClient.invalidateQueries({queryKey:["ai-task",id]});
      void queryClient.invalidateQueries({queryKey:["gpt02-lineage",id]});
      void queryClient.invalidateQueries({queryKey:["gpt02-preparation-readiness",id]});
    },
    onError: (err: Error) => toast({
      title:"Koreksi instruksi GPT02 ditolak",description:err.message,variant:"destructive",
    }),
  });

  // Format-only correction of the exact, persisted Task #200 instruction.
  const gpt02Task200FormatRepairMutation = useMutation({
    mutationFn: () => apiFetch(
      `/ai-tasks/${id}/gpt02-normalize-task200-format?companyId=${encodeURIComponent(task?.companyId ?? "")}`,
      { method:"POST",headers:{"X-GPT02-Intent":"normalize-task200-format"},
        body:JSON.stringify({normalizeTask200Format:true}) }),
    onSuccess: () => {
      toast({title:"Format instruksi Task #200 diperbaiki",
        description:"Hanya baris baru diubah menjadi spasi dan dicatat dengan audit. Tidak ada persetujuan atau dispatch."});
      void queryClient.invalidateQueries({queryKey:["ai-task",id]});
      void queryClient.invalidateQueries({queryKey:["gpt02-lineage",id]});
      void queryClient.invalidateQueries({queryKey:["gpt02-preparation-readiness",id]});
    },
    onError:(err:Error)=>toast({title:"Koreksi format ditolak",description:err.message,variant:"destructive"}),
  });

  // Existing app session verification is read-only: no OAuth token exchange,
  // no approval, no issuer nonce and no dispatch.
  const { data: googleSessionReadiness, error: googleSessionReadinessError,
    isFetching: googleSessionReadinessFetching, refetch: refreshGoogleSessionReadiness } = useQuery<{
      googleProofFresh:boolean;requiresFreshGoogleLogin:boolean;
      googleProofStatus?:
        | "SIGNED_SESSION_GOOGLE_PROOF_FRESH"
        | "SIGNED_SESSION_GOOGLE_CLAIMS_ABSENT"
        | "SIGNED_SESSION_GOOGLE_PROOF_EXPIRED"
        | "SIGNED_SESSION_GOOGLE_PROOF_INVALID"
        | "DEV_SESSION_GUARD_CONFIGURATION_UNAVAILABLE"
        | "SUPER_ADMIN_SESSION_REQUIRED";
      proofSource:"signed_app_session";readOnly:true;
      operatorApprovalRecorded:false;commandBoundConsentVerified:false;
      issuerLeaseGranted:false;dispatchPermitted:false;resumePermitted:false;statusChanged:false;
    }>({
      queryKey:["gpt02-google-session-readiness",id],
      queryFn:()=>apiFetch("/auth/gpt02/operator-session-readiness"),
      enabled:currentUser?.role==="super_admin",
      retry:false,staleTime:0,refetchOnWindowFocus:false,
    });

  const [reconciliationRequested, setReconciliationRequested] = useState(false);
  const { data: reconciliation, isFetching: reconciliationFetching, error: reconciliationError, refetch: checkReconciliation } = useQuery<{
    status: string; matchCount: number; uniqueCommandMatch: boolean; commandId: string | null;
    callbackVerified: boolean; attestationVerified: boolean; finalAckVerified: boolean;
    archiveAvailable: boolean; automaticDispatch: boolean; statusChanged: boolean;
    independentReviewRequired?: boolean; reviewReason?: string;
    preparationExpired?: boolean; evidenceComplete?: boolean; coreStatus?: string | null;
    readOnly?: boolean; resumePermitted?: boolean; dispatchPermitted?: boolean;
    archiveChecked?: boolean;
    recoveryDecision?: {
      technicalEvidenceReviewed: boolean; technicalReviewMode: string;
      reason: string; nextAction: string; oldTaskId: number | null;
      historicalReservationPreserved: true;
      sameTaskRepreparePermitted: false; newTaskCreated: false; approvalRecorded: false;
      secondHumanAdminApprovalRequired: false; singleOwnerApprovalRequiredForExecution: true;
      issuerVerificationStillRequired: true;
      archiveChecked: boolean; archiveMatchCount: number | null;
      immutableTriggerVerified: boolean;
      readOnly: true; dispatchPermitted: false; resumePermitted: false;
      linkedTaskCount?: number;
      linkedTaskId?: number | null;
      linkedTaskNumber?: string | null;
      linkedTaskStatus?: string | null;
      linkedTaskPicAssigned?: boolean;
      linkedTaskCreatedByThisRead?: false;
    };
  }>({
    queryKey: ["gpt02-reconciliation", id],
    queryFn: () => apiFetch(`/ai-tasks/${id}/gpt02-reconciliation?companyId=${encodeURIComponent(task?.companyId ?? "")}`),
    enabled: reconciliationRequested && Boolean(task?.companyId),
    retry: false,
    staleTime: 0,
  });

  const { data: recoveryReview, isFetching: recoveryReviewFetching } = useQuery<{
    executionId: string | null; executionStatus: string | null;
    eligibleForHumanReview: boolean; verifiedContinuationCheckpoint: boolean;
    resumeAuthorized: false; originalError: string | null;
    picName: string | null; picAccountVerified: false;
    humanTask: { id: number; task_code: string; status: string; assigned_user: string | null;
      failure_code?: string | null; send_attempt_recorded?: string | null;
      assistant_ack_verified?: string | null; openclaw_attempt_verified?: string | null;
      signed_checkpoint_count?: string | null; } | null;
    nextAction: string;
  }>({
    queryKey: ["ai-task-recovery-review", id],
    queryFn: () => apiFetch(`/ai-tasks/${id}/recovery-review`),
    enabled: executionData?.execution?.status?.toLowerCase() === "failed",
    retry: false,
    refetchInterval: 30_000,
  });

  // A failed historical execution may confirm its existing PIC only through
  // the accepted human review. No new attempt, grant, or worker dispatch.
  const gpt02RecoveryPicMutation = useMutation({
    mutationFn: ({memberId,reviewId}:{memberId:number;reviewId:number}) =>
      apiFetch(`/ai-tasks/${id}/gpt02-confirm-recovery-pic?companyId=${encodeURIComponent(task?.companyId ?? "")}`,
        {method:"POST",body:JSON.stringify({memberId,reviewId})}),
    onSuccess: () => {
      toast({title:"PIC recovery dikonfirmasi",
        description:"Identitas PIC dicatat bersama audit. Job gagal tetap gagal; persetujuan dan pengiriman ulang tidak diberikan."});
      void queryClient.invalidateQueries({queryKey:["ai-task",id]});
      void queryClient.invalidateQueries({queryKey:["ai-tasks"]});
      void queryClient.invalidateQueries({queryKey:["gpt02-pic-options",id]});
      void queryClient.invalidateQueries({queryKey:["gpt02-pic-audit",id]});
      void queryClient.invalidateQueries({queryKey:["gpt02-lineage",id]});
    },
    onError: (err:Error) => toast({title:"Konfirmasi PIC recovery ditolak",
      description:err.message,variant:"destructive"}),
  });
  const humanReviewMutation = useMutation({
    mutationFn: () => apiFetch(`/ai-tasks/${id}/human-review`, {method:"POST",body:JSON.stringify({})}),
    onSuccess: () => {
      toast({title:"Pemeriksaan manual dicatat",description:"Menunggu administrator menetapkan penanggung jawab yang memiliki akun terverifikasi. Resume GPT02 masih dikunci."});
      void queryClient.invalidateQueries({queryKey:["ai-task-recovery-review",id]});
    },
    onError: (err:Error) => toast({title:"Gagal membuat review Human",description:err.message,variant:"destructive"}),
  });

  const startExecutionMutation = useMutation({
    mutationFn: (mode: "worker" | "chatgpt") =>
      apiFetch(`/ai-tasks/${id}/execution`, {
        method: "POST",
        body: JSON.stringify(mode === "chatgpt"
          ? { mode: "chatgpt", accountAlias: "GPT02", lifecycleStart: true }
          : { mode: "worker" }),
      }),
    onSuccess: (_data, mode) => {
      toast({ title: mode === "chatgpt" ? "Permintaan tahapan proses GPT02 dicatat di AI Core DEV" : "Permintaan eksekusi dikirim ke pelaksana AI Core DEV", description: "Pantau tanda terima akhir dan titik simpan; status bisnis tidak otomatis berarti SEDANG DIKERJAKAN." });
      void queryClient.invalidateQueries({ queryKey: ["ai-task-execution", id] });
    },
    onError: (err: Error) => {
      toast({ title: "Eksekusi gagal dimulai", description: err.message, variant: "destructive" });
    },
  });

  // ── Attachments query ──────────────────────────────────────────────────────

  const { data: attachments = [], isLoading: attachmentsLoading } = useQuery<Attachment[]>({
    queryKey: ["ai-task-attachments", id],
    queryFn: () => apiFetch(`/ai-tasks/${id}/attachments`),
  });

  // ── Customer context query ─────────────────────────────────────────────────

  const { data: customerCtx } = useQuery<{
    id: number; phone: string; name: string | null; companyName: string | null;
    frequentService: string | null; specialNotes: string | null;
    previousIntents: string | null; totalTasks: number; lastSeenAt: string | null;
  } | null>({
    queryKey: ["customer-ctx", task?.customerPhone],
    queryFn: async () => {
      if (!task?.customerPhone) return null;
      try {
        return await apiFetch(`/customers/${encodeURIComponent(task.customerPhone)}`);
      } catch { return null; }
    },
    enabled: !!task?.customerPhone,
  });

  // ── Post comment ───────────────────────────────────────────────────────────

  const commentMutation = useMutation({
    mutationFn: (text: string) =>
      apiFetch(`/ai-tasks/${id}/comments`, {
        method: "POST",
        body: JSON.stringify({ comment: text, senderName: "Agent", senderType: "agent" }),
      }),
    onSuccess: () => {
      setComment("");
      queryClient.invalidateQueries({ queryKey: ["ai-task", id] });
    },
    onError: () => toast({ title: "Gagal menambahkan catatan", variant: "destructive" }),
  });

  // ── Team members query ─────────────────────────────────────────────────────

  const { data: teamMembers = [] } = useQuery<{ id: number; name: string; role: string | null; phone: string | null }[]>({
    queryKey: ["team-members"],
    queryFn: () => apiFetch("/team"),
  });

  // ── Update status ──────────────────────────────────────────────────────────

  const statusMutation = useMutation({
    mutationFn: (status: string) =>
      apiFetch(`/ai-tasks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["ai-task", id] }),
    onError: () => toast({ title: "Gagal memperbarui status", variant: "destructive" }),
  });

  // ── Update assignee ────────────────────────────────────────────────────────

  const assigneeMutation = useMutation({
    mutationFn: (assignedTo: string | null) =>
      apiFetch(`/ai-tasks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ assignedTo: assignedTo ?? "" }),
      }),
    onSuccess: (_data, assignedTo) => {
      queryClient.invalidateQueries({ queryKey: ["ai-task", id] });
      queryClient.invalidateQueries({ queryKey: ["ai-tasks"] });
      const member = teamMembers.find((m) => m.name === assignedTo);
      if (assignedTo && member && !member.phone) {
        toast({
          title: "Penanggung Jawab diubah — WA tidak dikirim",
          description: `${assignedTo} belum memiliki nomor HP. Tambahkan di halaman Tim agar notifikasi WA bisa dikirim.`,
          variant: "destructive",
        });
      } else {
        toast({ title: "Penanggung Jawab berhasil diubah", description: assignedTo ? `Notifikasi WA dikirim ke ${assignedTo}` : undefined });
      }
    },
    onError: () => toast({ title: "Gagal mengubah penanggung jawab", variant: "destructive" }),
  });

  // ── Timeline query ─────────────────────────────────────────────────────────

  // ── WA messages linked to this task ───────────────────────────────────────
  const { data: waMessages = [], isLoading: waMessagesLoading } = useQuery<{
    id: number; from: string; senderName: string | null; senderPhone: string | null;
    body: string; messageText: string | null; messageType: string; direction: string;
    detectedIntent: string | null; attachmentUrl: string | null; createdAt: string;
  }[]>({
    queryKey: ["ai-task-wa-messages", id],
    queryFn: () => apiFetch(`/ai-tasks/${id}/messages`),
    enabled: showWaMessages,
  });

  const { data: timeline = [] } = useQuery<{ id: number; eventType: string; title: string; description: string | null; actor: string | null; actorType: string; createdAt: string }[]>({
    queryKey: ["ai-task-timeline", id],
    queryFn: () => apiFetch(`/ai-tasks/${id}/timeline`),
    enabled: showTimeline,
  });

  // ── Generate public link ───────────────────────────────────────────────────

  const generateLinkMutation = useMutation({
    mutationFn: (tokenType: "mini_task" | "customer_data") =>
      apiFetch(`/ai-tasks/${id}/generate-token`, {
        method: "POST",
        body: JSON.stringify({ tokenType, createdBy: "Admin" }),
      }),
    onSuccess: (data: { url: string }, tokenType) => {
      setGeneratedLinks((prev) => ({
        ...prev,
        [tokenType === "mini_task" ? "mini" : "customer"]: data.url,
      }));
      queryClient.invalidateQueries({ queryKey: ["ai-task-timeline", id] });
    },
    onError: () => toast({ title: "Gagal membuat tautan", variant: "destructive" }),
  });

  function copyToClipboard(text: string) {
    navigator.clipboard.writeText(text);
    toast({ title: "Tautan disalin!" });
  }

  // ── Kirim WA mutation ─────────────────────────────────────────────────────

  const sendWaMutation = useMutation({
    mutationFn: ({ message, templateName }: { message: string; templateName: string }) =>
      apiFetch(`/ai-tasks/${id}/send-wa`, {
        method: "POST",
        body: JSON.stringify({ message, templateName }),
      }),
    onSuccess: () => {
      toast({ title: "✅ Pesan WhatsApp berhasil dikirim" });
      setWaOpen(false);
      setWaMessage("");
      setWaTemplateId("konfirmasi_penerimaan");
    },
    onError: (err) => {
      toast({
        title: "❌ Gagal mengirim WA",
        description: err instanceof Error ? err.message : "Terjadi kesalahan",
        variant: "destructive",
      });
    },
  });

  // ── Kirim ke Grup WA mutation ──────────────────────────────────────────────

  const sendWaGroupMutation = useMutation({
    mutationFn: ({ groupJid, message }: { groupJid: string; message: string }) =>
      apiFetch("/whatsapp/send-group", {
        method: "POST",
        body: JSON.stringify({
          groupJid,
          message,
          taskId: task?.id,
          companyId: task?.companyId ?? "default",
        }),
      }),
    onSuccess: () => {
      toast({ title: "✅ Pesan berhasil dikirim ke Grup WA" });
      setWaGroupOpen(false);
      setWaGroupJid("");
      setWaGroupMessage("");
    },
    onError: (err) => {
      toast({
        title: "❌ Gagal kirim ke Grup WA",
        description: err instanceof Error ? err.message : "Terjadi kesalahan",
        variant: "destructive",
      });
    },
  });

  function openWaDialog() {
    if (!task) return;
    const tpl = WA_TEMPLATES.find((t) => t.id === waTemplateId) ?? WA_TEMPLATES[0];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setWaMessage(tpl.build(task as any));
    setWaOpen(true);
  }

  function handleTemplateChange(newId: string) {
    setWaTemplateId(newId);
    if (!task) return;
    const tpl = WA_TEMPLATES.find((t) => t.id === newId);
    if (tpl && newId !== "custom") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      setWaMessage(tpl.build(task as any));
    } else if (newId === "custom") {
      setWaMessage("");
    }
  }

  // ── Delete attachment ──────────────────────────────────────────────────────

  const deleteAttachmentMutation = useMutation({
    mutationFn: (attachmentId: number) =>
      apiFetch(`/ai-tasks/${id}/attachments/${attachmentId}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["ai-task-attachments", id] }),
    onError: () => toast({ title: "Gagal menghapus lampiran", variant: "destructive" }),
  });

  // ── File upload ────────────────────────────────────────────────────────────

  async function handleFileUpload(file: File) {
    setIsUploading(true);
    try {
      const { uploadURL, objectPath } = await apiFetch("/storage/uploads/request-url", {
        method: "POST",
        body: JSON.stringify({ name: file.name, size: file.size, contentType: file.type }),
      });

      await fetch(uploadURL, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      });

      await apiFetch(`/ai-tasks/${id}/attachments`, {
        method: "POST",
        body: JSON.stringify({
          fileName: file.name,
          objectPath,
          mimeType: file.type,
          fileSize: file.size,
        }),
      });

      queryClient.invalidateQueries({ queryKey: ["ai-task-attachments", id] });
      toast({ title: "Berkas berhasil diunggah" });
    } catch (err) {
      toast({ title: "Gagal mengunggah berkas", description: String(err), variant: "destructive" });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  // ─── Render ──────────────────────────────────────────────────────────────

  if (taskLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
      </div>
    );
  }

  if (!task) {
    return (
      <div className="p-6 text-center">
        <AlertCircle className="h-12 w-12 text-red-400 mx-auto mb-3" />
        <p className="text-gray-600 mb-4">Pekerjaan tidak ditemukan. Mungkin sudah dihapus atau Anda tidak memiliki akses.</p>
        <div className="flex gap-2 justify-center">
          <Link href="/ai-tasks">
            <Button variant="outline">Kembali ke Daftar Pekerjaan</Button>
          </Link>
          <Link href="/messages">
            <Button variant="outline">Kembali ke Pesan Masuk</Button>
          </Link>
        </div>
      </div>
    );
  }

  const missingDataKeys: string[] = (() => {
    try { return JSON.parse(task.missingData ?? "[]"); } catch { return []; }
  })();
  const operatorReadiness = evaluateGpt02ApprovalReadiness({
    assignmentReady: gpt02PicOptions?.assignmentReady,
    auditMatchesCurrent: gpt02PicAudit?.auditMatchesCurrent,
    executionId: gpt02Lineage?.executionId,
    coreTaskIdPresent: gpt02Lineage?.coreTaskIdPresent,
    coreCommandMatched: gpt02Lineage?.coreCommandMatched,
    bindingSchemaReady: gpt02Lineage?.bindingSchemaReady,
    diagnosticReasons: gpt02Lineage?.diagnosticReasons,
  });

  const successorRecorded = task183OwnerSigningReadiness?.ownerDecisionStatus === "successor_recorded";
  const ownerDecisionDone = successorRecorded || task183OwnerDecisionMutation.isSuccess;
  const ownerActionBlock = currentUser?.role !== "super_admin" ? "Persetujuan memerlukan sesi Super Admin." :
    task183RecoveryEvidence?.readOnly !== true || task183RecoveryEvidence.ownerApprovalGranted !== false ? "Bukti review pemulihan belum terverifikasi." :
    !task183ReviewAck?.recorded ? "Konfirmasi pembacaan bukti belum tercatat." :
    !task183RecoveryConsentStatus?.recorded ? "Niat pemulihan belum terverifikasi." :
    !task183OwnerIdentity?.eligible || !task183OwnerIdentity.googleSessionVerified || !task183OwnerIdentity.enabledOperatorLinkVerified ? "Identitas Owner pada sesi ini belum terverifikasi." :
    task183Postprep?.corePreparations !== 1 || task183Postprep.reservationCurrent || task183Postprep.status !== "NO_GO_RESERVATION_EXPIRED" ? "Status reservasi pemulihan belum memenuhi syarat." :
    task183OwnerSigningReadiness?.signingReady !== true ? "Layanan penandatanganan belum siap." : "";
  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="flex items-start gap-4">
        <Link href="/ai-tasks">
          <Button variant="outline" size="sm" className="shrink-0">
            <ArrowLeft className="h-4 w-4 mr-1" /> Kembali ke Daftar
          </Button>
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            {task.taskNumber && (
              <span className="text-xs font-mono text-gray-400">{task.taskNumber}</span>
            )}
            <Badge className={PRIORITY_COLORS[task.priority] ?? "bg-gray-100"}>
              {PRIORITY_LABELS[task.priority] ?? "Biasa"}
            </Badge>
            {task.category && (
              <Badge variant="outline" className="text-xs">{CATEGORY_LABELS[task.category] ?? task.category}</Badge>
            )}
            {task.slaStatus && (
              <SlaBadge
                slaStatus={task.slaStatus}
                overdueAt={task.overdueAt}
                completedAt={task.completedAt}
                slaHours={task.slaHours}
              />
            )}
          </div>
          <h1 className="text-xl font-semibold text-gray-900 leading-tight">{task.title}</h1>
          {task.id === 183 && (
            <div className="mt-3 space-y-1">
              <Button type="button" size="sm" variant="outline"
                data-testid="task183-explicit-owner-approval"
                disabled={ownerDecisionDone || !!ownerActionBlock || task183OwnerDecisionMutation.isPending ||
                  task183OwnerDecisionMutation.isSuccess ||
                  task183RecoveryConsentStatus?.recorded!==true ||
                  (task183OwnerSigningReadiness?.ownerDecisionStatus!=="not_recorded" &&
                   !(task183OwnerSigningReadiness?.ownerDecisionStatus==="successor_reserved" &&
                     task183OwnerSigningReadiness.successorRequestId)) ||
                  task183OwnerSigningReadiness?.signingReady!==true ||
                  task183Postprep?.status!=="NO_GO_RESERVATION_EXPIRED"}
                onClick={()=>{
                  if(window.confirm("Setujui satu keputusan Owner untuk recovery attempt #2 Pekerjaan #183? Keputusan akan dicatat ke database DEV melalui sesi Super Admin Anda. Layanan DEV akan mencoba menandatangani keputusan ini satu kali."))
                    task183OwnerDecisionMutation.mutate(task183OwnerSigningReadiness?.successorRequestId ?? null);
                }}>
                {task183OwnerDecisionMutation.isPending
                  ? "Mencatat keputusan Owner..."
                  : ownerDecisionDone
                    ? "Keputusan Owner sudah tercatat"
                    : "Setujui recovery attempt #2 (tanpa eksekusi)"}
              </Button>
              {!ownerDecisionDone && ownerActionBlock && <p role="status" className="text-sm">{ownerActionBlock}</p>}
            </div>
          )}
          {task.customerName && (
            <p className="text-sm text-gray-500 mt-0.5">
              {task.customerName}
              {task.customerPhone && ` · ${task.customerPhone}`}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Koreksi AI button */}
          <Button
            variant="outline"
            size="sm"
            className="text-orange-600 border-orange-200 hover:bg-orange-50 text-xs"
            onClick={() => setCorrectionOpen(true)}
          >
            <FlaskConical className="h-3.5 w-3.5 mr-1" />
            Perbaiki Informasi
          </Button>

          {/* Status picker */}
          <Select value={task.status} onValueChange={(v) => statusMutation.mutate(v)}>
            <SelectTrigger className="w-48">
              <SelectValue>
                <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS_COLORS[task.status] ?? "bg-gray-100 text-gray-700"}`}>
                  {AI_TASK_STATUSES[task.status] ?? task.status}
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(AI_TASK_STATUSES).map(([val, label]) => (
                <SelectItem key={val} value={val}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {showJob04 && (
        <section className="border border-blue-200 rounded-xl bg-white p-4 shadow-sm">
          <h2 className="text-base font-semibold text-gray-900">JOB-04 · Koordinasi OpenClaw</h2>
          <p className="mt-1 text-xs text-gray-500">Master #483 · Pekerjaan #194 DEV. Hanya penugasan administratif; tidak memberi izin eksekusi, lease, atau dispatch.</p>
          <p className="mt-2 text-sm">Observasi terautentikasi: {job04Observed ? "PASS · baca-saja" : job04Observation.isFetching ? "Memuat..." : "Belum terverifikasi"}</p>
          {job04Observed && <p className="text-sm">Riwayat eksekusi: {job04Observation.data?.execution?.status ?? "Tidak ada"}</p>}
          <p className="mt-2 text-sm">Koordinator: {job04Persisted ? "OpenClaw · tersimpan" : job04Assignment.isFetching ? "Memuat..." : "Belum ditetapkan"}</p>
          {job04Persisted && <p className="text-xs text-gray-500">Receipt audit: {job04Assignment.data?.receiptId}</p>}
          {job04Assignment.data?.assignmentPersisted === false && job04Observed && (
            <Button variant="outline" size="sm" className="mt-3" disabled={job04Assign.isPending}
              onClick={()=>job04Assign.mutate()}>Tetapkan Koordinator OpenClaw</Button>
          )}
          {job04Assign.isError && <p className="mt-2 text-xs text-amber-700">Penugasan belum tersimpan. Pastikan sesi Google Super Admin DEV baru dan tidak ada konflik audit.</p>}
          {job04Assignment.isError && <p className="mt-2 text-xs text-amber-700">Readback penugasan belum tersedia.</p>}
          <Button variant="outline" size="sm" className="mt-3 ml-2" disabled={job04Observation.isFetching || job04Assignment.isFetching}
            onClick={()=>{void job04Observation.refetch();void job04Assignment.refetch();}}>Periksa ulang</Button>
        </section>
      )}

      {showUji10 && (
        <section className="border border-blue-200 rounded-xl bg-white p-4 shadow-sm">
          <h2 className="text-base font-semibold text-gray-900">UJI-10 · Rekonsiliasi hasil OpenClaw</h2>
          <p className="mt-1 text-xs text-gray-500">Hasil run yang sudah selesai; bukan dispatch baru atau perubahan status bisnis.</p>
          {uji10Query.isError ? <p className="mt-2 text-sm text-amber-700">Jalur rekonsiliasi DEV belum tersedia atau autentikasi belum terverifikasi.</p> :
            uji10Query.isLoading ? <p className="mt-2 text-sm">Memuat ledger...</p> : (
            <>
              <p className="mt-2 text-sm">Ledger: {uji10Query.data?.reconciliation?.status ?? "Belum direservasi"}</p>
              <p className="text-sm">Tanda Terima Akhir (ACK): {uji10Query.data?.reconciliation?.finalAckVerified === true ? "PASS" : "Belum terverifikasi"}</p>
              {uji10Query.data?.reconciliation?.result && <p className="text-sm">Hasil: {uji10Query.data.reconciliation.result}</p>}
              {uji10Query.data?.reconciliation?.ackReceiptId && <p className="text-xs break-all">Receipt ACK: {uji10Query.data.reconciliation.ackReceiptId}</p>}
              {(!uji10Query.data?.reconciliation || uji10Query.data.reconciliation.status === "RECONCILIATION_PENDING") &&
                <Button variant="outline" size="sm" className="mt-3" disabled={uji10Reserve.isPending}
                  onClick={() => uji10Reserve.mutate()}>Siapkan binding pemulihan #195</Button>}
              {uji10Reserve.isError && <p className="mt-2 text-xs text-amber-700">Reservasi ditolak. Periksa autentikasi dan ledger.</p>}
              {uji10Reserve.data?.ledger && uji10Query.data?.reconciliation?.status === "RECONCILIATION_PENDING" &&
                <details className="mt-2 text-xs"><summary>Challenge khusus adapter sumber (DEV)</summary>
                  <pre className="whitespace-pre-wrap break-all">{JSON.stringify(uji10Reserve.data.ledger)}</pre>
                </details>}
            </>
          )}
        </section>
      )}

      <div id="penugasan-lifecycle" className="border border-blue-200 rounded-xl bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">Intake → Penugasan → Lifecycle</p>
            <h2 className="mt-1 text-base font-semibold text-gray-900">Penugasan & Tahapan Proses AI Core</h2>
            <p className="mt-1 text-xs text-gray-500">
              Kemajuan berasal dari catatan eksekusi dan peristiwa AI Core, bukan hanya status bisnis pekerjaan.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={executionFetching || gpt02PicFetching || gpt02PicAuditFetching || gpt02LineageFetching}
              onClick={() => {
                // Sync all related readbacks, not execution alone.
                void Promise.all([
                  queryClient.invalidateQueries({ queryKey: ["ai-task", id] }),
                  queryClient.invalidateQueries({ queryKey: ["ai-task-execution", id] }),
                  queryClient.invalidateQueries({ queryKey: ["gpt02-pic-options", id] }),
                  queryClient.invalidateQueries({ queryKey: ["gpt02-pic-audit", id] }),
                  queryClient.invalidateQueries({ queryKey: ["gpt02-lineage", id] }),
                ]);
              }}
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${executionFetching ? "animate-spin" : ""}`} />
              Sinkronkan
            </Button>
            {!executionData?.execution && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!executionData?.bridgeConfigured || startExecutionMutation.isPending ||
                    (currentUser?.role === "super_admin" &&
                      (gpt02PicAuditFetching || !gpt02PicAudit || gpt02PicAudit.auditPresent))}
                  onClick={() => startExecutionMutation.mutate("worker")}
                  aria-label={gpt02PicAudit?.auditPresent
                    ? "Run Worker dinonaktifkan: task memiliki audit PIC GPT02; jalur GPT01 fallback tidak diizinkan"
                    : "Run Worker"}
                >
                  {startExecutionMutation.isPending ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Send className="h-3.5 w-3.5 mr-1" />}
                  Jalankan Pelaksana
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="opacity-60 cursor-not-allowed"
                  disabled={true}
                  aria-label="Lifecycle GPT02 DEV belum aktif karena bukti sebelum pengiriman belum lengkap (tahapan proses GPT02 belum dapat dimulai)"
                >
                  {startExecutionMutation.isPending ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Brain className="h-3.5 w-3.5 mr-1" />}
                  Mulai Lifecycle GPT02 (belum diaktifkan)
                </Button>
                <span className="sr-only">Tahapan proses GPT02 belum dapat dimulai karena bukti dan otorisasi belum lengkap.</span>
              </>
            )}
          </div>
        </div>
        {!executionData?.execution && gpt02PicAudit?.auditPresent && (
          <p role="status" className="mt-2 text-xs text-amber-700">
            Run Worker dikunci untuk task dengan audit PIC GPT02. Jalur GPT01 tidak boleh menggantikan lifecycle GPT02 yang memerlukan otorisasi dan bukti sebelum dispatch.
          </p>
        )}
        {!executionData?.execution && (
          <p role="status" className="mt-2 text-xs text-amber-700">
            Mode lifecycle GPT02 DEV belum dapat dijalankan: Pekerjaan Inti, persetujuan bertanda tangan, pengikatan percobaan, nonce dan pengaman lease harus terbukti sebelum pengiriman. Hasil uji teks lama tidak diulang.
          </p>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 md:grid-cols-3">
          <div>
            <Label className="text-xs text-slate-600">Penanggung jawab (PIC (Penanggung Jawab))</Label>
            {currentUser?.role === "super_admin" ? (
              <>
                <Select
                  value={gpt02PicOptions?.selectedMemberId ? String(gpt02PicOptions.selectedMemberId) : "__none__"}
                  onValueChange={(value) => {
                    const memberId = Number(value);
                    if (Number.isSafeInteger(memberId) && memberId > 0) {
                      const reviewId=recoveryReview?.humanTask?.id;
                      if (executionData?.execution?.status?.toLowerCase()==="failed" &&
                          recoveryReview?.humanTask?.status==="accepted" &&
                          typeof reviewId==="number" && Number.isSafeInteger(reviewId)) {
                        if (window.confirm("Konfirmasi anggota tim ID " + memberId +
                            " sebagai PIC pada review gagal ini? Hanya pencatatan dan audit PIC. Tidak ada persetujuan operator, restart, atau pengiriman command.")) {
                          gpt02RecoveryPicMutation.mutate({memberId,reviewId});
                        }
                      } else gpt02AssignPicMutation.mutate(memberId);
                    }
                  }}
                  disabled={gpt02PicFetching || !!gpt02PicError || gpt02AssignPicMutation.isPending ||
                    gpt02RecoveryPicMutation.isPending ||
                    (Boolean(executionData?.execution) &&
                      !(executionData?.execution?.status?.toLowerCase()==="failed" &&
                        recoveryReview?.humanTask?.status==="accepted" &&
                        !gpt02PicOptions?.assignmentReady)) ||
                    ["completed","cancelled"].includes(task.status)}>
                  <SelectTrigger className="mt-1 bg-white"><SelectValue placeholder="Pilih penanggung jawab aktif" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__" disabled>Belum terverifikasi</SelectItem>
                    {(gpt02PicOptions?.members ?? []).map(member =>
                      <SelectItem key={member.id} value={String(member.id)}>{member.name} (ID {member.id})</SelectItem>)}
                  </SelectContent>
                </Select>
                {executionData?.execution?.status?.toLowerCase()==="failed" &&
                  recoveryReview?.humanTask?.status==="accepted" &&
                  !gpt02PicOptions?.assignmentReady && (
                  <p role="status" className="mt-1 text-xs text-amber-700">
                    Konfirmasi PIC untuk Human Review yang diterima. Ini hanya menautkan ID anggota dan audit;
                    Job lama tetap FAILED dan penerbitan attempt baru tetap terkunci.
                  </p>
                )}
                {gpt02PicError && <p role="alert" className="mt-1 text-xs text-red-700">Daftar PIC tidak tersedia. Periksa akses Super Admin DEV.</p>}
                {gpt02PicOptions?.choicesTruncated && <p className="mt-1 text-xs text-amber-700">Daftar dibatasi 100 anggota; pilihan lain memerlukan pemeriksaan admin.</p>}
                <p className="mt-1 text-xs text-slate-600">
                  {gpt02PicOptions?.assignmentReady ? "PIC aktif terhubung berdasarkan ID." :
                    "PIC belum diverifikasi berdasarkan ID dan perusahaan."}
                </p>
                <p role="status" className="mt-1 text-xs text-slate-600">
                  {gpt02PicAuditFetching ? "Memeriksa catatan audit PIC..." :
                    gpt02PicAuditError ? "Audit PIC tidak tersedia; lifecycle GPT02 ditahan." :
                    gpt02PicAudit?.auditMatchesCurrent ?
                      `Audit PIC cocok — ${gpt02PicAudit.actorName ?? "Super Admin"} (${gpt02PicAudit.assignedAt ? new Date(gpt02PicAudit.assignedAt).toLocaleString("id-ID") : "waktu tidak tersedia"}).` :
                      "Belum ada audit PIC yang cocok dengan penugasan saat ini."}
                </p>
              </>
            ) : (
              <div className="mt-1 rounded-md border bg-white p-2 text-sm">
                {task.assignedTo ?? "Belum ditetapkan"} — penugasan GPT02 oleh Super Admin
              </div>
            )}
          </div>
          <div>
            <Label className="text-xs text-slate-600">Pelaksana utama</Label>
            <div className="mt-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-900">GPT02 — AI Core DEV</div>
            <p className="mt-1 text-xs text-slate-500">Ketersediaan/ACK harus dibuktikan melalui execution ledger.</p>
          </div>
          <div>
            <Label className="text-xs text-slate-600">Tahapan proses</Label>
            <div className="mt-1 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800">
              {executionData?.execution
                ? executionData.execution.status === "prepared"
                  ? "Status: prepared — reservasi tercatat, bukan bukti worker berjalan (status disiapkan; pelaksana belum berjalan)"
                  : `Eksekusi: ${executionData.execution.status}`
                : gpt02PicOptions?.assignmentReady
                  ? "PIC terhubung; izin runtime belum terverifikasi" : "Menunggu verifikasi PIC"}
            </div>
            <p className="mt-1 text-xs text-slate-500">Tidak mengubah status bisnis sebelum bukti worker tersedia.</p>
          </div>
        </div>
        {!gpt02PicOptions?.assignmentReady && <p role="status" className="mt-2 text-xs text-amber-700">Tentukan PIC aktif berdasarkan ID melalui Super Admin DEV. Nama saja tidak mengizinkan lifecycle GPT02.</p>}
        {gpt02PicOptions?.assignmentReady && !gpt02PicAudit?.auditMatchesCurrent && <p role="status" className="mt-2 text-xs text-amber-700">Audit PIC belum cocok. Tidak mengizinkan lifecycle GPT02 sampai bukti penugasan dapat dibaca kembali.</p>}
        {currentUser?.role === "super_admin" &&
          gpt02PicAudit?.auditMatchesCurrent && !executionData?.execution &&
          /^AI Core bridge command [a-f0-9]{8}$/i.test(task.title) && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-white p-3 space-y-2">
            <p className="text-xs text-amber-800">
              Instruksi Task ini masih menunjuk ke command historis, bukan pekerjaan GPT02 baru.
              Perbaikan aman hanya mengubah judul dan instruksi Task yang sama dengan audit;
              tidak mengirim job atau membuka Run Worker.
            </p>
            <Button type="button" variant="outline" size="sm"
              disabled={gpt02RepairInstructionMutation.isPending}
              onClick={() => {
                if (window.confirm(`Ganti referensi command lama pada Pekerjaan #${task.id} menjadi instruksi uji GPT02 DEV baru? Tidak ada dispatch atau persetujuan worker.`))
                  gpt02RepairInstructionMutation.mutate();
              }}>
              {gpt02RepairInstructionMutation.isPending ? "Mencatat koreksi..." :
                "Perbaiki instruksi Task ini (tanpa dispatch)"}
            </Button>
          </div>
        )}
        {task.id===200 && currentUser?.role==="super_admin" && (
          <section data-testid="task200-owner-decision-entry" className="mt-3 rounded-lg border border-slate-200 bg-white p-3 space-y-2">
            <h3 className="text-sm font-semibold">Keputusan Owner Task #200</h3>
            <p className="text-xs text-slate-600">Buka pratinjau fakta database dan hash snapshot. Ini bukan persetujuan atau izin preparation.</p>
            <Link href="/gpt02-task200-owner-decision"><Button type="button" variant="outline" size="sm">Tinjau fakta &amp; hash Task #200</Button></Link>
          </section>
        )}
        {currentUser?.role === "super_admin" && gpt02PicAudit?.auditPresent && (
          <section data-testid="gpt02-preparation-readiness"
            className="mt-3 rounded-lg border border-slate-200 bg-white p-3 space-y-2">
            <h3 className="text-xs font-semibold text-slate-900">Persiapan Pekerjaan Inti GPT02 — DEV saja</h3>
            <p role="status" className="text-xs text-slate-700">
              {gpt02PreparationReadinessFetching ? "Memeriksa kesiapan persiapan..." :
                gpt02PreparationReadinessError || !gpt02PreparationReadiness ?
                  "Status persiapan tidak tersedia; tindakan tetap ditahan." :
                gpt02PreparationReadiness.reason==="EXISTING_EXECUTION_REQUIRES_INDEPENDENT_REVIEW" ?
                  "Sudah ada reservasi eksekusi untuk Task ini. Persiapan ulang ditahan agar tidak menggandakan command. Perlu review independen terhadap bukti Hub/Core dan masa berlaku sebelum ada tindakan lanjutan; status prepared bukan izin dispatch." :
                gpt02PreparationReadiness.reason==="FRESH_TASK_INSTRUCTION_REQUIRED" ?
                  gpt02PreparationReadiness.task200FormatRepairAvailable ?
                    "Instruksi Task #200 lengkap, tetapi format baris baru tidak diterima. Gunakan koreksi format ber-audit di bawah." :
                    gpt02PreparationReadiness.historicalRepairAvailable ?
                      "Instruksi masih berupa referensi lama. Gunakan koreksi ber-audit di atas terlebih dahulu." :
                      "Instruksi belum memenuhi format atau batasan persiapan. Tidak ada koreksi otomatis yang terverifikasi." :
                gpt02PreparationReadiness.reason==="GPT02_PREPARER_LOGIN_LOCKED" ?
                  task.id===183 && gpt02PreparationReadiness.preparationEligible && gpt02PreparationReadiness.featureEnabled ?
                    "Siap meminta preparation satu kali. Server akan membuka akses terbatas, memproses permintaan, lalu mengunci kembali tanpa dispatch." :
                    "Akun preparer khusus masih NOLOGIN; belum boleh membuat Pekerjaan Inti." :
                gpt02PreparationReadiness.reason==="GPT02_PREPARER_PASSWORD_VERIFIER_MISSING" ?
                  "Autentikasi akun preparer belum tersedia; diperlukan kredensial khusus yang terverifikasi." :
                gpt02PreparationReadiness.reason==="GPT02_PREPARER_INDEPENDENT_AUTH_NOT_VERIFIED" ?
                  "Autentikasi TLS dan izin akun preparer belum terverifikasi. Persiapan tetap dikunci." :
                gpt02PreparationReadiness.reason==="GPT02_CORE_PREPARATION_NOT_ENABLED" ?
                  "Instruksi sudah memenuhi pemeriksaan, tetapi layanan persiapan khusus DEV belum diaktifkan." :
                gpt02PreparationReadiness.reason==="GPT02_FRESH_GOOGLE_OPERATOR_REQUIRED" ?
                  "Layanan persiapan sudah siap. Masuk kembali dengan Google untuk menyiapkan task ini." :
                gpt02PreparationReadiness.reason==="READY_FOR_PREPARATION_ONLY" ?
                  "Siap mengajukan persiapan saja; belum memiliki izin menjalankan worker." :
                  `Persiapan belum memenuhi syarat: ${gpt02PreparationReadiness.reason}`}
            </p>
            {task.id===200 && gpt02PicAudit?.auditMatchesCurrent &&
              !executionData?.execution && gpt02PreparationReadiness?.task200FormatRepairAvailable===true && (
              <Button type="button" variant="outline" size="sm"
                disabled={gpt02Task200FormatRepairMutation.isPending || gpt02PreparationReadinessFetching}
                onClick={() => {
                  if (window.confirm("Ganti hanya baris baru pada instruksi Task #200 menjadi spasi? Isi, judul, PIC dan batasan DEV/PCHP tetap sama. Tidak ada dispatch atau persetujuan."))
                    gpt02Task200FormatRepairMutation.mutate();
                }}>
                {gpt02Task200FormatRepairMutation.isPending ? "Mencatat koreksi..." : "Koreksi format instruksi #200 (tanpa dispatch)"}
              </Button>
            )}
            {task.id===183 && task183Postprep?.corePreparations===1 && (
              <div data-testid="task183-reservation-release-gate" role="status"
                className="rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                <p className="font-semibold">{task183Postprep.reservationCurrent
                  ? "Reservasi GPT02 tercatat — belum ada izin dispatch"
                  : "Reservasi GPT02 sudah kedaluwarsa — eksekusi tetap ditolak"}</p>
                <p>{task183Postprep.reservationExpiryUtc
                  ? "Batas berlaku: " + new Date(task183Postprep.reservationExpiryUtc).toLocaleString("id-ID",{timeZone:"Asia/Jakarta",hour12:false}) + " WIB."
                  : "Waktu berlaku belum dapat diverifikasi."}</p>
                <p>Persiapan Pekerjaan Inti: {task183Postprep.corePreparations}; Pekerjaan Hub: {task183Postprep.hubJobs};
                  perintah resmi: {task183Postprep.officialCommandCount};
                  approval sah: {task183Postprep.validApprovalCount};
                  binding attempt: {task183Postprep.verifiedBindings}.</p>
                <p>Keputusan: {task183Postprep.status}. Tidak mengulang preparation otomatis.</p>
                {!task183Postprep.reservationCurrent &&
                  task183Postprep.status==="NO_GO_RESERVATION_EXPIRED" && (
                  <div className="pt-2 space-y-1">
                    <Button type="button" size="sm" variant="outline"
                      disabled={task183RecoveryReviewMutation.isPending ||
                        task183RecoveryReviewStatus?.requested!==false}
                      onClick={()=>{
                        if (window.confirm("Ajukan satu permintaan review pemulihan Pekerjaan #183 ke antrean DEV? Ini BUKAN persetujuan Owner dan tidak membuat command atau menjalankan GPT02."))
                          task183RecoveryReviewMutation.mutate();
                      }}>
                      {task183RecoveryReviewMutation.isPending
                        ? "Mencatat permintaan review..."
                        : task183RecoveryReviewStatus?.requested
                          ? "Review pemulihan sudah diajukan"
                          : task183RecoveryReviewStatus?.requested===false
                            ? "Ajukan review pemulihan (tanpa eksekusi)"
                            : "Memeriksa antrean review..."}
                    </Button>
                    <p>Permintaan review hanya untuk verifikasi Owner berikutnya.
                      Tidak mengaktifkan signer, membuat attempt, atau mengirim worker.</p>
                    {task183RecoveryReviewStatus?.requested && (
                      <p role="status">Status permintaan: {task183RecoveryReviewStatus.status}.
                        Ini bukan approval.</p>
                    )}
                    {task183RecoveryEvidence?.readOnly === true &&
                      task183RecoveryEvidence.ownerApprovalGranted === false && (
                      <div data-testid="task183-review-evidence"
                        className="mt-2 rounded border border-slate-300 p-2 space-y-1">
                        <p className="font-semibold">Bukti review pemulihan — baca-saja</p>
                        <p>ID permintaan: <code>{task183RecoveryEvidence.evidence.requestId}</code></p>
                        <p>Pekerjaan Inti: <code>{task183RecoveryEvidence.evidence.coreTaskId}</code></p>
                        <p>Pekerjaan Hub: <code>{task183RecoveryEvidence.evidence.hubExecutionId}</code></p>
                        <p>Percobaan awal: <code>{task183RecoveryEvidence.evidence.originalAttemptId}</code></p>
                        <p>SHA-256 bukti: <code>{task183RecoveryEvidence.evidenceSha256}</code></p>
                        <p>Tidak ada persetujuan Owner, nonce yang dikonsumsi,
                          command baru, atau izin dispatch.</p>
                        {task183ReviewAck?.recorded ? (
                          <div className="space-y-2">
                            <p role="status">Bukti telah dibaca oleh Super Admin — belum menjadi izin menjalankan GPT02.</p>
                            {task183RecoveryConsentStatus?.recorded === true ? (
                              <div className="space-y-1">
                                <p role="status">Niat pemulihan Super Admin telah tercatat.
                                  Menunggu penerbitan izin oleh pihak independen; belum ada command atau dispatch.</p>
                                {task183OwnerIdentity?.eligible===true &&
                                  task183OwnerIdentity.googleSessionVerified===true &&
                                  task183OwnerIdentity.enabledOperatorLinkVerified===true ? (
                                  <div className="space-y-2">
                                    <p role="status">Identitas Super Admin dan pemetaan Owner GPT02 terverifikasi.
                                      {ownerDecisionDone ? "Keputusan Owner sudah tercatat." : "Keputusan final memerlukan tindakan Anda secara eksplisit."}</p>

                                    {task183OwnerSigningReadiness?.ownerDecisionStatus==="successor_reserved" && (
                                      <p role="status">Permintaan pengganti sudah tersedia. Persetujuan menunggu kesiapan jalur penandatanganan untuk permintaan ini.</p>
                                    )}
                                    {task183OwnerSigningReadiness?.ownerDecisionStatus==="expired" && (
                                      <p role="status">Keputusan Owner sudah tercatat dan kedaluwarsa. Pemulihan memerlukan jalur keputusan pengganti.</p>
                                    )}
                                    {!ownerDecisionDone && task183OwnerSigningReadiness?.signingReady!==true && (
                                      <p role="status" data-testid="task183-signer-not-ready">
                                        Persetujuan final dikunci sampai broker receipt dan
                                        signer DEV aktif dan terverifikasi. Keputusan Owner
                                        hanya berlaku 120 detik; jangan mencatat persetujuan
                                        sebelum jalur penandatanganan siap.
                                      </p>
                                    )}
                                    <p>Issuer dan dispatch tetap terkunci sampai verifikasi terpisah.</p>
                                  </div>
                                ) : task183OwnerIdentityError ? (
                                  <p role="alert">Pemetaan Owner pada sesi aktif belum terverifikasi; persetujuan tetap ditahan.</p>
                                ) : (
                                  <p>Memeriksa identitas Owner terhadap persetujuan DEV...</p>
                                )}
                              </div>
                            ) : (
                              <Button type="button" size="sm" variant="outline"
                                disabled={task183RecoveryConsentMutation.isPending ||
                                  task183RecoveryConsentStatus?.recorded!==false ||
                                  !task183RecoveryEvidence?.evidenceSha256 ||
                                  task183Postprep?.status!=="NO_GO_RESERVATION_EXPIRED"}
                                onClick={()=>{
                                  if (window.confirm("Setujui pencatatan niat pemulihan Pekerjaan #183 dari sesi Super Admin Anda? Ini memakai nonce sekali pakai, tetapi BUKAN tanda tangan Owner Ed25519, tidak menerbitkan attempt/command, dan tidak menjalankan GPT02."))
                                    task183RecoveryConsentMutation.mutate(task183RecoveryEvidence.evidenceSha256);
                                }}>
                                {task183RecoveryConsentMutation.isPending
                                  ? "Memverifikasi nonce satu kali..."
                                  : "Catat niat pemulihan Super Admin (tanpa eksekusi)"}
                              </Button>
                            )}
                          </div>
                        ) : (
                          <Button type="button" size="sm" variant="outline"
                            disabled={task183ReviewAckMutation.isPending ||
                              !task183RecoveryEvidence.evidenceSha256 ||
                              task183Postprep?.status!=="NO_GO_RESERVATION_EXPIRED"}
                            onClick={()=>{
                              if (window.confirm("Konfirmasi bahwa Anda sudah meninjau bukti Pekerjaan #183 ini? Tindakan hanya mencatat pembacaan hash bukti. Ini BUKAN persetujuan Owner atau izin eksekusi."))
                                task183ReviewAckMutation.mutate(task183RecoveryEvidence.evidenceSha256);
                            }}>
                            {task183ReviewAckMutation.isPending
                              ? "Mencatat pembacaan bukti..."
                              : "Saya sudah meninjau bukti (tanpa persetujuan)"}
                          </Button>
                        )}
                      </div>
                    )}
                    {task183RecoveryReviewStatus?.requested &&
                      task183RecoveryEvidenceError && (
                      <p role="alert">Bukti review tidak dapat diverifikasi; tindakan lanjutan tetap ditahan.</p>
                    )}
                  </div>
                )}
              </div>
            )}
            {task.id===183 && task183PostprepError && (
              <p role="alert" className="text-xs text-amber-800">
                Bukti reservasi belum dapat dibaca; eksekusi tetap ditahan.
              </p>
            )}
            <Button type="button" variant="outline" size="sm"
              disabled={!(gpt02PreparationReadiness?.canRequestPreparation ||
                (task.id===183 && gpt02PreparationReadiness?.preparationEligible===true &&
                  gpt02PreparationReadiness?.featureEnabled===true &&
                  gpt02PreparationReadiness?.reason==="GPT02_PREPARER_LOGIN_LOCKED")) ||
                gpt02PrepareOnlyMutation.isPending || gpt02PreparationReadinessFetching ||
                Boolean(executionData?.execution)}
              onClick={() => {
                if (window.confirm(`Siapkan hanya Core PENDING dan Hub prepared untuk Pekerjaan #${task.id}? Tidak ada approval, worker atau command yang dikirim.`))
                  gpt02PrepareOnlyMutation.mutate();
              }}>
              {gpt02PrepareOnlyMutation.isPending ? "Menyiapkan Pekerjaan Inti..." :
                "Siapkan Core Task (tanpa dispatch) — Siapkan Pekerjaan Inti"}
            </Button>
            <p className="text-xs text-amber-800">
              Preparation bukan persetujuan operator. Run Worker tetap terkunci sampai
              signed approval, nonce, binding dan issuer lease terverifikasi.
            </p>
          </section>
        )}
        {currentUser?.role === "super_admin" && (
          <section data-testid="gpt02-operator-readiness" aria-label="Kesiapan persetujuan operator GPT02"
            className="mt-3 rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-900">Kesiapan persetujuan operator GPT02 — baca-saja</h3>
              <span className="font-semibold text-amber-800">NO-GO · belum ada izin dispatch</span>
            </div>
            <p className="text-slate-600">
              Status di bawah berasal dari bukti penanggung jawab dan keterkaitan data pada AI Task.
              Layanan penandatangan aktif bukan bukti persetujuan untuk setiap perintah. Pemeriksaan ini tidak menerbitkan persetujuan.
            </p>
            <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-live="polite">
              {operatorReadiness.steps.map((step) => (
                <li key={step.id} className="rounded-md border border-slate-200 p-2">
                  <p className="font-medium text-slate-800">{step.label}</p>
                  <p className={step.state === "verified" ? "text-emerald-700" : "text-amber-800"}>
                    {step.state === "verified" ? "Bukti tersedia" :
                     step.state === "missing" ? "Belum lengkap" : "Belum dapat diverifikasi di UI"}
                  </p>
                  <p className="text-slate-600">{step.detail}</p>
                </li>
              ))}
            </ol>
            <Button type="button" variant="outline" size="sm" disabled={true}
              aria-label="Persetujuan operator GPT02 belum diaktifkan; perlu otorisasi bertanda tangan dan pihak independen">
              Persetujuan operator (belum diaktifkan)
            </Button>
            <p role="status" className="text-amber-800">
              Penyiapan permintaan resmi memerlukan bukti Hub/Core yang terikat pada percobaan,
              otentikasi Super Admin dan issuer yang sah. Jangan memasukkan private key atau token ke halaman ini.
              Tidak ada command, nonce, atau lease yang diterbitkan dari panel ini.
            </p>
          </section>
        )}
        {currentUser?.role==="super_admin" && (
          <div className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900">Diagnostik lineage GPT02 — baca-saja</span>
              <Button variant="outline" size="sm"
                disabled={googleSessionReadinessFetching}
                onClick={()=>{void refreshGoogleSessionReadiness();}}>
                Periksa bukti sesi Google
              </Button>
              <Button variant="outline" size="sm" onClick={()=>{void refreshGpt02Lineage();}}
                disabled={gpt02LineageFetching}>Periksa ulang bukti</Button>
            </div>
            <div data-testid="gpt02-google-session-readiness" role="status"
              className="rounded border border-slate-200 p-2 space-y-1 text-slate-700">
              <strong>Bukti identitas Google untuk tindakan GPT02</strong>
              <p>{googleSessionReadinessFetching && !googleSessionReadiness ? "Memeriksa sesi..." :
                googleSessionReadiness?.googleProofFresh === true
                  ? "Bukti Google pada sesi aplikasi masih berlaku untuk pemeriksaan identitas."
                  : "Bukti Google baru belum terverifikasi pada sesi aplikasi. Akses baca-saja tetap tersedia."}</p>
              {googleSessionReadiness?.googleProofStatus==="SIGNED_SESSION_GOOGLE_CLAIMS_ABSENT" &&
                <p data-testid="gpt02-google-proof-missing">Sesi aplikasi belum memiliki klaim bukti Google (bukti masuk melalui Google). Periksa balasan ke AI Task; masuk ke Google saja belum membuktikan sesi aplikasi.</p>}
              {googleSessionReadiness?.googleProofStatus==="SIGNED_SESSION_GOOGLE_PROOF_EXPIRED" &&
                <p data-testid="gpt02-google-proof-expired">Klaim Google pada sesi aplikasi ada, tetapi sudah melewati batas 10 menit. Login baru diperlukan hanya ketika hendak menugaskan PIC.</p>}
              {googleSessionReadiness?.googleProofStatus==="SIGNED_SESSION_GOOGLE_PROOF_INVALID" &&
                <p data-testid="gpt02-google-proof-invalid">Bukti sesi Google tidak konsisten. Perubahan PIC tetap ditolak.</p>}
              {googleSessionReadiness?.googleProofStatus==="DEV_SESSION_GUARD_CONFIGURATION_UNAVAILABLE" &&
                <p data-testid="gpt02-google-proof-config-block">Pengaman autentikasi DEV belum siap; semua tindakan GPT02 tetap ditahan.</p>}
              {googleSessionReadinessError && <p>Verifikasi sesi tidak tersedia — izin perubahan tetap ditolak.</p>}
              <p>Hasil ini bukan persetujuan operator, penerbitan lease, atau izin menjalankan Task.</p>
            </div>
            {gpt02LineageError && <p role="alert" className="text-red-700">
              Pemeriksaan tidak tersedia. Status BELUM BOLEH DILANJUTKAN tetap berlaku.
            </p>}
            {gpt02Lineage && (
              <div role="status" className="space-y-1 text-slate-700">
                <p>Pekerjaan #{gpt02Lineage.taskId} · Eksekusi: {gpt02Lineage.executionStatus ?? "Belum ada"} · AI Core: {gpt02Lineage.coreStatus ?? "Belum terhubung"}</p>
                <p className="break-all">Percobaan: {gpt02Lineage.executionId ?? "Belum ada"}</p>
                <p className="break-all">Command: {gpt02Lineage.commandId ?? "Belum ada"}</p>
                <p>Perintah Core cocok: {gpt02Lineage.coreCommandMatched ? "Ya" : "Tidak"} · Pekerjaan Inti ID: {gpt02Lineage.coreTaskIdPresent ? "Ada" : "Belum ada"}</p>
                <p>Pengikatan data sistem: {gpt02Lineage.bindingSchemaReady ? "Ada" : "Belum tersedia"} · Pengesahan: {gpt02Lineage.attestationVerified ? "Tercatat" : "Belum"} · Tanda Terima Akhir (ACK): {gpt02Lineage.finalAckVerified ? "Tercatat" : "Belum"}</p>
                <p className="font-medium">Hasil eksekusi: {gpt02Lineage.executionOutcome?.verified === true ? "Selesai — respons native dan ACK akhir cocok dengan command ini." : "Bukti lengkap hasil eksekusi belum terverifikasi."}</p>
                {gpt02Lineage.executionOutcome?.route === "direct_chatgpt_command" && !gpt02Lineage.coreTaskIdPresent && <p>Jalur uji ini membuat perintah ChatGPT langsung, bukan Core coding task (pekerjaan pengodean Core). Pencatatan tahapan proses tetap belum lengkap.</p>}
                <p className="font-medium text-amber-800">Pencatatan tahapan proses (Pencatatan lifecycle — NO-GO: BELUM BOLEH DILANJUTKAN). Ini bukan persetujuan operator atau izin resume (melanjutkan kembali): {gpt02Lineage.diagnosticReasons.length ? gpt02Lineage.diagnosticReasons.join(", ") : "Verifikasi native independen tetap diperlukan"}</p>
                {gpt02PicOptions?.assignmentReady && gpt02PicAudit?.auditMatchesCurrent &&
                  gpt02Lineage.diagnosticReasons.includes("PIC_ID_NOT_BOUND") && (
                    <p className="text-amber-800">Penanggung jawab telah diverifikasi pada pekerjaan ini, tetapi keterkaitannya dengan percobaan eksekusi/Core belum dapat dibuktikan. Kode PIC_ID_NOT_BOUND pada hasil pemeriksaan tidak membatalkan penugasan yang sudah diaudit.</p>
                  )}
                <p>Hasil eksekusi dan kelengkapan tahapan proses dinilai terpisah. Pemeriksaan ini bukan persetujuan operator, izin resume (melanjutkan kembali), atau penutupan pekerjaan; tidak memberi izin menjalankan ulang.</p>
              </div>
            )}
          </div>
        )}
        {!executionData?.bridgeConfigured && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            AI Core DEV bridge belum dikonfigurasi pada runtime AI Task.
          </div>
        )}

        {executionData?.execution && (
          <div className="mt-3 rounded-lg border border-slate-200 p-3 text-xs">
            <Button variant="default" size="sm" disabled={reconciliationFetching}
              className="bg-blue-700 text-white hover:bg-blue-800 disabled:bg-blue-300 disabled:text-white font-semibold shadow-sm"
              onClick={() => { setReconciliationRequested(true); if (reconciliationRequested) void checkReconciliation(); }}>
              {reconciliationFetching ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <Shield className="mr-2 h-3.5 w-3.5" />}
              Periksa Rekonsiliasi GPT02 (baca-saja)
            </Button>
            {reconciliationError && <p role="alert" className="mt-2 text-red-700">Tidak dapat membaca rekonsiliasi: {String(reconciliationError)}</p>}
            {reconciliation && <div className="mt-3 space-y-2 rounded-lg border border-slate-300 bg-white p-3 text-sm font-medium text-slate-900" aria-live="polite">
              <p>Status pekerjaan: {reconciliation.status}; kecocokan unik: {reconciliation.uniqueCommandMatch ? "Ya" : "Tidak"}; jumlah padanan: {reconciliation.matchCount}</p>
              <p className="break-all font-mono text-slate-900">ID Perintah: {reconciliation.commandId ?? "Belum terkonfirmasi"}</p>
              <p>Balasan Sistem: {reconciliation.callbackVerified ? "Verified" : "Belum"} · Pengesahan: {reconciliation.attestationVerified ? "Verified" : "Belum"} · Tanda Terima Akhir (ACK): {reconciliation.finalAckVerified ? "Verified" : "Belum"}</p>
              <p>Arsip: {reconciliation.independentReviewRequired ? "Tidak diperiksa (belum ada perintah)" : reconciliation.archiveAvailable ? "Tersedia" : "Tidak tersedia"} · Pengiriman tugas otomatis: Tidak · Perubahan status: Tidak</p>
              {reconciliation.independentReviewRequired && (
                <div data-testid="gpt02-prepared-independent-review" role="alert"
                  className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-1">
                  <strong>Review independen wajib (pemeriksaan independen wajib) — pendaftaran lama tidak boleh dijalankan atau disiapkan ulang.</strong>
                  <p>Preparation: {reconciliation.preparationExpired ? "Kedaluwarsa" : "Masa berlaku atau bukti belum selesai diperiksa"} · Pekerjaan Inti: {reconciliation.coreStatus ?? "Belum terbukti"} · Bukti konsisten: {reconciliation.evidenceComplete ? "Ya (reservasi saja)" : "Belum"}</p>
                  <p>Kode pemeriksaan: {reconciliation.reviewReason ?? "BUKTI_BELUM_TERSEDIA"}</p>
                  <p>Pemeriksaan ini hanya membaca data. Tidak memberikan approval, resume, dispatch, maupun izin membuat command baru.</p>
                  {reconciliation.recoveryDecision?.technicalEvidenceReviewed === true ? (
                    <div data-testid="gpt02-immutable-recovery-decision"
                      className="rounded border border-slate-300 bg-white p-2 space-y-1">
                      <strong>Audit teknis otomatis selesai — tidak perlu persetujuan admin kedua.</strong>
                      <p>Reservation historis tetap disimpan dan tidak dapat diulang pada Task ID yang sama.</p>
                      {reconciliation.recoveryDecision.linkedTaskCount === 1 &&
                       reconciliation.recoveryDecision.linkedTaskId != null ? (
                        <div
                          data-testid="gpt02-existing-linked-dev-task"
                          data-compatibility-contract="Task DEV E2E baru yang tertaut audit; Belum ada Task baru dibuat oleh pemeriksaan ini; Status eksekusi sekarang tetap NO-GO; Task DEV E2E pengganti sudah tercatat; jangan buat Task pengganti kedua; Buka Task pengganti"
                          className="space-y-1">
                          <p>Task DEV E2E pengganti sudah tercatat (pekerjaan uji menyeluruh DEV) — jangan buat Task pengganti kedua (pekerjaan pengganti kedua).</p>
                          <p>Pekerjaan #{reconciliation.recoveryDecision.linkedTaskId}
                            {reconciliation.recoveryDecision.linkedTaskNumber ?
                              ` (${reconciliation.recoveryDecision.linkedTaskNumber})` : ""}
                            · Status {reconciliation.recoveryDecision.linkedTaskStatus ?? "Belum diperiksa"}
                            · PIC {reconciliation.recoveryDecision.linkedTaskPicAssigned ? "Sudah ditugaskan" : "Belum ditugaskan"}</p>
                          <Link href={`/ai-tasks/${reconciliation.recoveryDecision.linkedTaskId}`}
                            className="font-semibold underline text-blue-700">
                            Buka Task pengganti #{reconciliation.recoveryDecision.linkedTaskId}
                          </Link>
                          <p>Berikutnya: penugasan PIC melalui sesi Google Super Admin yang masih berlaku.
                            Tidak ada approval, issuer lease, atau dispatch dari pemeriksaan ini.</p>
                        </div>
                      ) : (reconciliation.recoveryDecision.linkedTaskCount ?? 0) >= 2 ? (
                        <p data-testid="gpt02-duplicate-linked-task-hold">
                          HOLD — terdapat lebih dari satu Task pengganti yang mengaku tertaut.
                          Audit duplikasi sebelum melakukan tindakan berikutnya.
                        </p>
                      ) : (
                        <p>Langkah berikutnya: buat Task DEV E2E baru yang tertaut audit (pekerjaan uji menyeluruh DEV) ke Pekerjaan #{reconciliation.recoveryDecision.oldTaskId ?? id}.
                          Belum ada Task baru dibuat oleh pemeriksaan ini.</p>
                      )}
                      <p>Untuk eksekusi nantinya tetap perlu satu persetujuan Owner/Super Admin
                        yang sah serta pembuktian penerbit izin teknis dan persetujuan yang terikat pada perintah.
                        Status eksekusi sekarang tetap NO-GO (BELUM BOLEH DILANJUTKAN).</p>
                    </div>
                  ) : (
                    <p data-testid="gpt02-immutable-recovery-hold">
                      Audit teknis pemulihan belum lengkap (arsip, trigger, atau lineage tidak cocok).
                      Jangan buat pendaftaran pengganti sebelum bukti diverifikasi.
                    </p>
                  )}
                </div>
              )}
            </div>}
          </div>
        )}

        {executionData?.execution ? (
          <div className="mt-4 space-y-4">
            {executionData.execution.status.toLowerCase() === "failed" && (
              <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
                <strong>Tahapan Proses GPT02 gagal — pekerjaan belum selesai.</strong>
                <p className="mt-1">{executionData.execution.errorMessage || "Belum ada respons pelaksana yang terverifikasi."}</p>
                <p className="mt-1 text-xs">Jangan mengirim ulang perintah secara manual. Gunakan Periksa Rekonsiliasi GPT02 (hanya membaca data) sebelum pemulihan yang diotorisasi.</p>
                {recoveryReviewFetching && !recoveryReview && <p className="mt-2 text-xs">Memeriksa kesiapan pemeriksaan pemulihan…</p>}
                {recoveryReview?.humanTask ? (
                  <div className="mt-3 rounded-lg border border-amber-300 bg-white p-3 text-xs">
                    <p className="font-semibold">Human Review: {recoveryReview.humanTask.task_code}</p>
                    <p>Status: {recoveryReview.humanTask.status} · Penugas: {recoveryReview.humanTask.assigned_user || "Belum ditetapkan (Administrator)"}</p>
                    <div className="mt-2 rounded border border-gray-200 bg-gray-50 p-2 space-y-1">
                      <p className="font-semibold">Bukti diagnosis untuk pemeriksa</p>
                      <p>Kode kegagalan: {recoveryReview.humanTask.failure_code || "Belum dilampirkan"}</p>
                      <p>Pengiriman native: {recoveryReview.humanTask.send_attempt_recorded === "true" ? "Ada catatan percobaan" : "Belum terbukti"}</p>
                      <p>ACK asisten: {recoveryReview.humanTask.assistant_ack_verified === "true" ? "Terverifikasi" : "Belum terverifikasi"}</p>
                      <p>OpenClaw membantu: {recoveryReview.humanTask.openclaw_attempt_verified === "true" ? "Ada bukti" : "Belum ada bukti"}</p>
                      <p>Checkpoint bertanda tangan: {recoveryReview.humanTask.signed_checkpoint_count || "0"}</p>
                    </div>
                    <p className="mt-2">GPT02 tidak boleh di-resume sampai bukti checkpoint, ACK, lease, dan otorisasi diperiksa.</p>
                    <a className="mt-2 inline-block font-semibold text-blue-700 underline" href="https://dev.cstlogistic.co.id/human-tasks" target="_blank" rel="noopener noreferrer">Buka Tugas Pemeriksaan Manual (pemeriksa)</a>
                  </div>
                ) : recoveryReview?.eligibleForHumanReview ? (
                  <div className="mt-3 space-y-2 rounded-lg border border-red-200 bg-white p-3 text-xs">
                    <p>Titik simpan terverifikasi: Tidak · Melanjutkan otomatis: Ditolak · PIC {recoveryReview.picName || "belum ditetapkan"} belum terhubung ke akun pemeriksa terverifikasi.</p>
                    <p>OpenClaw belum terbukti menangani hambatan ini. Permintaan berikut adalah peninjauan, bukan klaim bahwa OpenClaw gagal.</p>
                    <Button variant="outline" size="sm" disabled={humanReviewMutation.isPending} onClick={() => {
                      if (window.confirm("Buat Human Review untuk kegagalan GPT02? Tugas menunggu penetapan Administrator. Tidak ada dispatch ulang atau resume.")) humanReviewMutation.mutate();
                    }}>{humanReviewMutation.isPending ? "Mencatat…" : "Ajukan Pemeriksaan Manual (tanpa melanjutkan ulang)"}</Button>
                  </div>
                ) : recoveryReview?.verifiedContinuationCheckpoint ? (
                  <p className="mt-2 text-xs">Titik simpan tersedia, tetapi pekerjaan hanya boleh dilanjutkan melalui otorisasi resmi.</p>
                ) : null}
              </div>
            )}
            {executionData.execution.status.toLowerCase() === "completed" &&
              !(executionData.execution.callbackVerified && executionData.execution.attestationVerified && executionData.execution.finalAckVerified) && (
              <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Status SELESAI belum berarti LULUS. Balasan sistem, pengesahan, dan tanda terima akhir harus terverifikasi.</p>
            )}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-lg bg-gray-50 p-3">
                <p className="text-[10px] uppercase text-gray-400">Status</p>
                <p className="mt-1 text-sm font-semibold capitalize text-gray-800">{displayTaskStatus(executionData.execution.status)}</p>
              </div>
              <div className="rounded-lg bg-gray-50 p-3">
                <p className="text-[10px] uppercase text-gray-400">Tahap eksekusi (bukan kemajuan proyek)</p>
                <p className="mt-1 text-sm font-semibold text-gray-800">{executionData.execution.status.toLowerCase() === "failed" ? "GAGAL — bukan 100% selesai" : `${executionData.execution.progress}% catatan eksekusi`}</p>
              </div>
              <div className="rounded-lg bg-gray-50 p-3">
                <p className="text-[10px] uppercase text-gray-400">Pelaksana</p>
                <p className="mt-1 truncate text-sm font-semibold text-gray-800">{executionData.execution.workerId ?? executionData.execution.assignedClientId ?? "Pengarah AI Core"}</p>
              </div>
              <div className="rounded-lg bg-gray-50 p-3">
                <p className="text-[10px] uppercase text-gray-400">Perintah</p>
                <p className="mt-1 truncate font-mono text-[11px] text-gray-700">{executionData.execution.commandId ?? "menunggu tanda terima akhir"}</p>
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[11px] text-gray-500">
                <span>{executionData.execution.externalId}</span>
                <span>{executionData.execution.status.toLowerCase() === "failed" ? "Eksekusi gagal" : `${executionData.execution.progress}% tahap catatan eksekusi`}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                {executionData.execution.status.toLowerCase() !== "failed" && <div className="h-full rounded-full bg-blue-500 transition-all" style={{ width: `${executionData.execution.progress}%` }} />}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                ["Balasan Sistem", executionData.execution.callbackVerified],
                ["Pengesahan", executionData.execution.attestationVerified],
                ["Tanda Terima Akhir (ACK)", executionData.execution.finalAckVerified],
              ].map(([label, verified]) => (
                <div key={String(label)} className={`rounded-lg border px-3 py-2 text-center ${verified ? "border-green-200 bg-green-50" : "border-gray-200 bg-gray-50"}`}>
                  <p className={`text-xs font-semibold ${verified ? "text-green-700" : "text-gray-500"}`}>
                    {verified ? "✓ " : "○ "}{label}
                  </p>
                </div>
              ))}
            </div>

            {executionData.execution.errorMessage && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {executionData.execution.errorMessage}
              </div>
            )}
            {executionData.execution.resultSummary && (
              <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
                {executionData.execution.resultSummary}
              </div>
            )}

            <div className="max-h-48 space-y-2 overflow-y-auto">
              {executionData.events.slice().reverse().map((event) => (
                <div key={event.id} className="flex items-start gap-2 rounded-lg border border-gray-100 px-3 py-2">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-blue-400" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold text-gray-700">{event.eventType}</span>
                      <span className="text-[10px] text-gray-400">{formatDistanceToNow(new Date(event.createdAt), { addSuffix: true, locale: idLocale })}</span>
                    </div>
                    {event.message && <p className="mt-0.5 text-xs text-gray-500">{event.message}</p>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-dashed border-gray-200 p-5 text-center text-xs text-gray-500">
            {gpt02PicAudit?.auditMatchesCurrent
              ? "Belum ada eksekusi. Penugasan PIC sudah diaudit, tetapi Run Worker via GPT01 tidak diizinkan. Tahapan Proses GPT02 masih NO-GO sampai seluruh bukti resmi lengkap."
              : "Belum ada eksekusi. Run Worker hanya untuk alur non-GPT02 yang terotorisasi; jalur GPT02 harus memenuhi gate otorisasi dan bukti E2E sebelum dispatch."}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

        {/* ── Left / Main ──────────────────────────────────────────────────── */}
        <div className="md:col-span-2 space-y-5">

          {/* AI Summary */}
          {task.aiSummary && (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <p className="text-xs font-semibold text-blue-600 mb-1 uppercase tracking-wide">Ringkasan Otomatis</p>
              <p className="text-sm text-blue-900 whitespace-pre-wrap">{task.aiSummary}</p>
            </div>
          )}

          {/* Missing data */}
          {missingDataKeys.length > 0 && (
            <div className="bg-orange-50 border border-orange-200 rounded-lg p-4">
              <p className="text-xs font-semibold text-orange-600 mb-2 uppercase tracking-wide flex items-center gap-1">
                <AlertCircle className="h-3.5 w-3.5" /> Informasi yang perlu dilengkapi
              </p>
              <div className="flex flex-wrap gap-1.5">
                {missingDataKeys.map((k) => (
                  <span key={k} className="bg-orange-100 text-orange-700 text-xs px-2 py-0.5 rounded-full">
                    {k.replace(/_/g, " ")}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Riwayat Pesan */}
          <div>
            <h2 className="text-sm font-semibold text-gray-700 mb-3">Riwayat Pesan</h2>
            <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
              {task.comments.length === 0 && (
                <p className="text-sm text-gray-400 italic">Belum ada catatan.</p>
              )}
              {task.comments.map((c) => (
                <div key={c.id} className={`flex gap-2 ${c.senderType === "customer" ? "" : "flex-row-reverse"}`}>
                  <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${
                    c.senderType === "customer"
                      ? "bg-gray-100 text-gray-800"
                      : "bg-blue-600 text-white ml-auto"
                  }`}>
                    <p className="whitespace-pre-wrap">{c.comment}</p>
                    <p className={`text-[10px] mt-1 opacity-60`}>
                      {c.senderName ?? "Agent"} · {formatDistanceToNow(new Date(c.createdAt), { addSuffix: true, locale: idLocale })}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Add note */}
            <div className="flex gap-2 mt-3">
              <Textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Tambahkan catatan internal…"
                className="resize-none h-16 text-sm"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && comment.trim()) {
                    e.preventDefault();
                    commentMutation.mutate(comment.trim());
                  }
                }}
              />
              <Button
                size="sm"
                disabled={!comment.trim() || commentMutation.isPending}
                onClick={() => commentMutation.mutate(comment.trim())}
                className="self-end"
              >
                {commentMutation.isPending
                  ? <Loader2 className="h-4 w-4 animate-spin" />
                  : <Send className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        </div>

        {/* ── Right / Sidebar ───────────────────────────────────────────────── */}
        <div className="space-y-5">

          {/* Customer Context */}
          {task.customerPhone && (
            <div className="bg-gray-50 rounded-lg p-4 space-y-2.5 text-sm border border-gray-200">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide flex items-center gap-1.5">
                <User className="h-3.5 w-3.5" /> Konteks Pelanggan
              </p>
              {customerCtx ? (
                <>
                  <div className="flex items-start gap-2">
                    <User className="h-3.5 w-3.5 text-gray-400 mt-0.5 shrink-0" />
                    <div>
                      <p className="font-medium text-gray-800">{customerCtx.name ?? task.customerName ?? "—"}</p>
                      <p className="text-[11px] text-gray-400">{task.customerPhone}</p>
                    </div>
                  </div>
                  {customerCtx.companyName && (
                    <div className="flex items-center gap-2">
                      <Building2 className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                      <span className="text-gray-700">{customerCtx.companyName}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <History className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                    <span className="text-gray-700">{customerCtx.totalTasks} total pekerjaan</span>
                  </div>
                  {customerCtx.frequentService && (
                    <div>
                      <p className="text-[11px] text-gray-400">Layanan yang sering digunakan</p>
                      <p className="text-gray-700">{customerCtx.frequentService}</p>
                    </div>
                  )}
                  {customerCtx.previousIntents && (() => {
                    try {
                      const intents: string[] = JSON.parse(customerCtx.previousIntents ?? "[]");
                      if (intents.length === 0) return null;
                      return (
                        <div>
                          <p className="text-[11px] text-gray-400 mb-1">Kategori pesan sebelumnya</p>
                          <div className="flex flex-wrap gap-1">
                            {intents.slice(0, 5).map((i) => (
                              <span key={i} className="bg-blue-100 text-blue-700 text-[10px] px-1.5 py-0.5 rounded-full">{i}</span>
                            ))}
                          </div>
                        </div>
                      );
                    } catch { return null; }
                  })()}
                  {customerCtx.specialNotes && (
                    <div className="bg-amber-50 border border-amber-200 rounded p-2 mt-1">
                      <p className="text-[11px] text-amber-600 font-semibold mb-0.5">Catatan Khusus</p>
                      <p className="text-xs text-amber-800">{customerCtx.specialNotes}</p>
                    </div>
                  )}
                </>
              ) : (
                <div>
                  <p className="text-[12px] text-gray-600">{task.customerName ?? "—"}</p>
                  <p className="text-[11px] text-gray-400">{task.customerPhone}</p>
                  <p className="text-[11px] text-gray-400 mt-1 italic">Belum ada riwayat tersimpan</p>
                </div>
              )}
            </div>
          )}

          {/* Memori Pelanggan (Sprint 5A) */}
          {task.customerId && (
            <CustomerMemoryPanel customerId={task.customerId} companyId={task.companyId ?? "default"} />
          )}

          {/* Kirim WA */}
          <div className="bg-green-50 border border-green-200 rounded-lg p-4 space-y-2">
            <p className="text-xs font-semibold text-green-700 uppercase tracking-wide flex items-center gap-1.5">
              <MessageSquare className="h-3.5 w-3.5" /> WhatsApp
            </p>
            {task.customerPhone ? (
              <>
                <p className="text-xs text-green-700 font-mono">{task.customerPhone}</p>
                <Button
                  size="sm"
                  className="w-full bg-green-600 hover:bg-green-700 text-white gap-2"
                  onClick={openWaDialog}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Kirim ke Pelanggan
                </Button>
              </>
            ) : (
              <p className="text-xs text-gray-400 italic">Belum ada nomor WhatsApp pelanggan</p>
            )}
            <Button
              size="sm"
              variant="outline"
              className="w-full border-green-300 text-green-700 hover:bg-green-100 gap-2"
              onClick={() => setWaGroupOpen(true)}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Kirim ke Grup WA
            </Button>
          </div>

          {/* Document Validation Panel */}
          <DocumentValidationPanel taskId={Number(id)} />

          {/* Audit Panel */}
          <TaskAuditPanel taskId={Number(id)} />

          {/* Meta */}
          <div className="bg-gray-50 rounded-lg p-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-500">Status</span>
              <Badge className={STATUS_COLORS[task.status] ?? "bg-gray-100 text-gray-700"}>
                {displayTaskStatus(task.status)}
              </Badge>
            </div>
            <div className="flex justify-between items-start gap-2">
              <span className="text-gray-500 pt-1">Penanggung Jawab</span>
              <div className="flex flex-col items-end gap-1">
                <Select
                  value={task.assignedTo ?? "__none__"}
                  onValueChange={(v) => assigneeMutation.mutate(v === "__none__" ? null : v)}
                  disabled={assigneeMutation.isPending}
                >
                  <SelectTrigger className="w-36 h-7 text-xs">
                    <SelectValue placeholder="Belum ditugaskan" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">
                      <span className="text-gray-400 italic">Belum ditugaskan</span>
                    </SelectItem>
                    {teamMembers.map((m) => (
                      <SelectItem key={m.id} value={m.name}>
                        <span className="flex items-center gap-1.5">
                          {m.name}
                          {!m.phone && (
                            <PhoneOff className="h-3 w-3 text-amber-500" />
                          )}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {task.assignedTo && !teamMembers.find((m) => m.name === task.assignedTo)?.phone && teamMembers.length > 0 && (
                  <span className="flex items-center gap-1 text-[10px] text-amber-600 font-medium">
                    <PhoneOff className="h-3 w-3" />
                    WA tidak akan dikirim — nomor HP belum diisi
                  </span>
                )}
              </div>
            </div>
            {task.dueDate && (
              <div className="flex justify-between">
                <span className="text-gray-500">Batas waktu</span>
                <span className="text-gray-800">{format(new Date(task.dueDate), "dd MMM yyyy")}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-gray-500">Dibuat</span>
              <span className="text-gray-800">{formatDistanceToNow(new Date(task.createdAt), { addSuffix: true, locale: idLocale })}</span>
            </div>
          </div>

          {/* Attachments */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-gray-700 flex items-center gap-1">
                <Paperclip className="h-4 w-4" /> Dokumen
              </h2>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileUpload(file);
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                >
                  {isUploading
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <Upload className="h-3.5 w-3.5" />}
                  <span className="ml-1">{isUploading ? "Mengunggah…" : "Unggah"}</span>
                </Button>
              </div>
            </div>

            {attachmentsLoading && (
              <p className="text-xs text-gray-400">Memuat lampiran…</p>
            )}
            {!attachmentsLoading && attachments.length === 0 && (
              <p className="text-xs text-gray-400 italic">Belum ada dokumen yang diunggah.</p>
            )}

            <div className="space-y-2">
              {attachments.map((att) => (
                <div key={att.id} className="flex items-center gap-2 bg-white border rounded-lg p-2 group">
                  <FileIcon mimeType={att.mimeType} />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-gray-800 truncate">{att.fileName}</p>
                    <p className="text-[10px] text-gray-400">
                      {att.fileSize ? formatBytes(att.fileSize) : ""}
                      {att.documentType ? ` · ${att.documentType}` : ""}
                    </p>
                    <div className="flex items-center gap-1 mt-0.5">
                      {att.ocrStatus === "completed" && (
                        <span className="flex items-center gap-0.5 text-[10px] text-green-600">
                          <CheckCircle2 className="h-3 w-3" /> OCR selesai
                        </span>
                      )}
                      {att.ocrStatus === "pending" && (
                        <span className="flex items-center gap-0.5 text-[10px] text-gray-400">
                          <Clock className="h-3 w-3" /> Menunggu OCR
                        </span>
                      )}
                    </div>
                  </div>
                  {att.fileUrl && (
                    <a
                      href={`${BASE}${att.fileUrl}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-500 hover:text-blue-700 text-[10px] underline shrink-0"
                    >
                      View
                    </a>
                  )}
                  <button
                    onClick={() => deleteAttachmentMutation.mutate(att.id)}
                    className="opacity-0 group-hover:opacity-100 transition-opacity text-red-400 hover:text-red-600 shrink-0"
                    title="Hapus"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Generate Public Links ─────────────────────────────────────────────── */}
      <div className="border border-gray-200 rounded-xl overflow-hidden">
        <button
          onClick={() => setShowLinkGen((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 hover:bg-gray-100 transition-colors text-sm font-medium text-gray-700"
        >
          <span className="flex items-center gap-2"><Link2 className="h-4 w-4" /> Buat Tautan Publik</span>
          <span className="text-gray-400">{showLinkGen ? "▲" : "▼"}</span>
        </button>
        {showLinkGen && (
          <div className="p-4 space-y-4">
            <p className="text-xs text-gray-500">Buat link aman untuk dikirim ke tim (Mini Task) atau customer (Customer Data).</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Mini Task Link */}
              <div className="border rounded-lg p-3 space-y-2">
                <p className="text-xs font-semibold text-gray-600">🚛 Formulir Pekerjaan Ringkas (Tim/Pemasok)</p>
                <p className="text-xs text-gray-400">Tim/vendor bisa update progress, upload foto, isi info trucking & quotation.</p>
                <Button size="sm" variant="outline" className="w-full text-xs"
                  onClick={() => generateLinkMutation.mutate("mini_task")}
                  disabled={generateLinkMutation.isPending}>
                  {generateLinkMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                  Buat Tautan
                </Button>
                {generatedLinks.mini && (
                  <div className="bg-blue-50 rounded p-2 flex items-center gap-1">
                    <span className="text-xs text-blue-700 truncate flex-1">{generatedLinks.mini}</span>
                    <button onClick={() => copyToClipboard(generatedLinks.mini!)} className="shrink-0 text-blue-500 hover:text-blue-700">
                      <Copy className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
              {/* Customer Data Link */}
              <div className="border rounded-lg p-3 space-y-2">
                <p className="text-xs font-semibold text-gray-600">📋 Formulir Data Pelanggan</p>
                <p className="text-xs text-gray-400">Pelanggan dapat melihat daftar data yang kurang dan mengunggah dokumen.</p>
                <Button size="sm" variant="outline" className="w-full text-xs"
                  onClick={() => generateLinkMutation.mutate("customer_data")}
                  disabled={generateLinkMutation.isPending}>
                  {generateLinkMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                  Buat Tautan
                </Button>
                {generatedLinks.customer && (
                  <div className="bg-blue-50 rounded p-2 flex items-center gap-1">
                    <span className="text-xs text-blue-700 truncate flex-1">{generatedLinks.customer}</span>
                    <button onClick={() => copyToClipboard(generatedLinks.customer!)} className="shrink-0 text-blue-500 hover:text-blue-700">
                      <Copy className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
              <p className="text-xs text-yellow-800">⚠️ <strong>AI tidak boleh:</strong> menyetujui deklarasi kepabeanan, beri penawaran final, konfirmasi izin impor, mengirim dokumen kepabeanan, janji jadwal pengiriman, atau tutup komplain. Semua keputusan final harus ditandai <em>Perlu Pemeriksaan Administrator</em>.</p>
            </div>
          </div>
        )}
      </div>

      {/* ── Dialog Kirim WA ─────────────────────────────────────────────────────── */}
      <Dialog open={waOpen} onOpenChange={(open) => { setWaOpen(open); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-green-700">
              <MessageSquare className="h-5 w-5" />
              Kirim Pesan WhatsApp
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-1">
            {/* Info penerima */}
            <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-sm">
              <MessageSquare className="h-4 w-4 text-green-600 shrink-0" />
              <div>
                <span className="text-green-800 font-medium">{task?.customerName ?? "Customer"}</span>
                <span className="text-green-600 ml-2 font-mono text-xs">{task?.customerPhone}</span>
              </div>
            </div>

            {/* Pilih template */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-600">Template Pesan</label>
              <Select value={waTemplateId} onValueChange={handleTemplateChange}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WA_TEMPLATES.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Editor pesan */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-gray-600">Isi Pesan</label>
              <Textarea
                value={waMessage}
                onChange={(e) => setWaMessage(e.target.value)}
                placeholder="Ketik pesan WhatsApp di sini…"
                className="min-h-[180px] text-sm font-mono resize-none leading-relaxed"
              />
              <p className="text-xs text-gray-400 text-right">{waMessage.length} karakter</p>
            </div>

            {/* Pratinjau */}
            {waMessage.trim() && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-gray-600">Pratinjau</p>
                <div className="bg-[#DCF8C6] rounded-2xl rounded-tl-sm px-3.5 py-2.5 text-sm text-gray-800 whitespace-pre-wrap max-h-[140px] overflow-y-auto shadow-sm border border-green-200">
                  {waMessage}
                </div>
              </div>
            )}

            {/* Warning jika FONNTE belum dikonfigurasi */}
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs text-amber-700">
              ⚠️ Pesan dikirim melalui layanan WhatsApp yang terhubung. Jika pengiriman gagal, hubungi administrator.
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setWaOpen(false)}>
              Batal
            </Button>
            <Button
              className="bg-green-600 hover:bg-green-700 text-white gap-2"
              disabled={!waMessage.trim() || sendWaMutation.isPending}
              onClick={() => sendWaMutation.mutate({ message: waMessage, templateName: waTemplateId })}
            >
              {sendWaMutation.isPending
                ? <><Loader2 className="h-4 w-4 animate-spin" /> Mengirim…</>
                : <><Send className="h-4 w-4" /> Kirim WhatsApp</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog Kirim ke Grup WA ──────────────────────────────────────────── */}
      <Dialog open={waGroupOpen} onOpenChange={setWaGroupOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-green-700">
              <MessageSquare className="h-5 w-5" />
              Kirim ke Grup WhatsApp
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-1">
            {/* Info task */}
            {task && (
              <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-sm">
                <MessageSquare className="h-4 w-4 text-green-600 shrink-0" />
                <div>
                  <span className="text-green-800 font-medium">{task.taskNumber ?? "Pekerjaan"}</span>
                  <span className="text-green-600 ml-2 text-xs">{task.title}</span>
                </div>
              </div>
            )}

            {/* Group JID input */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-gray-600">
                Group JID (contoh: 6281234567890-1234567890@g.us)
              </Label>
              <Input
                value={waGroupJid}
                onChange={(e) => setWaGroupJid(e.target.value)}
                placeholder="628xxxxxxxxxx-xxxxxxxxxx@g.us"
                className="font-mono text-sm"
              />
              <p className="text-[11px] text-gray-400">
                Dapatkan Group JID dari log Fonnte webhook saat ada pesan masuk dari grup tersebut.
              </p>
            </div>

            {/* Editor pesan */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-gray-600">Isi Pesan</Label>
              <Textarea
                value={waGroupMessage}
                onChange={(e) => setWaGroupMessage(e.target.value)}
                placeholder="Ketik pesan untuk grup WhatsApp di sini…"
                className="min-h-[160px] text-sm font-mono resize-none leading-relaxed"
              />
              <p className="text-xs text-gray-400 text-right">{waGroupMessage.length} karakter</p>
            </div>

            {/* Pratinjau */}
            {waGroupMessage.trim() && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-gray-600">Pratinjau</p>
                <div className="bg-[#DCF8C6] rounded-2xl rounded-tl-sm px-3.5 py-2.5 text-sm text-gray-800 whitespace-pre-wrap max-h-[120px] overflow-y-auto shadow-sm border border-green-200">
                  {waGroupMessage}
                </div>
              </div>
            )}

            <div className="bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 text-xs text-blue-700">
              💡 Sistem akan otomatis mencoba semua device Fonnte yang terdaftar sampai satu berhasil mengirim ke grup.
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setWaGroupOpen(false)}>
              Batal
            </Button>
            <Button
              className="bg-green-600 hover:bg-green-700 text-white gap-2"
              disabled={
                !waGroupJid.trim().endsWith("@g.us") ||
                !waGroupMessage.trim() ||
                sendWaGroupMutation.isPending
              }
              onClick={() =>
                sendWaGroupMutation.mutate({
                  groupJid: waGroupJid.trim(),
                  message: waGroupMessage.trim(),
                })
              }
            >
              {sendWaGroupMutation.isPending
                ? <><Loader2 className="h-4 w-4 animate-spin" /> Mengirim…</>
                : <><Send className="h-4 w-4" /> Kirim ke Grup</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Checklist & Shipment ──────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <OperationalChecklist taskId={task.id} taskType="ai_task" category={task.category} />
        <ShipmentTrackingPanel taskId={task.id} />
      </div>

      {/* ── Koreksi AI Drawer ────────────────────────────────────────────────── */}
      <CorrectionDrawer
        open={correctionOpen}
        onOpenChange={setCorrectionOpen}
        task={{
          id: task.id,
          taskNumber: task.taskNumber ?? undefined,
          aiIntent: task.aiIntent ?? undefined,
          priority: task.priority,
          assignedRole: task.assignedTo ?? undefined,
          slaStatus: task.slaStatus ?? undefined,
          confidenceScore: task.aiConfidenceScore ?? undefined,
        }}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: ["ai-task", id] });
        }}
      />

      {/* ── Percakapan WA ────────────────────────────────────────────────────── */}
      <div className="border border-gray-200 rounded-xl overflow-hidden">
        <button
          onClick={() => setShowWaMessages((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 hover:bg-gray-100 transition-colors text-sm font-medium text-gray-700"
        >
          <span className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4" /> Percakapan WA
            {waMessages.length > 0 && (
              <span className="ml-1 bg-blue-100 text-blue-700 text-xs font-semibold px-1.5 py-0.5 rounded-full">
                {waMessages.length}
              </span>
            )}
          </span>
          <span className="text-gray-400">{showWaMessages ? "▲" : "▼"}</span>
        </button>
        {showWaMessages && (
          <div className="p-4">
            {waMessagesLoading ? (
              <div className="flex justify-center py-4">
                <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
              </div>
            ) : waMessages.length === 0 ? (
              <p className="text-sm text-gray-400 italic text-center py-4">Belum ada pesan WhatsApp yang terhubung ke pekerjaan ini.</p>
            ) : (
              <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                {waMessages.map((msg) => {
                  const isInbound = msg.direction === "inbound";
                  return (
                    <div key={msg.id} className={`flex gap-2 ${isInbound ? "" : "flex-row-reverse"}`}>
                      <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${
                        isInbound ? "bg-gray-100 text-gray-800" : "bg-blue-600 text-white ml-auto"
                      }`}>
                        {msg.senderName && (
                          <p className={`text-[10px] font-semibold mb-1 ${isInbound ? "text-gray-500" : "text-blue-100"}`}>
                            {msg.senderName}
                          </p>
                        )}
                        <p className="whitespace-pre-wrap break-words">{msg.messageText ?? msg.body}</p>
                        {msg.attachmentUrl && (
                          <a href={msg.attachmentUrl} target="_blank" rel="noreferrer"
                            className={`text-[11px] underline mt-1 block ${isInbound ? "text-blue-600" : "text-blue-100"}`}>
                            📎 Lampiran
                          </a>
                        )}
                        <div className="flex items-center justify-between gap-2 mt-1">
                          {msg.detectedIntent && (
                            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${isInbound ? "bg-white text-gray-500" : "bg-blue-500 text-blue-100"}`}>
                              {msg.detectedIntent}
                            </span>
                          )}
                          <p className={`text-[10px] opacity-60 ml-auto`}>
                            {format(new Date(msg.createdAt), "dd MMM HH:mm")}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Riwayat Aktivitas ─────────────────────────────────────────────────────── */}
      <div className="border border-gray-200 rounded-xl overflow-hidden">
        <button
          onClick={() => setShowTimeline((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 hover:bg-gray-100 transition-colors text-sm font-medium text-gray-700"
        >
          <span className="flex items-center gap-2"><History className="h-4 w-4" /> Riwayat Aktivitas</span>
          <span className="text-gray-400">{showTimeline ? "▲" : "▼"}</span>
        </button>
        {showTimeline && (
          <div className="p-4">
            {timeline.length === 0 ? (
              <p className="text-sm text-gray-400 italic text-center py-4">Belum ada aktivitas tercatat.</p>
            ) : (
              <div className="relative">
                <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-gray-200" />
                <div className="space-y-4 pl-10">
                  {timeline.map((event) => (
                    <div key={event.id} className="relative">
                      <div className="absolute -left-10 w-7 h-7 rounded-full bg-white border-2 border-gray-200 flex items-center justify-center text-sm">
                        {TIMELINE_ICONS[event.eventType] ?? "•"}
                      </div>
                      <div className="bg-white border border-gray-100 rounded-lg p-3 shadow-sm">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-medium text-gray-800">{event.title}</p>
                          <span className="text-xs text-gray-400 shrink-0">
                            {formatDistanceToNow(new Date(event.createdAt), { addSuffix: true, locale: idLocale })}
                          </span>
                        </div>
                        {event.description && (
                          <p className="text-xs text-gray-500 mt-1">{event.description}</p>
                        )}
                        {event.actor && (
                          <p className="text-xs text-gray-400 mt-1">
                            oleh <span className="font-medium">{event.actor}</span>
                            <span className="ml-1 px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500">{event.actorType}</span>
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
