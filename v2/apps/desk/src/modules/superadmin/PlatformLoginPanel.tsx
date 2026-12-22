import { Button, GlassPanel } from "@hos-v2/ui";
import { ShieldCheck } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { platformLogin, storePlatformToken, type PlatformStaffDto } from "../../lib/registry-remote";

export function PlatformLoginPanel({ onSignedIn }: { onSignedIn: (staff: PlatformStaffDto) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = () => {
    if (!email.trim() || password.length < 6) {
      setError("Enter your Innora email and password");
      return;
    }
    start(async () => {
      const res = await platformLogin(email.trim(), password);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      storePlatformToken(res.data.token);
      setPassword("");
      setError(null);
      toast.success(`Signed in as ${res.data.staff.displayName}`);
      onSignedIn(res.data.staff);
    });
  };

  return (
    <div className="flex min-h-[70vh] items-center justify-center p-4">
      <GlassPanel className="w-full max-w-sm p-6">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-[var(--hos-primary)]" aria-hidden />
            <strong className="text-base text-[var(--hos-ink)]">Innora platform console</strong>
          </div>
          <p className="m-0 text-xs text-[var(--hos-ink-3)]">
            For Innora staff only. Hotel owners and staff sign in at the hotel login.
          </p>
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--hos-ink-3)]">
            Email
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm text-[var(--hos-ink)]"
              data-testid="platform-email"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-[var(--hos-ink-3)]">
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded-lg border border-[var(--hos-line)] bg-[var(--hos-cell)] px-3 py-2 text-sm text-[var(--hos-ink)]"
              data-testid="platform-password"
            />
          </label>
          {error ? <p className="m-0 text-xs text-[var(--hos-ruby)]">{error}</p> : null}
          <Button type="submit" disabled={pending} data-testid="platform-signin">
            {pending ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </GlassPanel>
    </div>
  );
}
