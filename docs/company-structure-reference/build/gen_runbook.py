# -*- coding: utf-8 -*-
import area11, re, textwrap

OUT = "/root/mycountrymobile-web/docs/company-structure-reference/03-company-setup-runbook.md"

L = []
L.append("# Company setup runbook\n")
L.append("The order to stand up a new company account end to end. Each step lists what must")
L.append("already exist, who performs it, what it creates, and how to prove it worked before")
L.append("moving on. Derived from Area 11 of the reference workbook.\n")
L.append("**Read this first.** Two steps do not sit where their number suggests:\n")
L.append("- **Number porting (Step 4) starts on day one**, in parallel with Steps 1-3. Project")
L.append("  ports of more than 100 numbers take three to four weeks. It is the critical path and")
L.append("  the usual reason a go-live date slips.")
L.append("- **Roles and divisions (Step 2) are designed before objects are created.** Putting an")
L.append("  object in the right division at creation is free; moving it afterwards is per-object")
L.append("  work, one object type at a time.\n")
L.append("---\n")

for row in area11.ROWS:
    title = row["B"]
    how = row["H"]
    # split the verification sentence back out
    if "  VERIFY:" in how:
        steps, verify = how.split("  VERIFY:", 1)
    else:
        steps, verify = how, ""
    prereq = row["I"].split("Prerequisite:",1)[1].strip() if "Prerequisite:" in row["I"] else "-"
    L.append(f"## {title}\n")
    L.append(f"{row['C']}\n")
    L.append(f"- **Prerequisite:** {prereq}")
    L.append(f"- **Performed by:** {row['G']}")
    L.append(f"- **Creates:** {steps.strip()}")
    L.append(f"- **Verification:** {verify.strip()}")
    L.append(f"- **Watch out for:** {row['K']}")
    L.append(f"- **Depends on / feeds:** {row['M']}\n")

L.append("---\n")
L.append("# Go-live checklist\n")
L.append("Nothing goes live until every line is ticked by a named person on a named date.")
L.append("Items marked **STOP** are go/no-go: a failure blocks the cutover.\n")

CHECK = [
 ("Identity and access", [
   ("STOP", "At least two company admins exist, and both have signed in independently."),
   ("STOP", "MFA challenges on sign-in for a non-SSO account. The MFA exception list is empty, or every entry has a named owner and an expiry date."),
   ("", "Password policy or SSO-only enforcement is set, and local passwords no longer work if SSO-only was intended."),
   ("", "A test user with a scoped role can reach exactly the screens intended, and no others."),
   ("", "A scoped admin cannot grant a role outside their own scope."),
   ("", "Session inactivity timeout is set, and someone knows where the universal-logout control is."),
 ]),
 ("Emergency calling", [
   ("STOP", "A test emergency call, arranged in advance with the local dispatch centre, reached the right centre with the right address."),
   ("STOP", "The emergency number dials directly, with no prefix or access code, from a desk phone, the desktop app and the mobile app."),
   ("STOP", "Every site has a validated emergency address, including floor or suite detail where the building has more than one floor."),
   ("STOP", "Every remote worker has a personal emergency address that is their own, not a silently inherited office address."),
   ("", "Contact-centre agents without a direct number are identified, and it is known and accepted which address they will present."),
   ("", "Every desk phone, room phone and analogue device has been physically located and its address confirmed against the record."),
   ("", "On-site notification of an emergency call is configured and a named recipient has confirmed receipt in a test."),
   ("", "Where a bring-your-own carrier is used, that carrier has confirmed it provides emergency service for these numbers' locations."),
 ]),
 ("Numbers", [
   ("STOP", "All ports have a firm order commitment date from the losing carrier, or have completed."),
   ("STOP", "The number inventory export reconciles to the numbers actually in use, with no unaccounted numbers."),
   ("", "Every number shows the correct site, location and emergency capability in the export."),
   ("", "Caller ID name requests have been submitted and carrier lead time has elapsed."),
   ("", "The reserved-number pool is understood and the caller experience for reserved numbers is set deliberately."),
 ]),
 ("Call handling", [
   ("STOP", "An external call to the main number reaches the intended people during business hours."),
   ("STOP", "An external call outside business hours follows the intended out-of-hours path."),
   ("STOP", "An outbound call to a real external mobile connects with audio in both directions."),
   ("", "A holiday rule has been tested by temporarily setting today as a holiday."),
   ("", "Each department or queue number reaches the right team by the intended distribution method."),
   ("", "Every line's timezone has been checked on the line itself, not assumed from the office."),
   ("", "Any department created by duplication has had its excluded fields re-checked - retention policy, holidays, timezone, caller ID, call blocking."),
 ]),
 ("People and devices", [
   ("STOP", "Every user has signed in at least once, so no unclaimed active accounts remain."),
   ("", "Invitations are arriving and not being filtered as spam; the sending domain is allowlisted."),
   ("", "A sample user can call out, be called on their direct number, and reach an internal extension."),
   ("", "Every device registers and can dial out."),
   ("", "Analogue and life-safety endpoints - lift phones, fire panels, door entry - have been tested individually."),
   ("", "Hot-desking has been tested, including that the guest session expires."),
   ("", "Voicemail greetings are recorded, not left at the system default."),
 ]),
 ("Governance", [
   ("STOP", "A retention policy is set at the top level and inherited by every department, contact centre and user."),
   ("", "A test configuration change appears in the audit log with the correct actor."),
   ("", "Audit events are being streamed or exported somewhere that outlives the in-product window."),
   ("", "Named recipients receive administrative notifications and have confirmed receipt."),
   ("", "A configuration export has been taken and stored as a rollback position."),
   ("", "The offboarding process is written down, including the data-export deadline and the number-quarantine rule."),
 ]),
]

for section, items in CHECK:
    L.append(f"## {section}\n")
    for flag, text in items:
        mark = "**STOP** " if flag else ""
        L.append(f"- [ ] {mark}{text}")
    L.append("")

L.append("---\n")
L.append("*Sources for every step are in the Sources column of sheet `11 Setup order` in")
L.append("`company-structure-reference.xlsx`.*")

open(OUT,"w").write("\n".join(L)+"\n")
print("wrote", OUT, len("\n".join(L)), "chars")
