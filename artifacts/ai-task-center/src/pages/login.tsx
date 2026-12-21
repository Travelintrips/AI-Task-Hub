import { useState } from "react";
import { Activity, Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";

export default function Login() {
  const { login, googleLoginError, clearGoogleLoginError } = useAuth();
  const { toast } = useToast();
  const [email, setEmail]         = useState("");
  const [password, setPassword]   = useState("");
  const [loading, setLoading]     = useState(false);
  const [showPassword, setShowPw] = useState(false);
  const isDevPasswordless = window.location.hostname === "dev-ai-task.cstlogistic.co.id";


  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await login(email, password);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gagal masuk";
      toast({ title: "Gagal masuk", description: msg, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex items-center gap-2 font-bold text-primary text-xl">
            <Activity className="h-6 w-6" />
            <span>AI Task — Pusat Pekerjaan</span>
          </div>
          <p className="text-sm text-muted-foreground">Masuk ke akun Anda</p>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Masuk</CardTitle>
            <CardDescription>{isDevPasswordless ? "Masuk dengan akun Google yang terverifikasi" : "Gunakan email dan kata sandi yang terdaftar"}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isDevPasswordless && googleLoginError && (
              <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{googleLoginError}</div>
            )}
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={loading}
              onClick={() => { if (isDevPasswordless) clearGoogleLoginError(); window.location.assign("/api/auth/google/start"); }}
            >
              Masuk dengan Google
            </Button>
            {!isDevPasswordless && (<>
            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-border" />
              <span className="text-xs text-muted-foreground">atau</span>
              <div className="h-px flex-1 bg-border" />
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="admin@contoh.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>
              {!isDevPasswordless && (
                              <div className="space-y-2">
                                <Label htmlFor="password">Kata sandi</Label>
                                <div className="relative">
                                  <Input
                                    id="password"
                                    type={showPassword ? "text" : "password"}
                                    placeholder="••••••••"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    required
                                    autoComplete="current-password"
                                    className="pr-10"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowPw(v => !v)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                    tabIndex={-1}
                                  >
                                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                  </button>
                                </div>
                              </div>

              )}
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Memproses..." : "Masuk"}
              </Button>
            </form>
            </>)}
          </CardContent>
        </Card>

        <div className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
          {isDevPasswordless ? "DEV: gunakan Google yang terverifikasi. Email saja bukan OTP dan tidak memberikan akses. OTP adalah kode verifikasi sekali pakai." : "Gunakan akun Google perusahaan atau email dan kata sandi yang sudah terdaftar."}
        </div>
        <p className="text-center text-xs text-muted-foreground">
          Belum memiliki akun administrator?{" "}
          <a href={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/setup`} className="underline hover:text-foreground">
            Pengaturan awal
          </a>
        </p>
      </div>
    </div>
  );
}
