import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { decodeEntities } from "./zohoMail";

/* One email can reach the CRM from several mailboxes: Sal writes a client and copies office@, or a client writes Sal and Pat.
   Zoho gives each mailbox's copy its own message id and its own thread id, so those cannot be compared across mailboxes.

   The key (mailDedupeKey):
   - the RFC Message-ID header, lower-cased, when Zoho's listing carries it (unconfirmed: Zoho's list API documents no such field;
     mailboxSync reads a few likely names and falls back when none is there);
   - otherwise `sender|normalised subject|minute of sending` (subject lower-cased with spaces collapsed; "Re:" is kept, so a reply
     never merges with the message it answers).

   The check (findTwin) is wider than the key, because the two copies of one email carry different times: Sal's Sent copy is
   stamped when he sent it, office@'s Inbox copy when it arrived, and the office sync only has the arrival time. So a row from a
   different Zoho account counts as the same email when it has the same key, or the same sender and normalised subject within
   two minutes. Rows stored before the key existed (every D-064 office row) are matched the same way.

   Limits: two different emails from one sender with the same subject within two minutes, seen in two mailboxes, show once;
   a copy delayed more than two minutes in delivery shows twice; a subject Zoho rewrites in one mailbox shows twice. */

const WINDOW_MS = 120_000;

export function normaliseSubject(subject: string): string {
  return decodeEntities(subject).trim().toLowerCase().replace(/\s+/g, " ");
}

export function mailDedupeKey(m: { messageIdHeader?: string; fromAddress: string; subject: string; sentAt: number }): string {
  const header = m.messageIdHeader?.trim().toLowerCase();
  if (header) return header;
  return `${m.fromAddress.trim().toLowerCase()}|${normaliseSubject(m.subject)}|${Math.floor(m.sentAt / 60_000)}`;
}

/** An existing row for this client that is the same email from another Zoho account. `staffOnly` limits it to rows a person's mailbox stored. */
export async function findTwin(
  ctx: Pick<QueryCtx, "db">,
  clientId: Id<"clients">,
  m: { accountId: string; dedupeKey: string; fromAddress: string; subject: string; receivedAt: number },
  staffOnly = false,
): Promise<Doc<"clientMailMessages"> | null> {
  const other = (row: Doc<"clientMailMessages">) => row.zohoAccountId !== m.accountId && (!staffOnly || row.mailboxUserId !== undefined);
  for (const row of await ctx.db
    .query("clientMailMessages")
    .withIndex("by_client_and_dedupeKey", (q) => q.eq("clientId", clientId).eq("dedupeKey", m.dedupeKey))
    .take(10)) {
    if (other(row)) return row;
  }
  const from = m.fromAddress.trim().toLowerCase();
  const subject = normaliseSubject(m.subject);
  for (const row of await ctx.db
    .query("clientMailMessages")
    .withIndex("by_client_and_receivedAt", (q) => q.eq("clientId", clientId).gte("receivedAt", m.receivedAt - WINDOW_MS).lte("receivedAt", m.receivedAt + WINDOW_MS))
    .take(50)) {
    if (other(row) && row.fromAddress.trim().toLowerCase() === from && normaliseSubject(row.subject) === subject) return row;
  }
  return null;
}
