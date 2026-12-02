# Countersigning: the company signs the contract digitally too (2026-12-02)

**Approved with changes by the user (2026-12-02) and built on dev.** Changes to the first draft below: **no ordering**: the client or the company may sign first, all that matters is that both signatures are there; moving to Closed Won (and so Preplanning) stays **manual**, and the "Close as won" pop-up still shows, with its optional invoice upload; only Admin and Office may sign for the company for now (the user is not sure yet); signed quotes already on dev must be countersigned before Closed Won (tested). Where the text below says "the client signs first", read "either side first". The company signing first does not approve the quote or move the project; the client's signature still does.

## Intent
The client asked (call of 2026-12-01) for both signatures to be taken digitally, like DocuSeal. Today only the client signs: on their link ("Approve and sign") or on a staff device ("Collect Signature"). The company never signs, and Closed Won only checks that the quote is signed or that a signed contract was uploaded.

**Decided by the user (2026-12-02):** the client signs first. **Office or Admin** then countersigns. The contract is then **complete** and the project **can move on to Preplanning**.

## Goals
- A contract is complete only when the client and the company have both signed in the CRM.
- Office and Admin can countersign in two taps; nobody else can.
- Both signatures, names and times show on the estimate and on the client's link, and are in the quote's history.

## Non-goals
- No sealed PDF file or e-mail certificate like DocuSeal's. "Print or Save PDF" from the browser stays. (A server-built PDF is a later step.)
- No signing of other documents (May's concrete contract and thermal disclaimer templates) yet; they come once those templates are loaded.
- No change to the deposit rule or to the upload of a paper contract.

## Anti-goals
- A countersignature must never be possible before the client has signed, twice, or by a Sales or Project Manager login.
- Existing signed quotes must not silently stay "complete" without the company's signature.

## Design
1. **Data (additive, `quotes`):** `countersignedBy` (name typed), `countersignedByUserId`, `countersignatureImageId`, `countersignedAt`. The client's fields are unchanged.
2. **`quoteFlow.countersign`:** requires the Quotes module at edit level and an **Admin or Office** role (my call: the Office preset already means "everything except team and settings"; a Sales login is refused). Refused unless the quote is Approved and client-signed, and refused if already countersigned. Saves the picture and name, logs a `countersigned` event in the quote's history. A client who asks for changes after signing resets both signatures (the existing reset of an approved quote, `quoteFlow` line ~154, clears them together).
3. **Closed Won (`pipeline.requirements`):** a signed quote counts only when it is also countersigned. The reason shown is a new code, `needs_countersign`, with a button to open the quote. An uploaded signed contract still counts, so paper and legacy jobs keep working.
4. **Moving on (my assumption, correct me):** countersigning marks the contract **Complete**; the project then moves to Closed Won as today, which hands it to Preplanning by itself. The move stays manual because the deposit must also be recorded; the Closed Won dialog shows the contract ticked. It does not move by itself.
5. **Screens:** the quote page shows "Waiting for the company's signature" with a **Countersign** button (Office and Admin) after the client signs, using the same signature pad as Collect Signature, the name starting as the signed-in person's. The estimate's acceptance block shows both signatures. The client's link shows "Signed by you; waiting for Quality First Turf" and then "Complete". The project's contract row gets a state, "Awaiting countersignature". Office and Admin get a bell notification when a client signs.
6. **Tests:** Sales refused, before client signature refused, twice refused, Closed Won refused until countersigned and allowed after, upload path unchanged, reset clears both.

## Approaches considered
- **A (chosen):** a second signature on the same quote record. Smallest change, uses the signature pad, files and history that exist.
- **B:** a separate "contract" record with a list of signers and an order, which is what DocuSeal does. Right if many documents or more than two signers are coming; more than is needed now.
- **C:** keep the single signature and upload the company-signed paper. Already works; not what the client asked for.

## Left to the builder
Wording of the banners, the bell text, and the exact placement on the estimate.

## Open
The old "contract upload or signature save error" could not be reproduced from the logs. Its exact message is wanted; the upload path stays as it is.
