"use client";

/* The customer's site plan page (D-218), at /plan/<secret link>. No sign-in: the link is the key. Its own document, separate from the quote:
   the plan sheet and the office's final designs, with Print. */

import { ConvexProvider, ConvexReactClient, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { FinalDesigns, SitePlanSheet } from "./site-plan-sheet";
import { SitePlanSheetSkeleton } from "./skeletons";

const url = process.env.NEXT_PUBLIC_CONVEX_URL;
const convex = url ? new ConvexReactClient(url) : null;

export function ClientSitePlanApp({ token }: { token: string }) {
  if (!convex) return <main className="cq"><p>This page is not set up.</p></main>;
  return (
    <ConvexProvider client={convex}>
      <ClientSitePlan token={token} />
    </ConvexProvider>
  );
}

function ClientSitePlan({ token }: { token: string }) {
  const page = useQuery(api.crm.clientSitePlan.get, { token });
  if (page === undefined) return <main className="cq cq-plan"><SitePlanSheetSkeleton /></main>;
  if (page === null) {
    return (
      <main className="cq">
        <div className="cq-card cq-center">
          <h1>This link is not valid.</h1>
          <p>Please ask the office for a new link.</p>
        </div>
      </main>
    );
  }
  return (
    <main className="cq cq-plan fade-in">
      <div className="cq-plan-bar no-print">
        <button type="button" className="btn" onClick={() => window.print()}>Print</button>
      </div>
      <div className="sps-print">
        <SitePlanSheet sheet={page.sheet} />
        <FinalDesigns designs={page.designs} />
      </div>
    </main>
  );
}
