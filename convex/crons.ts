import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("purge expired sales sessions", { hours: 1 }, internal.sales.mutations.purgeExpired, {});

crons.interval(
  "sync consultations from Jobber",
  { minutes: 10 },
  internal.projects.consultation.syncAll,
  {},
);

// Read-only. Pulls new Inbox and Sent mail for office@qualityfirstturf.com and keeps filling history while any remains (D-064).
crons.interval("sync Zoho mailbox into client profiles", { minutes: 3 }, internal.crm.zohoMailSync.syncBatch, {});

// Pipeline automations (D-065): quote follow-ups and auto-archive. Sends nothing and changes nothing while a business is in "log only" mode.
crons.interval("run pipeline automations", { minutes: 15 }, internal.crm.automations.tick, {});

// Custom automations an Admin built (D-071). Same sending mode as above: nothing is sent or changed while a business is "log only".
crons.interval("run custom automations", { minutes: 15 }, internal.crm.customAutomations.tick, {});

// Zoho Calendar mirror (D-069): reads each connected person's calendar and sends what the CRM has changed. Does nothing until someone connects.
// Every minute (D-124): Zoho Calendar has no push or webhook, so this is as quick as it gets; opening the Schedule also reads your own at once.
crons.interval("mirror Zoho calendars", { minutes: 1 }, internal.crm.calendarSync.pullAll, {});

// QuickBooks (D-242): refreshes each connected company's tokens so the connection never lapses. Does nothing until someone connects.
crons.interval("refresh QuickBooks connections", { hours: 24 }, internal.crm.quickbooks.refreshAll, {});

// Zoho mail compose attachments that were never sent are removed after 24 hours.
crons.interval("sweep unsent mail uploads", { hours: 1 }, internal.crm.mailbox.sweepUploads, {});

// Client mail from each person's own Zoho mailbox (design 2026-12-18, section 3). office@ stays with the sync above. Does nothing until someone connects.
crons.interval("sync client mail from staff mailboxes", { minutes: 3 }, internal.crm.mailboxSync.tick, {});

// Copies project uploads kept in Convex into each project's WorkDrive folder (design 2026-12-18, section 7). Reads the source tables only and
// never deletes a Convex file. Does nothing until an Admin starts copying on the WorkDrive page.
crons.interval("copy project uploads to WorkDrive", { minutes: 10 }, internal.crm.driveCopy.tick, {});

export default crons;
