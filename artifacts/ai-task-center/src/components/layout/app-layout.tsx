import { ReactNode, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  LayoutDashboard,
  CheckSquare,
  Kanban,
  MessageSquare,
  FileText,
  Users,
  Activity,
  ShieldCheck,
  LogOut,
  UserCircle,
  BellRing,
  FileSpreadsheet,
  Webhook,
  BarChart2,
  Settings2,
  Bell,
  Building2,
  DollarSign,
  Globe,
  TrendingUp,
  Brain,
  BookOpen,
  Shield,
  FlaskConical,
  ShoppingCart,
  Sparkles,
  Wand2,
  Truck,
  Droplets,
  Package,
  Navigation,
  Zap,
  Layers,
  FileCheck,
  Cpu,
  PhoneCall,
  HardDrive,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { NotificationsBell } from "@/components/notifications-bell";
import { useAuth } from "@/contexts/auth-context";
import { isVpsStorageDevHost } from "@/lib/vps-storage-dev-host";
import { Button } from "@/components/ui/button";
import { Link as WouterLink } from "wouter";

export function AppLayout({ children }: { children: ReactNode }) {
  return <SidebarProvider><AppLayoutContent>{children}</AppLayoutContent></SidebarProvider>;
}

function AppLayoutContent({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();
  const closeMobileMenu = () => { if (isMobile) setOpenMobile(false); };
  const { user, logout } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);

  const primaryNavigation = [
    { name: "Beranda", href: "/", icon: LayoutDashboard },
    { name: "Pekerjaan", href: "/ai-tasks", icon: CheckSquare },
    { name: "Pesan Masuk", href: "/messages", icon: MessageSquare },
    { name: "Dokumen", href: "/documents", icon: FileText },
    { name: "Tim", href: "/team", icon: Users },
    ...(user?.role === "super_admin"
      ? [{ name: "Persetujuan", href: "/gpt02-owner-approval", icon: ShieldCheck }]
      : []),
  ];

  const navigation = [
    { name: "Pusat Pemantauan", href: "/dashboard/teknis", icon: Activity },
    { name: "AI Intake",       href: "/intake-sessions",      icon: MessageSquare },
    { name: "Conv. Intake",    href: "/conversation-intake",  icon: MessageSquare },
    { name: "Doc Validation",  href: "/document-intake",      icon: FileCheck },
    { name: "Mini Form Config",     href: "/mini-form-config",     icon: Layers },
    { name: "Mini Form Analytics",  href: "/mini-form-analytics",  icon: BarChart2 },
    { name: "Test Suite AI", href: "/conversation-tests", icon: FlaskConical },
    { name: "AI Dispatcher", href: "/dispatcher",        icon: Brain },
    { name: "Knowledge Base", href: "/knowledge-base",  icon: BookOpen },
    { name: "Governance",    href: "/governance",        icon: Shield },
    { name: "AI Training",   href: "/training",          icon: FlaskConical },
    { name: "AI Observability", href: "/ai-observability", icon: Activity },
    { name: "Creative AI",      href: "/creative-ai",      icon: Wand2 },
    { name: "CRM",          href: "/crm",               icon: Building2 },
    { name: "Vendors",     href: "/vendors",           icon: TrendingUp },
    { name: "Vendor Review",  href: "/admin/vendor-review", icon: TrendingUp },
    { name: "Fleet Dashboard", href: "/fleet/dashboard",       icon: BarChart2 },
    { name: "Fleet Risk",      href: "/fleet/risk",            icon: Shield },
    { name: "Fleet Cost/KM",   href: "/fleet/cost",            icon: TrendingUp },
    { name: "Route Profit",    href: "/fleet/route-profitability", icon: Navigation },
    { name: "Fleet Units",     href: "/fleet/units",           icon: Truck },
    { name: "Fleet Drivers",   href: "/fleet/drivers",         icon: Users },
    { name: "Driver Admin",    href: "/driver-admin",          icon: ShieldCheck },
    { name: "Fleet BBM",       href: "/fleet/fuel",            icon: Droplets },
    { name: "Fleet Ban",       href: "/fleet/tires",           icon: Package },
    { name: "Utilisasi",       href: "/fleet/utilization",     icon: Navigation },
    { name: "Purchasing",  href: "/purchasing-intelligence", icon: ShoppingCart },
    { name: "Exec Intelligence", href: "/executive-intelligence", icon: Sparkles },
    ...(user?.role === "super_admin" || user?.role === "company_admin" || user?.role === "owner"
      ? [{ name: "Command Center", href: "/executive-command", icon: Zap }]
      : []),
    { name: "Quotation",   href: "/quotations",        icon: DollarSign },
    { name: "Laporan",     href: "/reports",           icon: TrendingUp },
    { name: "Notifikasi",  href: "/notifications",     icon: Bell },
    { name: "Portal",      href: "/portal",            icon: Globe },
    { name: "Audit Log",   href: "/audit-log",         icon: ShieldCheck },
    ...(user?.role === "super_admin" && isVpsStorageDevHost()
      ? [{ name: "Penyimpanan VPS", href: "/vps-storage", icon: HardDrive }]
      : []),
    { name: "Analitik",    href: "/analytics",         icon: BarChart2 },
    { name: "Notif WA",    href: "/wa-notifications",  icon: BellRing },
    { name: "Penerima Notif", href: "/notification-receivers", icon: PhoneCall },
    { name: "Export",      href: "/export",            icon: FileSpreadsheet },
    { name: "Webhook",     href: "/webhook-setup",     icon: Webhook },
    ...(user?.role === "super_admin" || user?.role === "company_admin"
      ? [
          { name: "Users",      href: "/users",    icon: Users },
          { name: "Pengaturan", href: "/settings", icon: Settings2 },
        ]
      : []),
    ...(user?.role === "super_admin" || user?.role === "company_admin" || user?.role === "owner" || user?.role === "supervisor"
      ? [{ name: "Onboarding Setup", href: "/onboarding", icon: CheckSquare }]
      : []),
    ...(user?.role === "super_admin" || user?.role === "company_admin"
      ? [{ name: "Company Governance", href: "/company-governance", icon: Shield }]
      : []),
    ...(user?.role === "super_admin"
      ? [{ name: "Onboarding Factory", href: "/company-onboarding", icon: Zap }]
      : []),
    ...(user?.role === "super_admin"
      ? [{ name: "Holding Dashboard", href: "/holding-dashboard", icon: Globe }]
      : []),
    ...(user?.role === "super_admin" || user?.role === "company_admin" || user?.role === "owner" || user?.role === "supervisor"
      ? [{ name: "AI Operations", href: "/ai-operations", icon: Cpu }]
      : []),
  ];

  const menuLabels: Record<string, string> = {
    "Pusat Pemantauan": "Ringkasan Teknis",
    "AI Intake": "Penerimaan Pesan",
    "Conv. Intake": "Alur Pesan",
    "Doc Validation": "Pemeriksaan Dokumen",
    "Mini Form Config": "Pengaturan Formulir",
    "Mini Form Analytics": "Analisis Formulir",
    "Test Suite AI": "Pengujian Asisten",
    "AI Dispatcher": "Pembagian Pekerjaan",
    "Knowledge Base": "Panduan & Pengetahuan",
    "Governance": "Aturan & Hak Akses",
    "AI Training": "Pelatihan Asisten",
    "AI Observability": "Pemantauan Kinerja AI",
    "Creative AI": "Kreasi AI",
    "CRM": "Pelanggan",
    "Vendors": "Pemasok",
    "Penyimpanan VPS": "Penyimpanan Server",
    "Laporan": "Laporan",
    "Notifikasi": "Notifikasi",
    "Vendor Review": "Pemeriksaan Pemasok",
    "Fleet Dashboard": "Ringkasan Armada",
    "Fleet Risk": "Risiko Armada",
    "Fleet Cost/KM": "Biaya per Kilometer",
    "Route Profit": "Keuntungan Rute",
    "Fleet Units": "Kendaraan",
    "Fleet Drivers": "Pengemudi",
    "Driver Admin": "Administrasi Pengemudi",
    "Fleet BBM": "Bahan Bakar",
    "Fleet Ban": "Ban Kendaraan",
    "Utilisasi": "Pemakaian Armada",
    "Purchasing": "Pembelian",
    "Exec Intelligence": "Analisis Manajemen",
    "Command Center": "Pusat Kendali",
    "Quotation": "Penawaran",
    "Portal": "Portal Pelanggan",
    "Audit Log": "Riwayat Aktivitas",
    "Analitik": "Analisis Data",
    "Notif WA": "Notifikasi WhatsApp",
    "Penerima Notif": "Penerima Notifikasi",
    "Export": "Unduh Data",
    "Webhook": "Koneksi Sistem",
    "Users": "Pengguna",
    "Onboarding Setup": "Panduan Awal",
    "Company Governance": "Pengaturan Perusahaan",
    "Onboarding Factory": "Pendaftaran Perusahaan",
    "Holding Dashboard": "Ringkasan Grup",
    "AI Operations": "Pengelolaan Asisten",
  };
  const roleLabels: Record<string, string> = {
    super_admin: "Pemilik / Administrator Utama",
    company_admin: "Administrator Perusahaan",
    owner: "Pemilik",
    supervisor: "Pengawas",
    staff: "Staf",
  };
  const showMore = moreOpen || navigation.some((item) =>
    location === item.href || (item.href !== "/" && location.startsWith(item.href + "/"))
  );

  return (
      <div className="flex h-screen w-full bg-background overflow-hidden">
        <Sidebar>
          <SidebarHeader className="h-16 flex items-center border-b">
            <div className="flex items-center justify-between w-full px-4">
              <div className="flex items-center gap-2 font-bold text-primary">
                <Activity className="h-5 w-5" />
                <div className="min-w-0 leading-tight">
                  <span className="block">AI Task</span>
                  <span className="block text-[10px] font-normal text-muted-foreground">Pusat pekerjaan CST</span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <NotificationsBell />
                <SidebarTrigger className="md:hidden h-10 w-10" aria-label="Tutup menu navigasi" title="Tutup menu navigasi" />
              </div>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  {primaryNavigation.map((item) => {
                    const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href + "/"));
                    return (
                      <SidebarMenuItem key={item.name}>
                        <SidebarMenuButton asChild isActive={isActive} tooltip={item.name}>
                          <Link href={item.href} onClick={closeMobileMenu} className="flex items-center gap-2 w-full" data-testid={`nav-${item.name.toLowerCase()}`}>
                            <item.icon className="h-4 w-4" />
                            <span>{item.name}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      isActive={showMore}
                      onClick={() => setMoreOpen((open) => !open)}
                      tooltip="Menu lainnya"
                    >
                      {showMore ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      <span>Menu lainnya</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  {showMore && navigation.map((item) => {
                    const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href + "/"));
                    const label = menuLabels[item.name] ?? item.name;
                    return (
                      <SidebarMenuItem key={item.name}>
                        <SidebarMenuButton asChild isActive={isActive} tooltip={label}>
                          <Link href={item.href} onClick={closeMobileMenu} className="flex items-center gap-2 w-full" data-testid={`nav-${item.name.toLowerCase()}`}>
                            <item.icon className="h-4 w-4" />
                            <span>{label}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>

          {user && (
            <div className="border-t p-3 space-y-1">
              <WouterLink href="/profile" onClick={closeMobileMenu}>
                <div className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-accent cursor-pointer transition-colors">
                  <div className="h-7 w-7 rounded-full bg-primary/10 flex items-center justify-center text-primary text-xs font-bold shrink-0">
                    {user.name.split(" ").map(n => n[0]).join("").substring(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium leading-none truncate">{user.name}</p>
                    <p className="text-xs text-muted-foreground truncate">{roleLabels[user.role] ?? "Pengguna"}</p>
                  </div>
                  <UserCircle className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                </div>
              </WouterLink>
              <Button
                variant="ghost"
                size="sm"
                className="w-full justify-start text-muted-foreground hover:text-destructive hover:bg-destructive/10 h-8"
                onClick={logout}
              >
                <LogOut className="h-3.5 w-3.5 mr-2" />
                Keluar
              </Button>
            </div>
          )}
        </Sidebar>

        <main className="min-w-0 flex-1 overflow-auto flex flex-col">
          <header className="sticky top-0 z-20 flex shrink-0 items-center gap-2 border-b bg-background px-3 py-2 md:hidden">
            <SidebarTrigger className="h-10 w-10" aria-label="Buka menu navigasi" title="Buka menu navigasi" />
            <span className="font-semibold">AI Task</span>
          </header>
          {children}
        </main>
      </div>
  );
}
