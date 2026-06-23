import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { trpc } from "@/providers/trpc";
import { Loader2, AlertCircle } from "lucide-react";

export default function Share() {
  const { token } = useParams<{ token: string }>();
  const { data, error, isLoading } = trpc.share.getShareLink.useQuery(token ?? "", {
    enabled: !!token,
    retry: 1,
  });

  useEffect(() => {
    if (!data?.data) return;
    // Redirect to home with the full data in the query string.
    // Home will decode and restore state on mount.
    const url = new URL(window.location.origin);
    url.hash = "/";
    url.searchParams.set("data", data.data);
    window.location.replace(url.toString());
  }, [data]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
          <p className="text-sm text-muted-foreground">正在加载分享内容...</p>
        </div>
      </div>
    );
  }

  if (error || !data?.data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
        <div className="max-w-md w-full bg-card border rounded-xl p-6 shadow-sm text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
          <h1 className="text-lg font-bold">分享链接无效或已过期</h1>
          <p className="text-sm text-muted-foreground">
            该链接可能已超过 30 天有效期，或分享内容已被清理。
          </p>
          <a
            href="/#/"
            className="inline-block px-4 py-2 bg-blue-500 hover:bg-blue-600 text-white rounded-lg text-sm font-bold transition"
          >
            返回首页
          </a>
        </div>
      </div>
    );
  }

  return null;
}
