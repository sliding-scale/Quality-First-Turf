/* The one set of Zoho permissions asked for when a person connects (Calendar, Mail and WorkDrive share one grant).
   Final list, checked against Zoho's docs where reachable: ZohoMail.accounts.READ is confirmed in Zoho Mail's OAuth page; the other names follow
   Zoho's "Service.scope.Operation" pattern and the names the Mail and WorkDrive API pages use, and still need one real grant to prove them
   (Zoho answers an unknown scope with invalid_scope on the Connect screen, so a wrong name shows at once). Nothing was added or dropped. */
export const ZOHO_SCOPES = [
  "ZohoCalendar.calendar.READ",
  "ZohoCalendar.event.ALL",
  "ZohoMail.accounts.READ",
  "ZohoMail.folders.READ",
  "ZohoMail.messages.ALL",
  "ZohoMail.attachments.READ",
  "WorkDrive.team.READ",
  "WorkDrive.teamfolders.ALL",
  "WorkDrive.files.ALL",
  "WorkDrive.workspace.ALL",
  "ZohoFiles.files.ALL",
].join(",");
