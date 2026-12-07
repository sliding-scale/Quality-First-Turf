"use client";

/* The customer form's questions answered on site for services added there (D-181), under the customer's own answers on the request's
   Services & Project Details card and on the project's Overview. Read only: they are changed on the Visit tab. */

import { quoteDateTime } from "@/lib/format";

export type SiteOverview = { fields: { label: string; value: string }[]; savedAt: number; savedByName: string } | null;

export function SiteAnswers({ site }: { site: SiteOverview }) {
  if (!site) return null;
  return (
    <div className="rq-site">
      <h3 className="rq-qa-head">Added on site</h3>
      <p className="muted rq-site-note">From the visit worksheet, last saved by {site.savedByName} on {quoteDateTime(site.savedAt)}. Change them on the Visit tab.</p>
      <div className="rq-qa">
        {site.fields.map((f, i) => (
          <div key={i} className="rq-qa-row">
            <div className="rq-label">{f.label}</div>
            <p className="rq-text">{f.value || "—"}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
