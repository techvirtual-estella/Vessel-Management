import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { getUnreadNotificationCount } from "@/lib/notifications";
import { AppShell } from "@/components/layout/app-shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [settings, unreadCount] = await Promise.all([
    getSettings(),
    getUnreadNotificationCount(user.id),
  ]);

  return (
    <AppShell
      user={{
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        textSize: user.textSize,
      }}
      companyName={settings.companyName}
      unreadCount={unreadCount}
    >
      {children}
    </AppShell>
  );
}
