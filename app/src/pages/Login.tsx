import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/providers/trpc";

type LoginType = 'email' | 'sms';

export default function Login() {
  const navigate = useNavigate();
  const [loginType, setLoginType] = useState<LoginType>('email');

  const [account, setAccount] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'account' | 'code'>('account');
  const [message, setMessage] = useState('');

  const isEmail = loginType === 'email';
  const accountLabel = isEmail ? '邮箱' : '手机号';
  const accountPlaceholder = isEmail ? '请输入邮箱' : '请输入手机号';
  const sendEmailCode = trpc.email.sendCode.useMutation();
  const sendSmsCode = trpc.sms.sendCode.useMutation();
  const loginWithEmail = trpc.email.loginWithEmail.useMutation();
  const loginWithSms = trpc.sms.loginWithSms.useMutation();

  const validateAccount = () => {
    if (isEmail) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account);
    }
    return /^1[3-9]\d{9}$/.test(account);
  };

  const sendCode = async () => {
    if (!validateAccount()) {
      setMessage(`请输入正确的${accountLabel}`);
      return;
    }
    setMessage('');

    try {
      if (isEmail) {
        await sendEmailCode.mutateAsync({ email: account });
      } else {
        await sendSmsCode.mutateAsync({ phone: account });
      }
      setStep('code');
      setMessage('验证码已发送，请查收');
    } catch (err) {
      console.error('【调试】sendCode 出错:', err);
      setMessage((err as Error).message || '发送失败');
    }
  };

  const verifyAndLogin = async () => {
    if (!code || code.length !== 6) {
      setMessage('请输入6位验证码');
      return;
    }
    setMessage('');

    try {
      const result = isEmail
        ? await loginWithEmail.mutateAsync({ email: account, code })
        : await loginWithSms.mutateAsync({ phone: account, code });
      if (result.success) {
        console.log('【调试】登录成功，准备跳转...');
        setMessage('登录成功！正在跳转...');
        setTimeout(() => {
          navigate('/');
        }, 400);
      } else {
        setMessage(result.error || '登录失败，请检查验证码');
      }
    } catch (err) {
      console.error('【调试】verifyAndLogin 出错:', err);
      setMessage((err as Error).message || '登录失败，请重试');
    }
  };

  const reset = () => {
    setStep('account');
    setCode('');
    setMessage('');
  };

  const switchType = (type: LoginType) => {
    setLoginType(type);
    reset();
    setAccount('');
  };

  const loading = sendEmailCode.isPending || sendSmsCode.isPending || loginWithEmail.isPending || loginWithSms.isPending;

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <CardTitle>持仓风险预警系统</CardTitle>
          <p className="text-sm text-muted-foreground mt-1">请输入{accountLabel}登录</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex rounded-lg border p-1 gap-1">
            <button
              type="button"
              onClick={() => switchType('email')}
              className={`flex-1 py-1.5 text-sm rounded-md transition ${
                isEmail ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
              }`}
            >
              邮箱登录
            </button>
            <button
              type="button"
              onClick={() => switchType('sms')}
              className={`flex-1 py-1.5 text-sm rounded-md transition ${
                !isEmail ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
              }`}
            >
              短信登录
            </button>
          </div>

          {step === 'account' ? (
            <>
              <Input
                placeholder={accountPlaceholder}
                value={account}
                onChange={e => setAccount(e.target.value)}
                type={isEmail ? 'email' : 'tel'}
              />
              <Button className="w-full" onClick={sendCode} disabled={loading}>
                {isEmail ? (sendEmailCode.isPending ? '发送中...' : '发送验证码') : (sendSmsCode.isPending ? '发送中...' : '发送验证码')}
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-center">验证码已发送至 {account}</p>
              <Input placeholder="请输入6位验证码" value={code} onChange={e => setCode(e.target.value)} maxLength={6} />
              <Button className="w-full" onClick={verifyAndLogin} disabled={loading}>
                {isEmail ? (loginWithEmail.isPending ? '登录中...' : '登录') : (loginWithSms.isPending ? '登录中...' : '登录')}
              </Button>
              <Button variant="ghost" className="w-full" onClick={reset}>
                重新发送验证码
              </Button>
            </>
          )}

          {message && <p className="text-center text-sm text-red-500">{message}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
