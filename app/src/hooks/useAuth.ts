import { trpc } from "@/providers/trpc";
import { clearUserStorage, clearLegacyStorage } from "@/lib/user-storage";
import { useCallback, useMemo } from "react";

export function useAuth() {
  const utils = trpc.useUtils();

  const {
    data: user,
    isLoading,
    error,
    refetch,
  } = trpc.auth.me.useQuery(undefined, {
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const logoutMutation = trpc.auth.logout.useMutation({
    onSuccess: async () => {
      // 清理当前用户业务数据，避免同设备其他账号登录后看到前任用户数据
      clearUserStorage(user?.id?.toString());
      clearLegacyStorage();
      // 清理旧版本可能遗留的本地标记
      localStorage.removeItem("isLoggedIn");
      localStorage.removeItem("phone");
      await utils.invalidate();
      window.location.href = "/login";
    },
  });

  const logout = useCallback(() => logoutMutation.mutate(), [logoutMutation]);

  return useMemo(
    () => ({
      user: user ?? null,
      isAuthenticated: !!user,
      isLoading: isLoading || logoutMutation.isPending,
      error,
      logout,
      refresh: refetch,
    }),
    [user, isLoading, logoutMutation.isPending, error, logout, refetch]
  );
}
