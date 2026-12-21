import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerEvents } from "@/hooks/use-server-events";
import { 
  useListDocuments, getListDocumentsQueryKey,
  useUploadDocument,
  useAuditDocument,
  useDeleteDocument
} from "@workspace/api-client-react";
import { format } from "date-fns";
import { id as localeId } from "date-fns/locale";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Upload, FileText, Activity, AlertCircle, Trash2 } from "lucide-react";
import { Link } from "wouter";

function documentStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    pending: "Menunggu pemeriksaan",
    auditing: "Sedang diperiksa",
    audited: "Sudah diperiksa",
    error: "Gagal diperiksa",
  };
  return labels[status.toLowerCase()] ?? "Belum diketahui";
}

export default function Documents() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  useServerEvents({
    document_created: () => { void queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() }); },
    document_updated: () => { void queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() }); },
    document_deleted: () => { void queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() }); },
  });

  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [filename, setFilename] = useState("");

  const { data: documents, isLoading } = useListDocuments(
    { query: { queryKey: getListDocumentsQueryKey() } }
  );

  const uploadDocument = useUploadDocument();
  const auditDocument = useAuditDocument();
  const deleteDocument = useDeleteDocument();

  const handleUploadMock = () => {
    if (!filename.trim()) return;
    
    uploadDocument.mutate(
      { 
        data: { 
          filename, 
          fileUrl: `https://example.com/docs/${filename}`, 
          mimeType: "application/pdf",
          uploadedBy: "Current User"
        } 
      },
      {
        onSuccess: () => {
          toast({ title: "Dokumen berhasil diunggah" });
          queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
          setIsUploadOpen(false);
          setFilename("");
        },
        onError: () => toast({ title: "Gagal mengunggah dokumen", variant: "destructive" })
      }
    );
  };

  const handleAudit = (id: number) => {
    auditDocument.mutate(
      { id },
      {
        onSuccess: () => {
          toast({ title: "Pemeriksaan dokumen selesai" });
          queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
        },
        onError: () => toast({ title: "Gagal memeriksa dokumen", variant: "destructive" })
      }
    );
  };

  const handleDelete = (id: number) => {
    if (confirm("Yakin ingin menghapus dokumen ini?")) {
      deleteDocument.mutate(
        { id },
        {
          onSuccess: () => {
            toast({ title: "Dokumen berhasil dihapus" });
            queryClient.invalidateQueries({ queryKey: getListDocumentsQueryKey() });
          },
          onError: () => toast({ title: "Gagal menghapus dokumen", variant: "destructive" })
        }
      );
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto w-full space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-3xl font-bold tracking-tight">Pemeriksaan Dokumen</h1>
        <Dialog open={isUploadOpen} onOpenChange={setIsUploadOpen}>
          <DialogTrigger asChild>
            <Button data-testid="button-upload-doc">
              <Upload className="h-4 w-4 mr-2" /> Unggah Dokumen
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Unggah Dokumen</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Nama berkas</label>
                <Input 
                  placeholder="contoh: invoice-123.pdf"
                  value={filename}
                  onChange={(e) => setFilename(e.target.value)}
                  data-testid="input-doc-filename"
                />
              </div>
              <Button onClick={handleUploadMock} disabled={uploadDocument.isPending || !filename.trim()} className="w-full">
                {uploadDocument.isPending ? "Mengunggah..." : "Simulasikan Unggah"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="border rounded-md">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nama Berkas</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Nilai Pemeriksaan</TableHead>
              <TableHead>Waktu Unggah</TableHead>
              <TableHead className="text-right">Tindakan</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-48" /></TableCell>
                  <TableCell><Skeleton className="h-6 w-20 rounded-full" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-12" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell className="text-right"><Skeleton className="h-8 w-24 ml-auto" /></TableCell>
                </TableRow>
              ))
            ) : documents?.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                  Tidak ada dokumen.
                </TableCell>
              </TableRow>
            ) : (
              documents?.map((doc) => (
                <TableRow key={doc.id} data-testid={`row-doc-${doc.id}`}>
                  <TableCell className="font-medium flex items-center gap-2">
                    <FileText className="h-4 w-4 text-muted-foreground" />
                    {doc.filename}
                  </TableCell>
                  <TableCell>
                    <Badge variant={
                      doc.status === 'audited' ? 'default' : 
                      doc.status === 'error' ? 'destructive' : 
                      doc.status === 'auditing' ? 'secondary' : 'outline'
                    }>
                      {documentStatusLabel(doc.status)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {doc.auditScore !== null ? (
                      <span className={`font-mono font-medium ${(doc.auditScore ?? 0) < 70 ? 'text-destructive' : 'text-primary'}`}>
                        {doc.auditScore}%
                      </span>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {format(new Date(doc.createdAt), "d MMM yyyy", { locale: localeId })}
                  </TableCell>
                  <TableCell className="text-right space-x-2">
                    {doc.status === "pending" && (
                      <Button 
                        variant="outline" 
                        size="sm" 
                        onClick={() => handleAudit(doc.id)}
                        disabled={auditDocument.isPending}
                        data-testid={`button-audit-doc-${doc.id}`}
                      >
                        <Activity className="h-4 w-4 mr-2" /> Periksa
                      </Button>
                    )}
                    {doc.taskId && (
                      <Button variant="ghost" size="sm" asChild>
                        <Link href={`/tasks/${doc.taskId}`}>Pekerjaan #{doc.taskId}</Link>
                      </Button>
                    )}
                    <Button variant="ghost" size="icon" onClick={() => handleDelete(doc.id)} className="text-destructive hover:bg-destructive/10">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
