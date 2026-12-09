"use client";

/* The sign-in form (replaces Clerk's drawn <SignIn> so a wrong password is reported on this same page instead of on Clerk's "factor-one"
   page, and so every button shows one spinner while it works). Clerk still does the real work through its `useSignIn` flow: passwords,
   emailed codes, new-device checks and password resets, so nobody is locked out by a custom form. Steps: password (email and password
   together), method (another way in), code (a code emailed to the person; also used for a new device and for a password reset), newpass
   (the new password after a reset). */

import { useAuth, useSignIn } from "@clerk/nextjs";
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { signInTarget } from "@/lib/sign-in-target";
import { WelcomeBar, WelcomeHead } from "./welcome-loading";

type Step = "password" | "method" | "code" | "newpass";
type CodeFor = "signin" | "mfa" | "reset";
type ClerkIssue = { code?: string; longMessage?: string; message?: string; meta?: { paramName?: string } };
type Failure = (ClerkIssue & { errors?: ClerkIssue[] }) | null | undefined;
/** The field an error is about, so that field turns red. */
type Spot = "email" | "password" | "code" | "fresh";

/** A loose check of an email's shape before anything is sent: something@something.something, no spaces. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const BAD_EMAIL = "That is not a valid email address. Enter the full address, like name@example.com.";

const LINES: Record<Step, string> = {
  password: "Log in to the Quality First Turf CRM.",
  method: "Choose another way to log in.",
  code: "Enter the code we emailed you.",
  newpass: "Choose a new password.",
};

/** A readable message for a Clerk error, and the field it is about. Clerk's own wording ("Identifier is invalid.") is never shown as is. */
function say(error: Failure): { text: string; spot?: Spot } {
  const first = error?.errors?.[0] ?? error;
  const code = first?.code ?? error?.code ?? "";
  const param = first?.meta?.paramName ?? "";
  const aboutEmail = param === "identifier" || param === "email_address";
  const aboutNewPassword = param === "password";

  switch (code) {
    // The email
    case "form_param_format_invalid":
    case "form_param_type_invalid":
    case "form_param_value_invalid":
      if (aboutEmail) return { text: BAD_EMAIL, spot: "email" };
      if (param === "code") return { text: "The code is only the 6 digits from the email. Check it and try again.", spot: "code" };
      break;
    case "form_identifier_not_found":
      return { text: "No account uses this email address. Check it for typos, or ask an Admin to invite you.", spot: "email" };
    case "form_email_address_blocked":
      return { text: "This email address is blocked. Use a different one, or ask an Admin for help.", spot: "email" };
    case "not_allowed_access":
      return { text: "This email address is not allowed into the CRM. Ask an Admin to invite you.", spot: "email" };
    case "form_param_nil":
    case "form_param_missing":
      if (aboutEmail) return { text: "Enter your email address.", spot: "email" };
      if (param === "code") return { text: "Enter the 6-digit code from the email.", spot: "code" };
      return { text: "Fill in every field and try again.", spot: aboutNewPassword ? "fresh" : undefined };

    // The password
    case "form_password_incorrect":
    case "form_password_or_identifier_incorrect":
      return { text: "That password is not right. Check it (capital letters count) and try again, or choose Forgot password?.", spot: "password" };
    case "strategy_for_user_invalid":
      return { text: "This account has no password yet. Choose Use another method and log in with an emailed code.", spot: "password" };
    case "form_password_pwned":
    case "form_password_pwned__sign_in":
    case "form_password_compromised__sign_in":
    case "form_password_untrusted__sign_in":
      return { text: "This password was found in a data breach on another website, so it is no longer safe. Choose Forgot password? to set a new one.", spot: "password" };

    // A new password
    case "form_password_length_too_short": {
      // The minimum is set per Clerk instance (8 on production, 15 on the development one), so say the number Clerk gave rather than a fixed one.
      const min = /(\d+)\s+or more/.exec(first?.longMessage ?? first?.message ?? "")?.[1];
      return { text: min ? `The new password is too short. Use at least ${min} characters.` : "The new password is too short. Choose a longer one.", spot: "fresh" };
    }
    case "form_password_size_in_bytes_exceeded":
      return { text: "The new password is too long. Use a shorter one.", spot: "fresh" };
    case "form_password_not_strong_enough":
    case "form_password_validation_failed":
      return { text: "That new password is too easy to guess. Make it longer, or mix in numbers and symbols.", spot: "fresh" };
    case "form_new_password_matches_current":
      return { text: "The new password must be different from your current one.", spot: "fresh" };
    case "form_password_matches_identifier":
      return { text: "The new password cannot be your email address. Choose something else.", spot: "fresh" };

    // The emailed code
    case "form_code_incorrect":
      return { text: "That code is not right. Check the 6 digits in the latest email and try again.", spot: "code" };
    case "verification_failed":
      return { text: "Too many wrong codes. Choose Send a new code and use the new one.", spot: "code" };
    case "verification_expired":
      return { text: "That code has expired (codes last 10 minutes). Choose Send a new code.", spot: "code" };

    // The account and the session
    case "user_locked":
      return { text: "This account is locked for a while after too many wrong tries. Wait about 30 minutes, or ask an Admin to unlock it." };
    case "too_many_requests":
      return { text: "Too many tries in a short time. Wait a minute, then try again." };
    case "session_exists":
    case "identifier_already_signed_in":
      return { text: "You are already logged in. Reload the page to go to the CRM." };
    case "sign_in_expired":
    case "client_state_invalid":
      return { text: "This log-in took too long and has expired. Reload the page and start again." };
    case "captcha_invalid":
    case "captcha_unavailable":
      return { text: "The security check did not pass. Reload the page and try again." };
    case "network_error":
      return { text: "Could not reach the log-in service. Check your internet connection and try again." };
  }

  // Anything else: Clerk's own message, with its jargon translated, or a general one.
  const raw = first?.longMessage ?? first?.message ?? error?.longMessage ?? error?.message ?? "";
  if (/failed to fetch|network|load failed/i.test(raw)) return { text: "Could not reach the log-in service. Check your internet connection and try again." };
  if (!raw) return { text: "Something went wrong while logging in. Try again, and if it keeps happening ask an Admin." };
  return { text: raw.replace(/\bidentifier\b/gi, "email address").replace(/^email address/, "Email address"), spot: aboutEmail ? "email" : undefined };
}

function Field({ label, bad, children }: { label: string; bad?: boolean; children: ReactNode }) {
  return (
    <div className={`sf-field${bad ? " bad" : ""}`}>
      <label>{label}</label>
      {children}
    </div>
  );
}

/** Six one-digit boxes for the emailed code. Typing moves on, Backspace moves back, and pasting a whole code fills them all. `inputRef` is the first box. */
function CodeBoxes({ value, onChange, bad, disabled, inputRef }: { value: string; onChange: (v: string) => void; bad?: boolean; disabled?: boolean; inputRef: RefObject<HTMLInputElement | null> }) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const focus = (i: number) => { const b = boxes.current[Math.max(0, Math.min(5, i))]; b?.focus(); };
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");

  /** Puts digits in from box `i`, over whatever is there; the digits after them stay. */
  function put(i: number, text: string) {
    const clean = text.replace(/\D/g, "");
    if (!clean) return;
    const v = (value.slice(0, i).padEnd(i, "0") + clean + value.slice(i + clean.length)).slice(0, 6);
    onChange(v);
    focus(Math.min(i + clean.length, 5));
  }

  return (
    <div className={`sf-otp${bad ? " bad" : ""}`} role="group" aria-label="6-digit code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { boxes.current[i] = el; if (i === 0) inputRef.current = el; }}
          className="sf-otp-box"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${i + 1}`}
          aria-invalid={!!bad}
          value={d}
          disabled={disabled}
          onChange={(e) => {
            // A box that already has a digit gets two characters when typed in: only the one just typed counts. A longer value is an autofilled code.
            const typed = (e.nativeEvent as InputEvent).data;
            put(i, e.target.value.length === 2 && typed ? typed : e.target.value);
          }}
          onPaste={(e) => { e.preventDefault(); put(0, e.clipboardData.getData("text")); }}
          onKeyDown={(e) => {
            if (e.key === "Backspace") {
              e.preventDefault();
              if (digits[i]) onChange(value.slice(0, i) + value.slice(i + 1));
              else if (i > 0) { onChange(value.slice(0, i - 1) + value.slice(i)); focus(i - 1); }
            } else if (e.key === "ArrowLeft") { e.preventDefault(); focus(i - 1); }
            else if (e.key === "ArrowRight") { e.preventDefault(); focus(i + 1); }
          }}
        />
      ))}
    </div>
  );
}

/* A person who already has a session never sees the form. The page (page.tsx) sends anyone the server recognises straight on. What is left
   for the form is a browser whose Clerk session the server has not accepted: the short-lived token the server reads has lapsed (a dropped
   connection, a long idle) while Clerk's own session is still good, and Clerk would refuse a second log-in ("You're already signed in.").
   Here the person is sent on into the CRM, which makes Clerk refresh that token. If they come straight back (the server still does not
   accept the session), the stale session is ended instead, so the form can be used and nobody loops. */

type SignOut = ReturnType<typeof useAuth>["signOut"];
const RESUME_KEY = "qft-resume";
const RESUME_WINDOW_MS = 30_000;
/** Set once a log-in is finishing by itself, so the check below does not also steer the page. */
let finishing = false;

/** Where the person was going (the redirect_url the CRM added, same site only), else Home. */
function resumeTarget(): string {
  return signInTarget(new URLSearchParams(window.location.search).get("redirect_url"), window.location.host);
}

/** Goes into the CRM with the session that exists. If this browser was sent in a moment ago and is back, ends that session instead. */
function resumeSession(signOut: SignOut) {
  let cameBack = true; // Without storage there is no way to tell, so assume the worst: ending the session cannot loop.
  try {
    cameBack = Date.now() - Number(sessionStorage.getItem(RESUME_KEY) ?? 0) < RESUME_WINDOW_MS;
    if (cameBack) sessionStorage.removeItem(RESUME_KEY);
    else sessionStorage.setItem(RESUME_KEY, String(Date.now()));
  } catch {
    // Storage blocked.
  }
  if (cameBack) void signOut({ redirectUrl: "/sign-in" });
  else window.location.replace(resumeTarget());
}

export function SignInForm() {
  const { isLoaded, isSignedIn, signOut } = useAuth();
  const resuming = isLoaded && isSignedIn === true;
  useEffect(() => {
    if (resuming && !finishing) resumeSession(signOut);
  }, [resuming, signOut]);
  if (resuming && !finishing) {
    return (
      <div className="sf" role="status" aria-busy="true">
        <WelcomeHead line="Taking you to the CRM…" />
        <WelcomeBar />
      </div>
    );
  }
  return <SignInFormInner />;
}

function SignInFormInner() {
  const { signOut } = useAuth();
  const { signIn, fetchStatus } = useSignIn();
  const [step, setStep] = useState<Step>("password");
  const [codeFor, setCodeFor] = useState<CodeFor>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [code, setCode] = useState("");
  const [fresh, setFresh] = useState("");
  const [error, setError] = useState("");
  const [bad, setBad] = useState<{ email?: boolean; password?: boolean; code?: boolean; fresh?: boolean }>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState("");
  const emailRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const freshRef = useRef<HTMLInputElement>(null);

  const working = busy || done || fetchStatus === "fetching";

  function go(next: Step) {
    setStep(next);
    setError("");
    setNotice("");
    setBad({});
  }

  /** Turns the field an error is about red and puts the cursor in it (once the busy state has let go of the inputs). */
  function flag(spot: Spot) {
    setBad({ [spot]: true });
    const ref = { email: emailRef, password: passRef, code: codeRef, fresh: freshRef }[spot];
    setTimeout(() => { ref.current?.focus(); ref.current?.select(); }, 0);
  }

  /** Runs one Clerk call with the button busy; a returned error is shown on this page, on the field it is about (or `fallback`). */
  async function run(call: () => Promise<{ error: Failure }>, fallback?: Spot) {
    setBusy(true);
    setError("");
    const fail = (e: Failure) => {
      // Clerk says a session already exists: continue with it, do not show an error.
      const code = e?.errors?.[0]?.code ?? e?.code;
      if (code === "session_exists" || code === "identifier_already_signed_in") {
        setDone(true);
        resumeSession(signOut);
        return false;
      }
      const { text, spot } = say(e);
      setError(text);
      // An error about the email on a step without the email field sends the person back to it.
      if (spot === "email" && step !== "password") setStep("password");
      const at = spot && (spot === "email" || spot === "password" || step !== "password") ? spot : fallback;
      if (at) flag(at);
      return false;
    };
    try {
      const r = await call();
      if (r.error) return fail(r.error);
      return true;
    } catch (e) {
      return fail(e as Failure);
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    if (signIn.status !== "complete") return false;
    // The spinner stays on until the page has changed, so the button never flashes back.
    setDone(true);
    finishing = true; // this log-in sends the page to Home itself; the existing-session check above must not steer it as well
    const r = await signIn.finalize({ navigate: ({ decorateUrl }) => { window.location.assign(decorateUrl("/home")); } });
    if (r.error) {
      finishing = false;
      setDone(false);
      setError(say(r.error).text);
      return false;
    }
    return true;
  }

  /** After a first factor: finished, or the new-device check that needs an emailed code, or something unexpected. */
  async function afterFactor() {
    if (await finish()) return;
    if (signIn.status === "needs_client_trust" || signIn.status === "needs_second_factor") {
      const sent = await run(() => signIn.mfa.sendEmailCode());
      if (sent) {
        setCode("");
        setCodeFor("mfa");
        go("code");
        setNotice(`This looks like a new device. We emailed a code to ${email.trim()}.`);
        setTimeout(() => codeRef.current?.focus(), 0);
      }
      return;
    }
    if (signIn.status === "needs_new_password") {
      go("newpass");
      return;
    }
    setError("Your account needs an extra log-in step that this page does not support yet. Ask an Admin for help.");
  }

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    const shape = !!email.trim() && !EMAIL_SHAPE.test(email.trim());
    const flags = { email: !email.trim() || shape, password: !password };
    setBad(flags);
    if (flags.email || flags.password) {
      setError(!email.trim() && !password ? "Enter your email address and password." : !email.trim() ? "Enter your email address." : shape ? BAD_EMAIL : "Enter your password.");
      (flags.email ? emailRef : passRef).current?.focus();
      return;
    }
    const ok = await run(() => signIn.password({ identifier: email.trim(), password }), "password");
    if (!ok) return;
    await afterFactor();
  }

  function needEmail(message: string) {
    go("password");
    setBad({ email: true });
    setError(message);
    setTimeout(() => emailRef.current?.focus(), 0);
  }

  async function sendSignInCode() {
    if (!email.trim()) return needEmail("Enter your email address first, then choose Email me a code.");
    if (!EMAIL_SHAPE.test(email.trim())) return needEmail(BAD_EMAIL);
    const ok = await run(async () => {
      const made = await signIn.create({ identifier: email.trim() });
      if (made.error) return made;
      return signIn.emailCode.sendCode();
    });
    if (ok) {
      setCode("");
      setCodeFor("signin");
      go("code");
      setNotice(`We emailed a code to ${email.trim()}.`);
      setTimeout(() => codeRef.current?.focus(), 0);
    }
  }

  async function startReset() {
    if (!email.trim()) return needEmail("Enter your email address first, then choose Forgot password?.");
    if (!EMAIL_SHAPE.test(email.trim())) return needEmail(BAD_EMAIL);
    const ok = await run(async () => {
      const made = await signIn.create({ identifier: email.trim() });
      if (made.error) return made;
      return signIn.resetPasswordEmailCode.sendCode();
    });
    if (ok) {
      setCode("");
      setCodeFor("reset");
      go("code");
      setNotice(`We emailed a code to ${email.trim()}. It lets you choose a new password.`);
      setTimeout(() => codeRef.current?.focus(), 0);
    }
  }

  async function resend() {
    setNotice("");
    const ok = await run(() =>
      codeFor === "mfa" ? signIn.mfa.sendEmailCode() : codeFor === "reset" ? signIn.resetPasswordEmailCode.sendCode() : signIn.emailCode.sendCode(),
    );
    if (ok) setNotice("A new code is on its way.");
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    const value = code.replace(/\D/g, "");
    if (value.length < 6) {
      setBad({ code: true });
      setError("Enter the 6-digit code from the email.");
      codeRef.current?.focus();
      return;
    }
    const ok = await run(() =>
      codeFor === "mfa"
        ? signIn.mfa.verifyEmailCode({ code: value })
        : codeFor === "reset"
          ? signIn.resetPasswordEmailCode.verifyCode({ code: value })
          : signIn.emailCode.verifyCode({ code: value }),
      "code",
    );
    if (!ok) return;
    if (codeFor === "reset") {
      go("newpass");
      setTimeout(() => freshRef.current?.focus(), 0);
      return;
    }
    await afterFactor();
  }

  async function submitNewPassword(e: FormEvent) {
    e.preventDefault();
    if (fresh.length < 8) {
      setBad({ fresh: true });
      setError(fresh ? "The new password is too short. Use at least 8 characters." : "Enter a new password.");
      freshRef.current?.focus();
      return;
    }
    const ok = await run(() => signIn.resetPasswordEmailCode.submitPassword({ password: fresh }), "fresh");
    if (!ok) return;
    if (!(await finish())) setError("Your password was changed. Log in with it now.");
  }

  const submitStep = step === "password" ? submitPassword : step === "code" ? submitCode : submitNewPassword;
  // Not a `disabled` button: the app's global rule dims every disabled button, which made this one fade out while it worked.
  const onSubmit = (e: FormEvent) => { if (working) e.preventDefault(); else void submitStep(e); };
  const label = step === "password" ? "Log In" : step === "code" ? "Continue" : "Save password";
  const eye = (
    <button type="button" className="sf-eye" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>
      {show ? "Hide" : "Show"}
    </button>
  );

  return (
    <div className="sf" aria-busy={working}>
      <div className="auth-head">
        <h1 className="auth-product">LaunchPad</h1>
        <p className="auth-welcome">Welcome back</p>
        <p>{LINES[step]}</p>
      </div>

      <div className="sf-step" key={step}>
        {step === "method" ? (
          <div className="sf-methods">
            <button type="button" className="sf-method" disabled={working} onClick={sendSignInCode}>
              <b>Email me a code</b>
              <small>{email.trim() ? `Sent to ${email.trim()}` : "Sent to the email on your account"}</small>
            </button>
            <button type="button" className="sf-method" disabled={working} onClick={startReset}>
              <b>Reset my password</b>
              <small>We email a code, then you choose a new password</small>
            </button>
            {error && <p className="sf-error" role="alert">{error}</p>}
            <div className="sf-links">
              <button type="button" className="linkbtn" onClick={() => go("password")}>Back to log in</button>
            </div>
          </div>
        ) : (
          <form onSubmit={onSubmit} noValidate>
            {step === "password" && (
              <>
                <Field label="Email address*" bad={bad.email}>
                  <input ref={emailRef} type="email" name="identifier" autoComplete="username" autoFocus value={email} aria-invalid={!!bad.email} disabled={working}
                    onChange={(e) => { setEmail(e.target.value.replace(/\s/g, "")); setBad((b) => ({ ...b, email: false })); setError(""); }} />
                </Field>
                <Field label="Password*" bad={bad.password}>
                  <input ref={passRef} type={show ? "text" : "password"} name="password" autoComplete="current-password" value={password} aria-invalid={!!bad.password} disabled={working}
                    onChange={(e) => { setPassword(e.target.value); setBad((b) => ({ ...b, password: false })); setError(""); }} />
                  {eye}
                </Field>
              </>
            )}
            {step === "code" && (
              <CodeBoxes value={code} bad={bad.code} disabled={working} inputRef={codeRef}
                onChange={(v) => { setCode(v); setBad({}); setError(""); }} />
            )}
            {step === "newpass" && (
              <Field label="New password*" bad={bad.fresh}>
                <input ref={freshRef} type={show ? "text" : "password"} autoComplete="new-password" value={fresh} aria-invalid={!!bad.fresh} disabled={working}
                  onChange={(e) => { setFresh(e.target.value); setBad({}); setError(""); }} />
                {eye}
              </Field>
            )}

            {notice && !error && <p className="sf-notice" role="status">{notice}</p>}
            {error && <p className="sf-error" role="alert">{error}</p>}

            <button type="submit" className="sf-submit" aria-disabled={working} data-busy={working ? "true" : undefined}>
              <span>{label}</span>
              <i className="sf-spin" aria-hidden="true" />
            </button>

            {step === "password" && (
              <div className="sf-links">
                <button type="button" className="linkbtn" disabled={working} onClick={() => go("method")}>Use another method</button>
                <button type="button" className="linkbtn" disabled={working} onClick={startReset}>Forgot password?</button>
              </div>
            )}
            {step === "code" && (
              <div className="sf-links">
                <button type="button" className="linkbtn" disabled={working} onClick={resend}>Send a new code</button>
                <button type="button" className="linkbtn" disabled={working} onClick={() => go(codeFor === "mfa" ? "password" : "method")}>Back</button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
