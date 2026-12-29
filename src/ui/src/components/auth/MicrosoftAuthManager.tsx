import { AppError, fromErrorInfo } from "@shared/utils/app-error";
import { LogOut } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ipcClient } from "@/services/ipc-client";
import type { MicrosoftAccountInfo } from "@/types";
import { getInitials } from "@/utils";
import { describeError } from "@/utils/backend-message";

export function MicrosoftAuthManager() {
  const { t } = useTranslation("onboarding");
  const [status, setStatus] = useState<{
    isAuthenticated: boolean;
    name?: string;
    email?: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await ipcClient.auth.microsoft.status();
      if (result.status === "authenticated") {
        const me = await ipcClient.auth.microsoft.accountInfo();
        const data = me.data as MicrosoftAccountInfo;
        setStatus({
          isAuthenticated: true,
          name: data?.name,
          email: data?.username,
        });
      } else {
        setStatus({ isAuthenticated: false });
      }
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = async () => {
    setLoading(true);
    setError(null);
    const res = await ipcClient.auth.microsoft.login();
    if (res.success) {
      await refresh();
    } else {
      setError(
        res.error ? fromErrorInfo({ ...res, error: res.error }) : new AppError("auth.failed"),
      );
    }
    setLoading(false);
  };

  const logout = async () => {
    setLoading(true);
    setError(null);
    await ipcClient.auth.microsoft.logout();
    await refresh();
    setLoading(false);
  };

  if (!status?.isAuthenticated) {
    return (
      <div className="flex items-center">
        <Button onClick={login}>{t("auth.signIn")}</Button>
        {error !== null && (
          <span className="text-ssw-red text-xs ml-2">{describeError(error)}</span>
        )}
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
              <span>{t("auth.signOut")}</span>
            </DropdownMenuItem>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      {error !== null && <span className="text-ssw-red text-xs ml-2">{describeError(error)}</span>}
    </div>
  );
}
