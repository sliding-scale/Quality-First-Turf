"use client";

/* Settings → Businesses (D-112): every business, each with its logo, contact details, address and licence number, saved on its own
   (all listed since 2026-11-30). An Admin changes them; everyone else sees them as plain text. The name is shown but not edited here: it is tied to code (lib/businessNames.ts). The backend checks every
   field again with the same rules (checkCompanyDetails), so the screen is never the only guard. */

import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import Image from "next/image";
import { useRef, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import { checkCompanyDetails, MAX_ADDRESS, MAX_EMAIL, MAX_LICENSE, MAX_WEBSITE } from "@/convex/crm/lib/companyDetails";
import { brandLogo } from "@/lib/brand";
import { useWorkspace, type BusinessDoc } from "@/lib/clients";
import { cleanEmail, formatPhone } from "@/lib/fields";
import { BusinessesSkeleton } from "./skeletons";
import { useStaff } from "./staff-context";
import { useUI } from "./ui-provider";

export function BusinessesSettings() {
  const ws = useWorkspace();
  if (ws.state === "loading") return <BusinessesSkeleton />;
  if (ws.state === "empty") return <div className="empty-state"><h2>No businesses yet</h2></div>;
  return (
    <div className="fade-in bz">
      <div className="page-head"><h1>Businesses</h1></div>
      <p className="au-lead">Each business&apos;s details head its quotes. The names are fixed.</p>
      {ws.businesses.map((b) => <DetailsForm key={b._id} business={b} />)}
    </div>
  );
}

function DetailsForm({ business }: { business: BusinessDoc }) {
  const staff = useStaff();
  const { toast } = useUI();
  const save = useMutation(api.crm.businesses.saveDetails);
  const [phone, setPhone] = useState(business.phone ?? "");
  const [email, setEmail] = useState(business.email ?? "");
  const [website, setWebsite] = useState(business.website ?? "");
  const [address, setAddress] = useState(business.address ?? "");
  const [license, setLicense] = useState(business.license ?? "");
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState("");
  const phoneRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const websiteRef = useRef<HTMLInputElement>(null);
  const logo = brandLogo(business.slug);

  const checked = checkCompanyDetails({ phone, email, website, address, license });
  const problems = checked.ok ? {} : checked.problems;
  const changed = phone !== (business.phone ?? "") || email !== (business.email ?? "") || website !== (business.website ?? "") || address !== (business.address ?? "") || license !== (business.license ?? "");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setAttempted(true);
    if (!checked.ok) {
      (problems.phone ? phoneRef : problems.email ? emailRef : websiteRef).current?.focus();
      return;
    }
    setSaving(true);
    setServerError("");
    try {
      await save({ businessId: business._id, ...checked.value });
      // Show what was stored (the phone formatted, https:// added) rather than what was typed.
      setPhone(checked.value.phone);
      setWebsite(checked.value.website);
      setAddress(checked.value.address ?? "");
      setLicense(checked.value.license ?? "");
      setAttempted(false);
      toast(`${business.name}: details saved`);
    } catch (err) {
      setServerError(err instanceof ConvexError && typeof err.data === "string" ? err.data : "The details could not be saved. Try again.");
    }
    setSaving(false);
  }

  /** The business-wide site plan editor (D-220): saved on its own, not with the details. */
  const setEditor = useMutation(api.crm.businesses.setSitePlanEditor);
  const [settingEditor, setSettingEditor] = useState(false);
  const editor = business.sitePlanEditor ?? "grid";
  async function chooseEditor(next: "grid" | "sketch") {
    setSettingEditor(true);
    try {
      await setEditor({ businessId: business._id, editor: next });
      toast(`${business.name}: site plan editor is the ${next === "grid" ? "grid canvas" : "old sketch"}`);
    } catch (err) {
      toast(err instanceof ConvexError && typeof err.data === "string" ? err.data : "The site plan editor could not be changed. Try again.");
    }
    setSettingEditor(false);
  }

  const brand = (
    <div className="bz-head">
      <Image className="bz-logo" src={logo.src} alt="" width={logo.width * 2} height={logo.height * 2} />
      <h2 className="bz-name">{business.name}</h2>
    </div>
  );

  if (!staff.isAdmin) {
    return (
      <section className="card bz-one" aria-label={business.name}>
        {brand}
        <dl className="bz-read">
          <div><dt>Phone</dt><dd>{business.phone || "Not set"}</dd></div>
          <div><dt>Email</dt><dd>{business.email || "Not set"}</dd></div>
          <div><dt>Website</dt><dd>{business.website || "Not set"}</dd></div>
          <div><dt>Address</dt><dd style={{ whiteSpace: "pre-line" }}>{business.address || "Not set"}</dd></div>
          <div><dt>Licence number</dt><dd>{business.license || "Not set"}</dd></div>
          <div><dt>Site plan editor</dt><dd>{editor === "sketch" ? "Old sketch" : "Grid canvas"}</dd></div>
        </dl>
      </section>
    );
  }

  const bad = { phone: attempted && !!problems.phone, email: attempted && !!problems.email, website: attempted && !!problems.website };
  return (
    <form className="card bz-one" aria-label={business.name} onSubmit={submit} noValidate>
      {brand}
      <div className="bz-fields">
        <div className={`jwrap${bad.phone ? " bad" : ""}`}>
          <div className="jgroup">
            <label className="fl">
              <input id={`bz-phone-${business._id}`} type="tel" inputMode="tel" autoComplete="off" maxLength={14} placeholder=" " ref={phoneRef} aria-invalid={bad.phone} aria-describedby={`bz-phone-err-${business._id}`} value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} />
              <span>Phone number</span>
            </label>
          </div>
          <div className="err" id={`bz-phone-err-${business._id}`} role={bad.phone ? "alert" : undefined}>{problems.phone}</div>
        </div>
        <div className={`jwrap${bad.email ? " bad" : ""}`}>
          <div className="jgroup">
            <label className="fl">
              <input id={`bz-email-${business._id}`} type="email" autoComplete="off" maxLength={MAX_EMAIL} placeholder=" " ref={emailRef} aria-invalid={bad.email} aria-describedby={`bz-email-err-${business._id}`} value={email} onChange={(e) => setEmail(cleanEmail(e.target.value))} />
              <span>Email</span>
            </label>
          </div>
          <div className="err" id={`bz-email-err-${business._id}`} role={bad.email ? "alert" : undefined}>{problems.email}</div>
        </div>
        <div className={`jwrap${bad.website ? " bad" : ""}`}>
          <div className="jgroup">
            <label className="fl">
              <input id={`bz-website-${business._id}`} autoComplete="off" maxLength={MAX_WEBSITE} placeholder=" " ref={websiteRef} aria-invalid={bad.website} aria-describedby={`bz-website-err-${business._id}`} value={website} onChange={(e) => setWebsite(e.target.value.replace(/\s/g, ""))} />
              <span>Website</span>
            </label>
          </div>
          <div className="err" id={`bz-website-err-${business._id}`} role={bad.website ? "alert" : undefined}>{problems.website}</div>
        </div>
        <div className="field">
          <label htmlFor={`bz-address-${business._id}`}>Address, one part to a line</label>
          <textarea id={`bz-address-${business._id}`} rows={3} maxLength={MAX_ADDRESS} placeholder={"Street\nCity, State ZIP"} value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`bz-license-${business._id}`}>Licence number</label>
          <input id={`bz-license-${business._id}`} autoComplete="off" maxLength={MAX_LICENSE} value={license} onChange={(e) => setLicense(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label htmlFor={`bz-editor-${business._id}`}>Site plan editor</label>
        <select id={`bz-editor-${business._id}`} value={editor} disabled={settingEditor} onChange={(e) => void chooseEditor(e.target.value === "sketch" ? "sketch" : "grid")}>
          <option value="grid">Grid canvas</option>
          <option value="sketch">Old sketch</option>
        </select>
        <small className="muted">Saved as soon as it is changed. With the old sketch chosen, every project&rsquo;s Site plan tab shows the old sketch.</small>
      </div>
      {serverError && <div className="form-error" role="alert">{serverError}</div>}
      <div className="bz-foot">
        <button type="submit" className="btn primary" disabled={saving || !changed}>{saving ? "Saving…" : "Save"}</button>
      </div>
    </form>
  );
}
