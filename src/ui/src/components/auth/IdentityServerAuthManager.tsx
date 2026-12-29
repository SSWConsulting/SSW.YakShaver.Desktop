import { LogOut } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { STATUS_DASHBOARD_REFRESH_EVENT } from "@/components/layout/status-dashboard";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { pageCache } from "@/lib/page-cache";
import { ipcClient } from "@/services/ipc-client";
import { IS_AUTH_CHANGED_EVENT } from "@/types";
import { getInitials } from "@/utils";

export function IdentityServerAuthManager() {
  const [status, setStatus] = useState<{
    isAuthenticated: boolean;
    name?: string;
    email?: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await ipcClient.auth.identityServer.status();
      if (result.status === "authenticated") {
        const accountInfo = await ipcClient.auth.identityServer.accountInfo();
        const userInfo = accountInfo.data;

        setStatus({
          isAuthenticated: true,
          name: userInfo?.name,
          email: userInfo?.email,
        });
      } else {
        setStatus({ isAuthenticated: false });
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
      // Let sign-in-gated views (e.g. useCloud360Mode) re-read status without a remount.
      window.dispatchEvent(new CustomEvent(IS_AUTH_CHANGED_EVENT));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = async () => {
    setLoading(true);
    setError(null);
    const res = await ipcClient.auth.identityServer.login();
    if (res.success) {
      // Projects belong to the account that was signed in.
      pageCache.projects = null;
      await refresh();
      // #948 — tell the sidebar status dashboard to re-check now that sign-in succeeded.
      window.dispatchEvent(new CustomEvent(STATUS_DASHBOARD_REFRESH_EVENT));
    } else {
      setError(res.error || "Authentication failed");
    }
    setLoading(false);
  };

  const logout = async () => {
    setLoading(true);
    setError(null);
    await ipcClient.auth.identityServer.logout();
    pageCache.projects = null;
    await refresh();
    // #948 — reflect the sign-out immediately in the sidebar status dashboard.
    window.dispatchEvent(new CustomEvent(STATUS_DASHBOARD_REFRESH_EVENT));
    setLoading(false);
  };

  if (!status?.isAuthenticated) {
    return (
      <div className="flex items-center">
        <Button className="w-full" onClick={login}>
          Sign In
        </Button>
        {error && <span className="text-ssw-red text-xs ml-2">{error}</span>}
      </div>
    );
  }

  return (
    <div className="flex items-center">
      <DropdownMenu>
        <DropdownMenuTrigger className="cursor-pointer w-full hover:bg-white/10 rounded-md p-2 bg-transparent transition-colors duration-300">
          <div className="flex items-center gap-2">
            <Avatar className="w-8 h-8">
              <AvatarFallback>{getInitials(status?.name)}</AvatarFallback>
            </Avatar>
            <div className="flex flex-col items-start gap-1">
              <p className="text-sm font-medium text-white truncate">{status?.name}</p>
              <p className="text-xs text-white/60 truncate">{status?.email}</p>
            </div>
          </div>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <div className="p-3">
            <div className="mb-3 pb-3 border-b border-white/10">
              <p className="text-sm font-medium text-white truncate">{status?.name}</p>
            </div>
            <DropdownMenuItem
              onClick={logout}
              disabled={loading}
              className="text-red-400 hover:bg-red-500/10"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </DropdownMenuItem>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && <span className="text-ssw-red text-xs ml-2">{error}</span>}
    </div>
  );
}
