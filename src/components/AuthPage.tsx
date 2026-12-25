import React, { useEffect, useState } from "react";
import { KeyRound, Mail, User as UserIcon, LogIn, AlertCircle, CheckCircle, Sun, Moon } from "lucide-react";
import { authClient } from "../lib/auth-client";
import { apiFetch } from "../lib/api";
import { User } from "../types";
import logoUrl from "../assets/images/growth_mastery_logo_purple_1791037785600.jpg";

interface AuthPageProps {
  onAuthSuccess: (user: User) => void;
  initialError?: string;
}

function mapAuthErrorMessage(err: any, fallback: string): string {
  const rawCode = String(err?.code || err?.error?.code || "").toUpperCase();
  const status = Number(err?.status || err?.statusCode || 0);
  const rawMessage = String(err?.message || err?.error?.message || err || "").trim();
  const lower = rawMessage.toLowerCase();

  if (
    rawCode === "DATABASE_UNREACHABLE" ||
    rawCode === "DB_UNCONFIGURED" ||
    rawCode === "ENETUNREACH" ||
    rawCode === "ECONNREFUSED" ||
    rawCode === "ETIMEDOUT" ||
    rawCode === "ENOTFOUND" ||
    rawCode === "28P01" ||
    rawCode === "42P01" ||
    lower.includes("enetunreach") ||
    lower.includes("database is unreachable") ||
    lower.includes("database is not configured") ||
    lower.includes("database_unreachable") ||
    status === 503
  ) {
    return (
      rawMessage ||
      "Authentication service cannot reach the database right now. Please try again in a moment or contact the administrator."
    );
  }

  if (
    rawCode === "GOOGLE_OAUTH_NOT_CONFIGURED" ||
    rawCode === "CLIENT_ID_AND_SECRET_REQUIRED" ||
    lower.includes("provider not found")
  ) {
    return "Google Sign-In is not configured on this server yet. Please use email/password sign-in or contact the administrator.";
  }

  if (rawCode === "INVALID_ORIGIN" || lower.includes("invalid origin")) {
    return "Sign-in request origin is not trusted by the server. Please access the site via its primary HTTPS URL.";
  }

  if (lower.includes("account_not_linked")) {
    return "An account with this email already exists using email/password. Sign in with your password first to link Google.";
  }

  if (lower.includes("state_mismatch") || lower.includes("invalid_state")) {
    return "Google Sign-In session expired or state verification failed. Please try signing in again.";
  }

  if (lower.includes("access_denied") || lower.includes("invalid_callback")) {
    return "Google Sign-In was cancelled or could not be verified. Please try again.";
  }

  if (status === 401 && lower.includes("invalid")) {
    return "Invalid email or password.";
  }

  return rawMessage || fallback;
}

export function AuthPage({ onAuthSuccess, initialError = "" }: AuthPageProps) {
  const [isRegister, setIsRegister] = useState<boolean>(false);
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [name, setName] = useState<string>("");
  const [error, setError] = useState<string>(() =>
    initialError ? mapAuthErrorMessage(initialError, initialError) : ""
  );
  const [success, setSuccess] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [googleLoading, setGoogleLoading] = useState<boolean>(false);
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem("app_theme_mode") as 'light' | 'dark') || 'dark';
  });

  useEffect(() => {
    if (initialError) {
      setError(mapAuthErrorMessage(initialError, initialError));
    }
  }, [initialError]);

  const toggleTheme = () => {
    const next = themeMode === 'dark' ? 'light' : 'dark';
    setThemeMode(next);
    if (next === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
      document.documentElement.setAttribute('data-theme', 'dark');
      document.body.classList.add('dark');
      document.body.classList.remove('light');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
      document.documentElement.setAttribute('data-theme', 'light');
      document.body.classList.remove('dark');
      document.body.classList.add('light');
    }
    localStorage.setItem("app_theme_mode", next);
  };

  const syncVerifiedUserProfile = async () => {
    const meRes = await apiFetch("/api/v1/auth/me");
    const meData = await meRes.json().catch(() => ({}));
    if (!meRes.ok) {
      throw new Error(meData?.error || "Unable to verify authenticated session.");
    }
    onAuthSuccess(meData);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);

    if (!email.trim() || !password || (isRegister && !name.trim())) {
      setError("Please complete all required fields.");
      setLoading(false);
      return;
    }

    if (isRegister && password.length < 8) {
      setError("Password must be at least 8 characters.");
      setLoading(false);
      return;
    }

    try {
      if (isRegister) {
        const result = await authClient.signUp.email({
          email: email.trim(),
          password,
          name: name.trim(),
        });
        if (result.error) {
          throw result.error;
        }
        setSuccess("Account created successfully.");
      } else {
        const result = await authClient.signIn.email({
          email: email.trim(),
          password,
        });
        if (result.error) {
          throw result.error;
        }
        setSuccess("Signed in successfully.");
      }

      await syncVerifiedUserProfile();
    } catch (err: any) {
      setError(mapAuthErrorMessage(err, "An error occurred during authentication."));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError("");
    setSuccess("");
    setGoogleLoading(true);
    try {
      const origin = window.location.origin;
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: `${origin}/dashboard`,
        errorCallbackURL: `${origin}/`,
      });
      if (result?.error) {
        throw result.error;
      }
    } catch (err: any) {
      setError(mapAuthErrorMessage(err, "Failed to initialize Google Sign-In. Please try again."));
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-screen min-h-[100dvh] bg-[#151515] flex flex-col items-center justify-center px-4 pt-16 pb-8 sm:py-6 selection:bg-[#C47C4A] selection:text-white relative">
      {/* Theme Toggle Button in Top Right */}
      <div className="absolute top-4 right-4 z-20">
        <button
          type="button"
          onClick={toggleTheme}
          className="px-3 py-1.5 rounded-lg border border-[#2C2C2C] bg-[#1B1B1B] hover:bg-[#242424] text-[#F3EEE6] transition-colors cursor-pointer min-h-[40px] inline-flex items-center gap-2 shadow-2xs"
          title={themeMode === 'dark' ? "Switch to White Mode" : "Switch to Dark Mode"}
          aria-label="Toggle theme mode"
        >
          {themeMode === 'dark' ? (
            <>
              <Sun size={15} className="text-[#D7B87B]" />
              <span className="text-xs font-semibold">White Mode</span>
            </>
          ) : (
            <>
              <Moon size={15} className="text-[#C47C4A]" />
              <span className="text-xs font-semibold">Dark Mode</span>
            </>
          )}
        </button>
      </div>

      <div className="w-full max-w-[440px] bg-[#1B1B1B] border border-[#2C2C2C] rounded-2xl shadow-2xl overflow-hidden relative z-10">
        {/* Subtle Top Copper Accent Strip */}
        <div className="h-1 bg-[#C47C4A] w-full" />

        {/* Brand Header */}
        <div className="p-7 pb-5 border-b border-[#2C2C2C] text-center">
          <div className="flex items-center justify-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-[#242424] border border-[#2C2C2C] p-0.5 flex items-center justify-center shrink-0">
              <img
                src={logoUrl}
                alt="Growth Mastery Logo"
                className="w-full h-full object-cover rounded-[10px]"
              />
            </div>
            <div className="text-left">
              <span className="font-semibold text-lg text-[#F3EEE6] tracking-tight font-serif block">Growth Mastery</span>
              <span className="text-xs text-[#A8A29E] uppercase tracking-wider font-mono">Academic Diagnostic Engine</span>
            </div>
          </div>
          <p className="text-xs text-[#A8A29E] max-w-xs mx-auto leading-relaxed">
            Competency evaluation, AI-synthesized exams, and personalized skill-gap mastery.
          </p>
        </div>

        {/* Tab Selection */}
        <div className="flex border-b border-[#2C2C2C] text-xs font-semibold">
          <button
            type="button"
            onClick={() => { setIsRegister(false); setError(""); setSuccess(""); }}
            className={`flex-1 py-3 text-center transition-all cursor-pointer ${
              !isRegister
                ? "text-[#F3EEE6] border-b-2 border-[#C47C4A] font-semibold bg-[#222222]"
                : "text-[#A8A29E] hover:text-[#F3EEE6] hover:bg-[#202020]"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => { setIsRegister(true); setError(""); setSuccess(""); }}
            className={`flex-1 py-3 text-center transition-all cursor-pointer ${
              isRegister
                ? "text-[#F3EEE6] border-b-2 border-[#C47C4A] font-semibold bg-[#222222]"
                : "text-[#A8A29E] hover:text-[#F3EEE6] hover:bg-[#202020]"
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 space-y-4">
          {error && (
            <div className="bg-[#D96B6B]/15 border border-[#D96B6B]/35 rounded-xl p-3.5 text-[#D96B6B] text-xs flex items-start gap-2.5">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-[#D96B6B]" />
              <span className="font-medium leading-relaxed">{error}</span>
            </div>
          )}

          {success && (
            <div className="bg-[#6D927A]/15 border border-[#6D927A]/35 rounded-xl p-3.5 text-[#6D927A] text-xs flex items-start gap-2.5">
              <CheckCircle size={16} className="shrink-0 mt-0.5 text-[#6D927A]" />
              <span className="font-medium leading-relaxed">{success}</span>
            </div>
          )}

          {/* Google OAuth Sign-In */}
          <button
            type="button"
            disabled={googleLoading || loading}
            onClick={handleGoogleSignIn}
            className="btn-charcoal-secondary w-full text-xs disabled:opacity-50"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path fill="#EA4335" d="M5.266 9.765A7.077 7.077 0 0 1 12 4.909c1.69 0 3.218.6 4.418 1.582l3.51-3.51C17.642 1.09 14.97 0 12 0 7.354 0 3.307 2.67 1.242 6.58l4.024 3.185z" />
              <path fill="#4285F4" d="M23.818 12.273c0-.818-.073-1.609-.209-2.373H12v4.5h6.618c-.287 1.509-1.136 2.786-2.418 3.645l3.755 2.91c2.195-2.023 3.863-5.005 3.863-8.682z" />
              <path fill="#FBBC05" d="M5.266 14.235L1.242 17.42A11.966 11.966 0 0 0 12 24c2.97 0 5.64-.99 7.455-2.682l-3.755-2.91a7.114 7.114 0 0 1-3.7 1.082 7.078 7.078 0 0 1-6.734-5.255z" />
              <path fill="#34A853" d="M12 4.909c1.936 0 3.682.668 5.045 1.973l3.51-3.51C18.364 1.341 15.422.5 12 .5A11.966 11.966 0 0 0 .045 12h5.221a7.078 7.078 0 0 1 6.734-7.091z" />
            </svg>
            <span>{googleLoading ? "Redirecting to Google..." : "Continue with Google"}</span>
          </button>

          {/* Divider */}
          <div className="relative flex py-1 items-center">
            <div className="flex-grow border-t border-[#2C2C2C]"></div>
            <span className="flex-shrink mx-3 text-xs font-mono font-medium text-[#78716C] uppercase tracking-wider">or</span>
            <div className="flex-grow border-t border-[#2C2C2C]"></div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {isRegister && (
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#F3EEE6]">Full Name</label>
                <div className="relative">
                  <UserIcon className="absolute left-3.5 top-3 w-4 h-4 text-[#78716C]" />
                  <input
                    type="text"
                    required
                    placeholder="Jane Doe"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] placeholder-[#78716C] focus:border-[#C47C4A] transition-all font-medium"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#F3EEE6]">Email Address</label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-3 w-4 h-4 text-[#78716C]" />
                <input
                  type="email"
                  required
                  placeholder="name@university.edu"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] placeholder-[#78716C] focus:border-[#C47C4A] transition-all font-medium"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#F3EEE6]">Password</label>
              <div className="relative">
                <KeyRound className="absolute left-3.5 top-3 w-4 h-4 text-[#78716C]" />
                <input
                  type="password"
                  required
                  minLength={isRegister ? 8 : undefined}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 bg-[#222222] border border-[#2C2C2C] rounded-xl text-xs text-[#F3EEE6] placeholder-[#78716C] focus:border-[#C47C4A] transition-all font-medium font-mono"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || googleLoading}
              className="btn-copper-primary w-full text-xs mt-2 disabled:opacity-50"
            >
              <LogIn size={15} />
              <span>{loading ? "Processing..." : isRegister ? "Create Student Account" : "Sign In to Platform"}</span>
            </button>
          </form>
        </div>
      </div>

      <div className="mt-6 text-center text-xs text-[#78716C] font-mono">
        Growth Mastery Academic Assessment Platform
      </div>
    </div>
  );
}
