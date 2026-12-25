# Release test matrix

Run unit, integration (test database), browser E2E and manual phone/tablet QA. A passing local starter suite is not production readiness.

| ID  | Scenario                                                   | Expected                                                                              |
| --- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| A01 | Create 2 trays + 1 individual                              | 13500 cents exactly; one no-shrimp tray independently visible                         |
| A02 | Same customer orders different dates                       | Independent snapshots, date filter and correct quantities                             |
| A03 | Missing/ambiguous delivery address                         | Cannot start until confirmed; pickup does not require address                         |
| A04 | Preparation of 2 of 3 items                                | Not ready; only every packed item triggers Ready                                      |
| A05 | Edit packed customized item before load                    | Reset affected item; no silent ready/packing                                          |
| A06 | Partial $25 of $135, later $110                            | Due 110 then 0; independent delivery status                                           |
| A07 | Double tap payment/parallel requests                       | One receipt; no overpayment; conflicting replay rejected                              |
| A08 | Two sessions attempt same Ready order                      | Single atomic claim; second conflict; no duplication                                  |
| A09 | Preview stale order after kitchen reset                    | Start rejects; clear refresh prompt                                                   |
| A10 | Select 3 ready delivery orders while next 2 being prepared | Only selected 3 assigned; new ready orders wait                                       |
| A11 | Provider returns wrong permutation/timeout                 | Warning + manual fallback; no lost stops                                              |
| A12 | Prepaid delivery                                           | $0 due, no extra receipt, advances next stop                                          |
| A13 | Unpaid delivery and partial payment at stop                | Explicit reason, correct balance, report unpaid                                       |
| A14 | Reload/second login during trip                            | Same active trip and exact next stop restored                                         |
| A15 | Skip/return unsuccessful stop                              | Reason recorded; remaining sequence preserved; release only appropriate stock         |
| A16 | End trip with unresolved stop                              | Must resolve/confirm return; delivered orders never rolled back                       |
| A17 | Cash receipts on different day from order                  | Receipt date independent of booked/fulfilled date                                     |
| A18 | Refund or cancel                                           | Audit preserved; reports distinguish net receipts and order sales                     |
| A19 | Midnight Chicago, summer/winter DST                        | Correct business day across UTC boundaries                                            |
| A20 | No valid unlocked session                                  | Cannot access data via API even if UI manipulated; passcode attempts are rate-limited |
| A21 | Network drops during confirmation                          | Not shown as delivered until committed; safe retry                                    |
| A22 | Desktop and iPhone                                         | Clear notes, one-hand-friendly phone view, no horizontal clipping                     |
| A23 | CSV data starting =,+,-,@                                  | Escaped as safe spreadsheet text; correct cents/date                                  |
| A24 | No active trip, then return from last stop                 | Explicit returning state; next ready trip only after end                              |
| A25 | Customer allergy instruction                               | High-visibility flag on order, kitchen, packing/driver views                          |
| A26 | Print one order with multiple customization variants       | Correct unit labels; no customer address/phone on label (phase 2)                     |
| A27 | Logout and PWA cache inspection                            | No private data accessible by unauthenticated user                                    |
| A28 | Today switch while an active trip exists                   | Current trip remains unchanged and visible                                            |

## Required test gates

- npm ci, npm run typecheck, lint, npm test, production build, E2E on staging.
- Test actual Atlas transaction/concurrent update behavior with test DB; not mocks only.
- Test mobile Safari install, navigation handoff, call link, lifecycle/reload. No distracted driving.
- QA owner walkthrough: My creates three orders; completes two; K delivers the two; third becomes ready mid-trip; K ends trip and takes third. Include mixed prepaid/partial/cash and special instructions.
- Devin must report exact commands, outcomes, known defects, environment setup needs, integration/billing assumptions and remaining work. No declaring READY FOR PRODUCTION with blocking defects.
