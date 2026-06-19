import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { LOGIN_PATH } from "@/const";
import { trpc } from "@/providers/trpc";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, isLoading, isAuthenticated } = useAuth();

  // ==================== 邮箱登录状态 ====================
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState("");

  // ==================== 邮箱登录 mutation ====================
  const sendCodeMutation = trpc.email.sendCode.useMutation();
  const loginWithEmailMutation = trpc.email.loginWithEmail.useMutation();
  // ==================== 邮箱登录函数 ====================
  const handleSendCode = async () => {
    if (!email) return;
    setIsSendingCode(true);
    setLoginError("");

    try {
      console.log("[Email] 开始发送验证码到:", email);
      const result = await sendCodeMutation.mutateAsync({ email });
      console.log("[Email] sendCode 返回结果:", result);
      setCodeSent(true);
    } catch (error: any) {
      console.error("[Email] sendCode 完整错误:", error);
      setLoginError(error.message || "发送验证码失败");
    } finally {
      setIsSendingCode(false);
    }
  };

  const handleLoginWithEmail = async () => {
    if (!email || code.length !== 6) return;
    setIsLoggingIn(true);
    setLoginError("");

    try {
      console.log("[Email] 尝试登录，email:", email, "code:", code);
      const result = await loginWithEmailMutation.mutateAsync({ email, code });
      console.log("[Email] loginWithEmail 完整返回结果:", result);

      if (result.success) {
        console.log("[Email] 登录成功！准备刷新页面...");
        setTimeout(() => {
          window.location.reload();
        }, 300);
      } else {
        console.warn("[Email] 登录失败，后端返回:", result);
        setLoginError(result.error || "登录失败，请检查验证码");
      }
    } catch (error: any) {
      console.error("[Email] loginWithEmail 发生异常:", error);
      setLoginError(error.message || "登录异常，请重试");
    } finally {
      setIsLoggingIn(false);
    }
  };

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      const currentPath = window.location.pathname + window.location.hash;
      if (!currentPath.startsWith('/login')) {
        window.location.replace(LOGIN_PATH);
      }
    }
  }, [isLoading, isAuthenticated]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-sm">
          <CardHeader className="text-center">
            <CardTitle className="text-lg">持仓风险预警系统</CardTitle>
            <p className="text-sm text-muted-foreground mt-1">请先登录</p>
          </CardHeader>

          <CardContent className="space-y-4">
            <Button 
              className="w-full" 
              onClick={() => window.location.href = LOGIN_PATH}
            >
              去登录
            </Button>

            {/* ==================== 邮箱登录区域 ==================== */}
            <div className="pt-4 border-t">
              <p className="text-sm text-center text-muted-foreground mb-3">
                或使用邮箱登录
              </p>

              <div className="space-y-3">
                <input
                  type="email"
                  placeholder="请输入邮箱"
                  className="w-full px-3 py-2 border rounded-md text-sm"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />

                <Button 
                  variant="outline" 
                  className="w-full"
                  onClick={handleSendCode}
                  disabled={isSendingCode || !email || codeSent}
                >
                  {codeSent ? "已发送" : isSendingCode ? "发送中..." : "发送验证码"}
                </Button>

                {codeSent && (
                  <>
                    <input
                      type="text"
                      placeholder="请输入6位验证码"
                      maxLength={6}
                      className="w-full px-3 py-2 border rounded-md text-sm"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />

                    <Button 
                      className="w-full"
                      onClick={handleLoginWithEmail}
                      disabled={isLoggingIn || code.length !== 6}
                    >
                      {isLoggingIn ? "登录中..." : "验证码登录"}
                    </Button>
                  </>
                )}

                {loginError && (
                  <p className="text-sm text-red-500 text-center">{loginError}</p>
                )}
              </div>
            </div>

          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}