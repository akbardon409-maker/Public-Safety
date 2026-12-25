import { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { DISTRICTS } from '../data/safetyData';
import { ApiError, api } from '../lib/api';
import type { AuthStatus, AuthUser } from '../types/safety';

type AuthMode = 'login' | 'register' | 'admin' | 'reset';

interface AuthPageProps {
  initialMode?: 'login' | 'register' | 'admin';
  currentUser: AuthUser | null;
  authToken: string | null;
  onAuthenticated: (token: string, user: AuthUser) => void;
  onUserUpdated: (user: AuthUser) => void;
  onSignOut: () => void;
  onGoToAdmin: () => void;
  onGoHome: () => void;
  onNotify: (text: string, tone?: 'neutral' | 'success' | 'urgent') => void;
}

const PASSWORD_RULES = [
  { label: '8+ characters', test: (p: string) => p.length >= 8 },
  { label: 'Uppercase letter', test: (p: string) => /[A-Z]/.test(p) },
  { label: 'Lowercase letter', test: (p: string) => /[a-z]/.test(p) },
  { label: 'Number', test: (p: string) => /[0-9]/.test(p) },
  { label: 'Special character', test: (p: string) => /[^A-Za-z0-9]/.test(p) },
];

export function AuthPage({
  initialMode = 'login',
  currentUser,
  authToken,
  onAuthenticated,
  onUserUpdated,
  onSignOut,
  onGoToAdmin,
  onGoHome,
  onNotify,
}: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Shared / Citizen fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [district, setDistrict] = useState('Central Civic');
  const [password, setPassword] = useState('');

  // Reset password fields
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetPreviewCode, setResetPreviewCode] = useState<string | null>(null);
  const [resetRequested, setResetRequested] = useState(false);

  // Admin fields + 2FA challenge
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [twoFactorChallenge, setTwoFactorChallenge] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    let active = true;
    api
      .getAuthStatus()
      .then((status) => {
        if (!active) return;
        setAuthStatus(status);
        if (status.adminEmailHint && !adminEmail) {
          setAdminEmail(status.adminEmailHint);
        }
      })
      .catch(() => {
        // Leave null if offline
      });
    return () => {
      active = false;
    };
  }, []);

  const resetMessages = () => {
    setError('');
    setInfoMsg('');
    setFieldErrors({});
  };

  const handleVerifyEmail = async () => {
    if (!authToken) return;
    setLoading(true);
    try {
      const res = await api.verifyEmail(authToken);
      if (res.user) onUserUpdated(res.user);
      onNotify('Email verified for your account.', 'success');
    } catch {
      onNotify('Unable to verify email right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleCitizenLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!email.trim() || !password) {
      setError('Enter both your email address and password.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.login({ email: email.trim(), password });
      onAuthenticated(res.token, res.user);
      onNotify(`Welcome back, ${res.user.name}.`, 'success');
      onGoHome();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors ?? {});
      } else {
        setError('Unable to reach server. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCitizenRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const res = await api.register({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        district,
        password,
      });
      onAuthenticated(res.token, res.user);
      onNotify('Citizen account created and signed in.', 'success');
      onGoHome();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors ?? {});
      } else {
        setError('Unable to create account right now.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!resetEmail.trim()) {
      setError('Enter your registered email address.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.forgotPassword(resetEmail.trim());
      setResetRequested(true);
      setInfoMsg(res.message);
      setResetPreviewCode(res.previewResetCode ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request reset code.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const res = await api.resetPassword({
        email: resetEmail.trim(),
        resetCode: resetCode.trim(),
        newPassword: resetNewPass,
      });
      setResetRequested(false);
      setResetPreviewCode(null);
      setResetCode('');
      setResetNewPass('');
      setMode('login');
      setInfoMsg(res.message);
      onNotify('Password updated. Sign in with your new password.', 'success');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors ?? {});
      } else {
        setError('Reset failed. Check the code and try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (adminPassword !== adminConfirmPassword) {
      setFieldErrors({ confirmPassword: 'Passwords do not match.' });
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.adminSetup({
        name: adminName.trim(),
        email: adminEmail.trim(),
        password: adminPassword,
      });
      setAuthStatus({
        adminSetupRequired: false,
        envAdminManaged: false,
        adminEmailHint: null,
      });
      onAuthenticated(res.token, res.user);
      onNotify('Administrator account configured. Welcome to the Admin Panel.', 'success');
      onGoToAdmin();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors ?? {});
      } else {
        setError('Could not complete admin setup.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!adminEmail.trim() || !adminPassword) {
      setError('Enter your administrator email and password.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.adminLogin({
        email: adminEmail.trim(),
        password: adminPassword,
      });
      if (res.requiresTwoFactor && res.challengeToken) {
        setTwoFactorChallenge(res.challengeToken);
        setInfoMsg('Enter the 6-digit code from your authenticator app.');
        return;
      }
      if (res.token && res.user) {
        onAuthenticated(res.token, res.user);
        onNotify('Signed in to CivicShield Admin Panel.', 'success');
        onGoToAdmin();
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to sign in right now.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorChallenge) return;
    resetMessages();
    setLoading(true);
    try {
      const res = await api.adminVerify2fa({
        challengeToken: twoFactorChallenge,
        code: twoFactorCode.trim(),
      });
      setTwoFactorChallenge(null);
      setTwoFactorCode('');
      onAuthenticated(res.token, res.user);
      onNotify('2FA verified. Welcome to the Admin Panel.', 'success');
      onGoToAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setLoading(false);
    }
  };

  if (currentUser) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6 lg:py-16">
        <div className="rounded-xl border border-slate-200 bg-white p-8">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
            {currentUser.role === 'admin' ? (
              <ShieldCheck className="h-4 w-4" />
            ) : (
              <UserCheck className="h-4 w-4" />
            )}
            <span className="capitalize">{currentUser.role} Account Active</span>
          </div>
          <h1 className="font-display mt-2 text-2xl font-bold text-slate-900">
            {currentUser.name}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{currentUser.email}</p>

          <dl className="mt-6 divide-y divide-slate-100 border-y border-slate-100 text-sm">
            <div className="flex justify-between py-3">
              <dt className="text-slate-500">Account Role</dt>
              <dd className="font-semibold capitalize text-slate-900">{currentUser.role}</dd>
            </div>
            <div className="flex justify-between py-3">
              <dt className="text-slate-500">Email Verification</dt>
              <dd className="flex items-center gap-3">
                <span
                  className={
                    currentUser.emailVerified
                      ? 'font-medium text-emerald-700'
                      : 'font-medium text-amber-800'
                  }
                >
                  {currentUser.emailVerified ? 'Verified' : 'Unverified'}
                </span>
                {!currentUser.emailVerified && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleVerifyEmail()}
                    className="cursor-pointer text-xs font-semibold text-blue-700 hover:underline"
                  >
                    Verify Now
                  </button>
                )}
              </dd>
            </div>
            <div className="flex justify-between py-3">
              <dt className="text-slate-500">District</dt>
              <dd className="font-medium text-slate-900">{currentUser.district}</dd>
            </div>
            <div className="flex justify-between py-3">
              <dt className="text-slate-500">2FA Protection</dt>
              <dd className="font-medium text-slate-900">
                {currentUser.totpEnabled ? 'Enabled (TOTP)' : 'Not enabled'}
              </dd>
            </div>
          </dl>

          <div className="mt-6 flex flex-wrap gap-3">
            {currentUser.role === 'admin' && (
              <button
                type="button"
                onClick={onGoToAdmin}
                className="cursor-pointer rounded-md bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Open Admin Panel
              </button>
            )}
            <button
              type="button"
              onClick={onGoHome}
              className="cursor-pointer rounded-md border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              Return to Portal
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="cursor-pointer px-4 py-2.5 text-sm font-semibold text-red-700 hover:underline"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <p className="text-xs font-semibold text-blue-700">Secure Portal Access</p>
          <h1 className="font-display mt-2 text-3xl font-bold tracking-tight text-slate-900">
            Account & Admin Sign In
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Citizens sign in to track submitted reports and verify accounts. Administrators
            use a separate email address with optional TOTP two-factor authentication.
          </p>

          <div className="mt-8 space-y-4 border-t border-slate-200 pt-6 text-sm text-slate-600">
            <div>
              <p className="font-semibold text-slate-900">Password Recovery</p>
              <p className="mt-0.5 text-xs leading-relaxed">
                Forgotten passwords can be reset safely with a short-lived hashed reset code.
              </p>
            </div>
            <div>
              <p className="font-semibold text-slate-900">Separate Admin Email & 2FA</p>
              <p className="mt-0.5 text-xs leading-relaxed">
                Admin access requires a dedicated email separate from citizen accounts and
                supports authenticator app 2FA (TOTP).
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setTwoFactorChallenge(null);
                  resetMessages();
                }}
                className={`cursor-pointer whitespace-nowrap rounded-md px-2 py-2 text-xs font-semibold transition-colors ${
                  mode === 'login' || mode === 'reset'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Citizen Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setTwoFactorChallenge(null);
                  resetMessages();
                }}
                className={`cursor-pointer whitespace-nowrap rounded-md px-2 py-2 text-xs font-semibold transition-colors ${
                  mode === 'register'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Register
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('admin');
                  resetMessages();
                }}
                className={`inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 py-2 text-xs font-semibold transition-colors ${
                  mode === 'admin'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Lock className="h-3 w-3" />
                Admin
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-900"
              >
                {error}
              </div>
            )}

            {infoMsg && (
              <div
                role="status"
                className="mt-5 rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-medium text-blue-950"
              >
                {infoMsg}
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleCitizenLogin} className="mt-6 space-y-4" noValidate>
                <div>
                  <label htmlFor="cit-email" className="block text-xs font-semibold text-slate-700">
                    Citizen Email
                  </label>
                  <input
                    id="cit-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="cit-pass" className="block text-xs font-semibold text-slate-700">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(email);
                        setMode('reset');
                        resetMessages();
                      }}
                      className="cursor-pointer text-xs font-medium text-blue-700 hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative mt-1.5">
                    <input
                      id="cit-pass"
                      type={showPass ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-md border border-slate-300 py-2.5 pr-10 pl-3 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((p) => !p)}
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                      className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-700"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full cursor-pointer rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                >
                  {loading ? 'Signing in...' : 'Sign In as Citizen'}
                </button>
              </form>
            )}

            {mode === 'reset' && (
              <div className="mt-6 space-y-4">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                    <KeyRound className="h-4 w-4 text-blue-700" />
                    Reset Account Password
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      resetMessages();
                    }}
                    className="cursor-pointer text-xs font-medium text-slate-600 hover:underline"
                  >
                    Back to Sign In
                  </button>
                </div>

                {!resetRequested ? (
                  <form onSubmit={handleRequestReset} className="space-y-4" noValidate>
                    <div>
                      <label htmlFor="rst-email" className="block text-xs font-semibold text-slate-700">
                        Registered Email Address
                      </label>
                      <input
                        id="rst-email"
                        type="email"
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full cursor-pointer rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {loading ? 'Generating code...' : 'Generate Reset Code'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleCompleteReset} className="space-y-4" noValidate>
                    {resetPreviewCode && (
                      <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                        Local preview code (no email server connected):{' '}
                        <strong className="font-mono text-sm tabular-nums">
                          {resetPreviewCode}
                        </strong>
                      </div>
                    )}
                    <div>
                      <label htmlFor="rst-code" className="block text-xs font-semibold text-slate-700">
                        6-Digit Reset Code
                      </label>
                      <input
                        id="rst-code"
                        type="text"
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value)}
                        placeholder="123456"
                        className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="rst-newpass" className="block text-xs font-semibold text-slate-700">
                        New Strong Password
                      </label>
                      <input
                        id="rst-newpass"
                        type="password"
                        value={resetNewPass}
                        onChange={(e) => setResetNewPass(e.target.value)}
                        className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                      <ul className="mt-2 grid grid-cols-2 gap-1 text-xs">
                        {PASSWORD_RULES.map((rule) => {
                          const ok = rule.test(resetNewPass);
                          return (
                            <li
                              key={rule.label}
                              className={`flex items-center gap-1.5 ${
                                ok ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              <Check className={`h-3 w-3 ${ok ? 'opacity-100' : 'opacity-25'}`} />
                              {rule.label}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full cursor-pointer rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {loading ? 'Updating...' : 'Update Password'}
                    </button>
                  </form>
                )}
              </div>
            )}

            {mode === 'register' && (
              <form onSubmit={handleCitizenRegister} className="mt-6 space-y-4" noValidate>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700">
                      Full Name
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Full name"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                    {fieldErrors.name && (
                      <p className="mt-1 text-xs text-red-700">{fieldErrors.name}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="reg-district" className="block text-xs font-semibold text-slate-700">
                      Home District
                    </label>
                    <select
                      id="reg-district"
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      {DISTRICTS.filter((d) => d !== 'All Districts').map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700">
                      Email Address
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="resident@example.com"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                    {fieldErrors.email && (
                      <p className="mt-1 text-xs text-red-700">{fieldErrors.email}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700">
                      Mobile Number (optional)
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+92 300 1234567"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-pass" className="block text-xs font-semibold text-slate-700">
                    Create Strong Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="reg-pass"
                      type={showPass ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-md border border-slate-300 py-2.5 pr-10 pl-3 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((p) => !p)}
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                      className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-700"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <p className="mt-1 text-xs text-red-700">{fieldErrors.password}</p>
                  )}

                  <ul className="mt-3 grid grid-cols-2 gap-1.5 text-xs">
                    {PASSWORD_RULES.map((rule) => {
                      const ok = rule.test(password);
                      return (
                        <li
                          key={rule.label}
                          className={`flex items-center gap-1.5 ${
                            ok ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          <Check className={`h-3.5 w-3.5 ${ok ? 'opacity-100' : 'opacity-25'}`} />
                          {rule.label}
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full cursor-pointer rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                >
                  {loading ? 'Creating account...' : 'Create Citizen Account'}
                </button>
              </form>
            )}

            {mode === 'admin' && (
              <div className="mt-6">
                {authStatus?.adminSetupRequired ? (
                  <form onSubmit={handleAdminSetup} className="space-y-4" noValidate>
                    <div className="rounded-md border border-blue-200 bg-blue-50/70 p-4 text-xs leading-relaxed text-blue-950">
                      <p className="font-semibold">First-Run Admin Setup</p>
                      <p className="mt-1">
                        Claim your <strong>separate admin email</strong> and strong password
                        below to lock and initialize the Admin Panel.
                      </p>
                    </div>

                    <div>
                      <label htmlFor="adm-name" className="block text-xs font-semibold text-slate-700">
                        Administrator Name
                      </label>
                      <input
                        id="adm-name"
                        type="text"
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        placeholder="Safety Operations Admin"
                        className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label htmlFor="adm-setup-email" className="block text-xs font-semibold text-slate-700">
                        Separate Admin Email Address
                      </label>
                      <input
                        id="adm-setup-email"
                        type="email"
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        placeholder="admin@civicshield.org"
                        className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="adm-setup-pass" className="block text-xs font-semibold text-slate-700">
                          Admin Password
                        </label>
                        <input
                          id="adm-setup-pass"
                          type={showPass ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="adm-setup-confirm" className="block text-xs font-semibold text-slate-700">
                          Confirm Password
                        </label>
                        <input
                          id="adm-setup-confirm"
                          type={showPass ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={adminConfirmPassword}
                          onChange={(e) => setAdminConfirmPassword(e.target.value)}
                          className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full cursor-pointer rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {loading ? 'Setting up Admin...' : 'Initialize Admin Account'}
                    </button>
                  </form>
                ) : twoFactorChallenge ? (
                  <form onSubmit={handleVerifyTwoFactor} className="space-y-4" noValidate>
                    <p className="text-sm font-semibold text-slate-900">
                      Two-Factor Verification Required
                    </p>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={twoFactorCode}
                      onChange={(e) => setTwoFactorCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      aria-label="6-digit authenticator code"
                      className="w-full rounded-md border border-slate-300 px-3 py-3 text-center font-mono text-2xl tracking-[0.4em] text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                    <div className="flex gap-3">
                      <button
                        type="submit"
                        disabled={loading || twoFactorCode.length !== 6}
                        className="flex-1 cursor-pointer rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        {loading ? 'Verifying...' : 'Verify & Open Panel'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTwoFactorChallenge(null);
                          setTwoFactorCode('');
                        }}
                        className="cursor-pointer rounded-md border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleAdminLogin} className="space-y-4" noValidate>
                    <p className="text-xs text-slate-600">
                      Sign in with your dedicated administrator email address.
                    </p>

                    <div>
                      <label htmlFor="adm-email" className="block text-xs font-semibold text-slate-700">
                        Administrator Email
                      </label>
                      <input
                        id="adm-email"
                        type="email"
                        autoComplete="email"
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        placeholder="admin@civicshield.org"
                        className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between">
                        <label htmlFor="adm-pass" className="block text-xs font-semibold text-slate-700">
                          Administrator Password
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setResetEmail(adminEmail);
                            setMode('reset');
                            resetMessages();
                          }}
                          className="cursor-pointer text-xs font-medium text-blue-700 hover:underline"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative mt-1.5">
                        <input
                          id="adm-pass"
                          type={showPass ? 'text' : 'password'}
                          autoComplete="current-password"
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          className="w-full rounded-md border border-slate-300 py-2.5 pr-10 pl-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPass((p) => !p)}
                          aria-label={showPass ? 'Hide password' : 'Show password'}
                          className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-700"
                        >
                          {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full cursor-pointer rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                    >
                      {loading ? 'Verifying...' : 'Sign In to Admin Panel'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
