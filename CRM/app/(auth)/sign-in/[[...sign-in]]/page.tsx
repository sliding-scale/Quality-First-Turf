import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/sign-in-form";
import { signInTarget } from "@/lib/sign-in-target";

export const metadata: Metadata = { title: "Log in" };

/** Email and password only, with an emailed code as the other way in. People are added by an Admin (and in Clerk), so there is no sign-up and no social login here. */
export default async function Page({ searchParams }: { searchParams: Promise<{ redirect_url?: string | string[] }> }) {
  // Someone who is already logged in never sees this page, however they got here (a typed address, a bookmark, a back button): they go on
  // into the CRM. Clerk would refuse a second log-in anyway ("You're already signed in."). The form below also covers the case where the
  // browser has a session that the server has not accepted yet.
  const { userId } = await auth();
  if (userId) {
    const { redirect_url } = await searchParams;
    const host = (await headers()).get("host") ?? undefined;
    redirect(signInTarget(Array.isArray(redirect_url) ? redirect_url[0] : redirect_url, host));
  }
  return (
    <>
      <SignInForm />
      <p className="auth-note">Access is by invitation. Ask an Admin if you need an account.</p>
    </>
  );
}
