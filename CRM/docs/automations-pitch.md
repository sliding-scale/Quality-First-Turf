# Automations milestone: what we can pitch

A shortlist for pitching one new milestone to Quality First Turf. It is not a menu of separately priced items. Each line reads **when this happens → the CRM does this**, then why the client should care.

**Status key.** **Ready**: built and switched off (D-216), so it only needs configuring and testing. **Part built**: the data and screens are there, the automatic step is not. **New**: needs building. Items marked *(Jobber)* are things Jobber did out of the box, so the team already expects them.

---

## 1. Suppliers, ordering and stock (the headline)
Nothing here exists in Jobber. It is where the CRM pulls ahead.

1. **Order email to the supplier.** A purchase order (PO: the order the CRM keeps for each supplier delivery) is marked Ordered → the supplier gets an email with the order number, the lines, quantities, delivery address (job site or yard), the date it's needed by and the account number. The branch is chosen from the job's location (the client's own question in D-205, which already put supplier ordering in this milestone). *Part built: purchase orders, suppliers and preferences exist; the email does not.*
2. **Stock updated when an order arrives.** The purchase order is marked Delivered (or a crew lead taps "Received" on their phone, with a photo of the delivery slip) → stock goes up, the job's material readiness turns green, and the project manager is told. Short deliveries leave the missing lines open. *Part built: Delivered already puts goods into stock (D-141); the phone "Received" step and the alert are new.*
3. **Stock used when a job is finished.** The completion sign-off is signed → the job's takeoff quantities come out of stock, with a prompt to fix any that differ. *New.*
4. **Low-stock reorder.** A yard material falls under its reorder point → a draft purchase order is created for the preferred supplier and the office is asked to approve it. *New (needs a reorder point per material).*
5. **Order when a job is won.** A project reaches Preplanning and its takeoff is done → draft purchase orders are created for whatever stock can't cover, grouped by supplier, timed against each supplier's lead time and the install date. *Part built: the suggestion exists; creating the drafts by itself is new.*
6. **Late-delivery chaser.** A purchase order's expected date passes without a delivery → a polite chaser goes to the supplier and the project manager sees a warning on the job. *New.*
7. **Install date at risk.** Materials for a job won't arrive at least N days before its install day → the project manager and scheduler are alerted before the crew is sent. *New.*
8. **Supplier confirmation.** The supplier replies to the order email → the reply is attached to the purchase order and its status moves to Confirmed. *New (reads the Zoho mailbox we already sync).*

## 2. Leads and sales

9. **Instant reply to a new request** *(Jobber)*. A form comes in → the customer gets a thank-you email or text with what happens next, and the salesperson for that area is assigned and notified. *New.*
10. **Booking confirmation** *(Jobber)*. A consultation is booked → confirmation email with date, time and the salesperson's name. *Ready (D-161: held for this milestone).*
11. **Assessment reminders** *(Jobber)*. 1 day before, and on the morning of, a consultation → reminder email or text to the customer. *Ready (D-161: held for this milestone).*
12. **"On my way" text** *(Jobber)*. The salesperson or crew taps On my way → the customer gets a text with an arrival estimate. *New (needs texting live).*
13. **Speed-to-lead alert.** A new request isn't contacted within X hours → the salesperson and then a manager are nudged. *New.*
14. **Quote follow-ups** *(Jobber)*. 2 and 5 days after a quote is sent and still unanswered → follow-up email. *Ready.*
15. **Quote viewed but not signed.** The customer opens the quote link but doesn't sign within 2 days → a task for the salesperson to call (a warm lead). *New.*
16. **Quote expiry.** A quote nears its expiry date → reminder to the customer that prices are held until then. *New.*
17. **Auto-archive stale quotes and requests** *(Jobber)*. 90 days with no answer → archived; project moved to Closed Lost by the three-month rule. *Ready.*
18. **Lost-deal win-back.** 6 to 12 months after Closed Lost → a seasonal "still thinking about your yard?" email. *New.*

## 3. Won jobs, preplanning and construction

19. **Welcome / next-steps email.** Project won → the customer gets what happens next, rough timeline, and who their project manager is. *New.*
20. **Install-day confirmation and reminders** *(Jobber: visit reminders)*. Install days scheduled → customer is told, then reminded 2 days and 1 day before, with what to prepare (gate unlocked, pets in, sprinklers off). *New.*
21. **Work package sent to the crew.** Crew assigned and materials ready → the work package link goes to the crew lead by text or WhatsApp. *Part built: the link exists; sending it by itself is new.*
22. **Daily progress digest to the customer.** Crew posts progress photos → the customer gets one summary at the end of the day. *New.*
23. **Punch list chaser.** Punch items open for more than N days → reminder to the project manager. *New.*

## 4. Invoicing and payments

24. **Invoice on sign-off.** Customer signs completion → the final invoice is drafted (or sent) from the quote, less the deposit. *New.*
25. **Overdue invoice reminders** *(Jobber)*. 1, 7 and 14 days past due → reminder email/text with the pay link; then a task for the office. *New.*
26. **Payment receipt and thank-you** *(Jobber)*. A payment is recorded → receipt to the customer, balance updated, job closed when it reaches zero. *New.*
27. **QuickBooks sync.** Invoice created or payment recorded → it appears in QuickBooks with no re-typing (D-120). *New; already on the Milestone 5 list, can be bundled here.*
28. **Installer and crew cost roll-up.** Job closed → labour and material costs are totalled against the quote and a profit-per-job line lands on the dashboard. *Part built: job costs exist (D-095); the automatic roll-up and report are new.*

## 5. After the job: reviews, referrals, repeat business

29. **Review request** *(Jobber: Reviews)*. 3 days after sign-off → "how did we do?" email/text; happy customers are sent to Google, unhappy ones to the office first. *New.*
30. **Referral ask.** After a 5-star reply → a referral message with a link the customer can share. *New.*
31. **Care guide.** Job complete → turf care instructions for their product (brushing, infill, pet care) and warranty details. *New.*
32. **Anniversary check-up.** 1 year after install → offer a turf grooming / maintenance visit; creates a request if they accept. *New.*

## 6. The team

33. **Stuck-project alerts.** A project sits in one stage longer than that stage's limit → the owner of the stage is told. *New.*
34. **Task hand-offs.** A stage change → the next team's tasks are created and assigned (e.g. Preplanning → "Measure takeoff", "Book crew"). *Part built: `moveStage` already triggers tasks; per-stage task templates the client edits are new.*

## 7. Building blocks the client controls

35. **Custom automation builder** *(Jobber)*. When this happens → and only if → then do this, set up by an Admin. *Ready (D-071).* This milestone widens it: more triggers (deposit paid, purchase order ordered/delivered, sign-off, invoice overdue) and more actions (text, create a task, create a purchase order, notify a teammate).
36. **Editable templates and a sending switch.** Every email and text above has a template the office can edit, with Log only / Test address / Live per business. *Ready (D-065, D-127).*

---

## How to frame it for the client
- **Lead with section 1.** "Mark it ordered and the supplier has it; mark it delivered and the stock and the job update themselves." Jobber never did this, so it's a reason to move, not a copy of what they had.
- **Then the Jobber parity items** (booking confirmations, reminders, follow-ups, invoice reminders, review requests) so nobody loses anything when Jobber is switched off.
- **Then reviews and repeat business** (section 5): those bring in money, so the milestone pays for itself.

**Needs before some of these can go live:** texting registration (Twilio, Q-006) for every text item; the Zoho Mail send scope for every email item; a reorder point per material for item 4; the suppliers' order email addresses and account numbers for items 1 and 6 (editable in Settings > Suppliers, D-140, so not a question for the client).
