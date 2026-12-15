# The Glizz Lounge POS — Project status

Last updated: 16 Nov 2026

## Where we are
- Phases 0 to 6 built (foundation, ordering, stock, reconciliation, purchasing, owner reports).
- **2 Nov 2026: workflow change to captain orders (migration 022 + app).** The old queue, payment and cash hand-in screens are gone from the app.
- **2 Nov 2026: stock sheet (migration 023 + app).** The accountant downloads the Excel stock sheet (Stock > **Stock sheet**), types the first stock take in the Opening stock column and uploads it. See "Stock sheet" below.
- **6 Nov 2026: Upload delivery (migration 024 + app).** Purchasing > **Upload delivery**: pick supplier, type the delivery note number, upload the Excel delivery sheet (Item Name, Qty, Price paid, handwritten selling price). Lines are matched to drinks (changeable, or add as new); one press records stock with cost, adds new drinks and updates selling prices. 024 was tested on a throwaway Postgres 16.
- **6 Nov 2026: categories (migration 025).** Every drink is put in its category from the upstairs counter stock list (Beers, Brandy, Cognac, Gin, Liquor, Rum, Whiskey, Wines …); drinks from migration 019 that sat in Spirits etc. are moved. New drinks on a delivery get a suggested category.
- **7 Nov 2026: manager side on phones.** Below 768px wide the sidebar becomes a slide-in menu (hamburger button; theme and Sign out live in it), the top bar is compacted, wide tables scroll sideways, and fixed-width boxes shrink to the screen. Computers and terminals are unchanged.
- **7 Nov 2026: Bluetooth printing (58mm P58E).** Print screen: Connect Bluetooth printer (Chrome on Android) or Print with RawBT app. Slips use 32 columns on 58mm. Not tested on a real printer yet. See TERMINAL_SETUP.md.
- **8 Nov 2026: Print stock sheet (managers).** Stock > Print stock sheet: pick the date and which categories, optionally fill Opening stock from the system, and print the handwritten sheet (name, price, blanks for Opening / Issued / Count) on the 80mm USB printer. Without a connected printer it opens the print window. No SQL.
- **9 Nov 2026: store -> counter (migration 028).** Deliveries are received into the Store (count checked against the invoice). Stock > Issue to counter moves stock to the counter that waiters sell from; shows store and counter quantities side by side, flags COUNTER LOW, keeps a history. Run 028.
- **11 Nov 2026: managers-only void (migration 035 + app).** Waiters no longer have a Void button; `request_void` needs `approval.grant`. Requests already sent stay in Approvals.
- **11 Nov 2026: Bookkeeping screen (migration 037 + app).** Reports > Bookkeeping (permission `report.profit`): worth of all stock bought, remaining stock at cost and at selling price, profit to expect, lost/other, per-drink table with category filter, search and CSV; plus profit and loss for any period using the same `report_profit` as Owner reports. Run 037 first. Cost is the latest delivery price, so drinks with no cost or price are flagged.
- **16 Nov 2026: void one item or the whole receipt (migration 046 + app).** My orders (manager only; 049 later opened item voids to the counter): **Void item** on any line, **Void whole slip**, and **Void whole receipt** (every live slip of the order at once). A voided line is struck through, the bar stock for it goes back, the station gets a VOID slip for just that line (**Print VOID slip** beside it), and it leaves sales, the waiter's day total and the reports. Voiding the last line of a slip voids the slip. Owner reports > Sales log > Voids lists items and slips. Run 046 after 041 and 044.
- **16 Nov 2026: manual trading day (migration 047 + app).** The automatic 08:00 rollover is gone. The day stays open until the accountant or manager presses **End trading day** (Reconciliation > Day close); everything after goes into the next day. The ended day can still be cleared and closed. A day must be ended before its close can be submitted. The top bar shows "open since". Run 047 after 046. History keeps its old dates.
- **16 Nov 2026: clearance Save and Clear (migration 048 + app).** Reconciliation > Waiters: **Save** keeps what has been received so far (cash, M-Pesa, tick, note) without clearing the waiter, shown as "Part paid"; open the waiter later, type the new totals, Save again, then **Clear** when it is all in. Re-opening a cleared waiter brings the cleared amounts back as saved progress. Run 048 after 044 and 046 (it keeps the manager self-clear rule).
- **20 Nov 2026: the counter can void items (migration 049 + app).** New permission `order.void`, given to Bartender (the counter) and Manager, not waiters. Counter staff see **Void item** on every line in My orders (all waiters' receipts for the open day) and apply it at once: the item's stock goes back to the bar and it leaves sales, the waiter's total and the reports, logged under the counter person's name. Voiding a whole slip or whole receipt stays manager-only. Run 049 after 046. To change who may void items, change `order.void` in role_permissions.
- Next: run 024 and 025, then 022 and 023 in Supabase, test on the three terminals, then the UI polish pass and Phase 7.

## How a sale works now
1. The waiter picks a table (or Takeaway / Bar sale), keys the order and taps SEND & PRINT.
2. The system records the sale at that moment and prints, on that terminal: one **customer receipt** (everything) and one **captain order** per station: **Bar** (drinks), **Choma zone** (all meat: wet fry, dry fry, choma), **Restaurant** (everything else, e.g. ugali).
3. The waiter carries each captain order to its station. Stations serve from the paper; nobody signs in to press Serve.
4. Bar stock drops automatically when the order is sent. A bartender can sell directly (Bar sale) and also gets a captain order for reconciliation.
5. No cash / M-Pesa / split is recorded in the system. Waiters keep their own book of M-Pesa codes.
6. Wrong or cancelled order: waiter taps Void in **My orders** and gives a reason, a manager approves in **Approvals**, bar stock goes back, and the waiter prints the **VOID slip** for the station. A manager voiding does it at once.
7. Day end: the accountant ticks off the collected captain orders in **Reconciliation** (anything not ticked is an exception), then counts the bar in **Bar stock**.
8. Owner reports still show who sold what and when: **Owner reports > Sales log**, plus the existing sales, profit and stock reports.

**Station routing uses each product's station.** Meat products must have station "Choma"; kitchen and no-station products print on the Restaurant slip. Check this in Products & prices.

## Stock sheet (first stock take and the weekly reconciliation)
- The Excel file is `public/Glizz-Lounge-Stock-Sheet.xlsx`, built from the paper sheet: 272 drinks in 16 categories, no quantities. Rebuild it with `python3 tools/make_stock_sheet.py` after editing `tools/stock_sheet_products.json` (needs `pip install openpyxl`).
- One row per drink. Columns A to D are what the app reads: Category, Product, Price (optional), Opening stock. Then for each day Mon to Sun: **Opening, Issued, Sold, Expected, Count 8am, Variance**, and week totals. Expected = Opening + Issued - Sold. Variance = Count - Expected (red short, amber over). Each day's Count becomes the next day's Opening.
- **Upload (app):** Stock sheet screen > Upload filled sheet. It is checked first, then Load records opening stock into the Main Bar. New drinks are added (Bar station); drinks already in the catalogue are left alone; a drink that already has opening stock is skipped, so a second upload cannot double the stock. Any bad row stops the whole upload and is listed.
- New permission `stock.import` (manager and accountant). People already signed in must sign out and in again.
- If 019 was run, drinks with the same name are matched, but different spellings (e.g. "KC Smooth 250ml" and "K C SMOOTH 250ML") become two products. Skip 019 if this sheet is the real catalogue.
- **Printing:** A4 portrait, one day per set of pages (55 drinks a page, 5 pages a day, rows tall enough to write on). Pages 1-5 Monday, 6-10 Tuesday ... 31-35 Sunday, 36-40 week totals. Print one day with Print Pages; print the whole week by printing all 40. Page numbers move if drinks are added or deleted.
- Sold has to be typed in from the POS sales report; it is not filled automatically yet. Only the first stock take is uploaded; the daily columns are used in Excel.

## Decisions made
| Decision | Value |
|---|---|
| Stack | React + TypeScript + Vite + Tailwind, Supabase (Postgres, Auth, Edge Functions, Realtime) |
| Trading-day rollover | Manual: End trading day button (since 16 Nov 2026; before that 05:00 Africa/Nairobi) |
| Payments when offline | Blocked (online only) |
| Billable trigger | Lines bill when SERVED (food and drinks) |
| Liquor custody deducted | When served |
| Bartender collects payments | Off by default (per-person override) |
| VAT / service charge | Unset until rates are confirmed |
| Terminals | T1 Kitchen+Choma, T2 Bar A, T3 Bar B; manager/accountant use the office browser |
| Staff sign-in | Terminals: staff ID + 6-digit PIN. Office: email + password (MFA to add later) |
| Staff IDs | Upper-case, case-insensitive (W001, B001, K001, C001, A001) |
| Station "none" products | Recorded as served immediately (nothing to prepare) |
| Auto-lock | 30 s idle on order screens, 5 min on kitchen/choma/bar queues, and after Send |

## Supabase project
- URL: https://panjzmitobrqmqzdpkvb.supabase.co
- Manager account: staff ID M001 (office login with email + password)
- Secrets (service-role key, database password) are never put in the app or in chat.

## SQL files (run in this order in the Supabase SQL Editor)
| File | Status | Purpose |
|---|---|---|
| 001_foundation.sql | Run | Tables, ledgers, views, payment RPC, baseline RLS |
| 002_phase1.sql | Run | Permissions and roles seed, PIN functions, terminals, demo tables, catalogue import RPC |
| 003_rls_reads.sql | Run | RLS everywhere, read policies, safe views |
| 004_profile_rpcs.sql | Run | my_profile, list_staff, set_staff_active |
| 005_phase2_ordering.sql | Run | open_tab, submit_order, claim_item, update_item_status, station_queue, tab_cards, Realtime |
| 006_demo_catalogue.sql | Run | 11 fake products across bar, choma, kitchen (all flagged is_demo) |
| 018_go_live_reset.sql | NOT run yet | One-time go-live reset: clears test sales/stock/audit data and demo products. Back up first; set confirm to RESET to run |
| 019_load_catalogue_and_opening_stock.sql | NOT run yet | Loads the 38 real products (no prices yet) and opening stock from the 02/10/2026 delivery sheet. Run after 018; safe to re-run |
| 020_products_admin.sql | NOT run yet | Database functions behind the Products & prices screen (list, save prices, rename/hide, add product). Needs catalogue.manage |
| 021_tables_30.sql | NOT run yet | Replaces the 12 demo tables with the real 30 tables (1 to 30). Safe to re-run |
| 022_captain_orders.sql | NOT run yet | Captain-order workflow: submit_sale, captain_orders, voids, slip reconciliation, sales log report. Run after 021. Safe to re-run. Close any old open tabs first |
| 025_categorise_drinks.sql | NOT run yet | Moves each drink into its stock-list category (names on the list only; nothing else changes). Run after 024. Safe to re-run |
| 024_delivery_sheet_upload.sql | NOT run yet | `receive_delivery_sheet`: records a supplier delivery from Excel (stock + cost, new drinks, selling prices). Run after 023. Safe to re-run |
| 023_stock_sheet_import.sql | NOT run yet | Stock sheet upload: `stock.import` permission and `import_stock_sheet` (adds drinks, loads opening stock once). Run after 022. Safe to re-run |
| 035_managers_only_void.sql | NOT run yet | `request_void` now requires manager permission (`approval.grant`); waiters can no longer void |
| 046_void_single_item.sql | NOT run yet | `request_void_item`, `request_void_order`; slips carry per-line void flags; voided lines leave the waiter totals and sales log |
| 047_manual_trading_day.sql | NOT run yet | `trading_days`, manual `end_trading_day`, `current_trading_day`; `business_date()` follows it; close cannot be submitted for an open day |
| 049_counter_void_item.sql | NOT run yet | `order.void` permission (bartender, manager); `request_void_item` needs it; counter sees all receipts |
| 048_clearance_save_progress.sql | NOT run yet | `save_waiter_progress` + saved progress on the waiter sheet; clear and re-open keep it in step |
| 037_bookkeeping_report.sql | NOT run yet | `report_bookkeeping()`: read-only stock worth, remaining, expected profit per drink for the Bookkeeping screen. Needs 016 and 022 |

## App (repo root)
- Office login and terminal PIN login; home shows only the buttons each role may use
- Take orders: tables / takeaway / bar sale, product grid, notes, SEND & PRINT (double-tap protection, offline NOT SENT retry that prints when back online)
- My orders: today's orders, reprint receipt or slips, ask for a void, print VOID slip
- Approvals (manager): stock-outs and order voids
- Reconciliation: captain orders tick-off and day close
- Bar stock, Stock room, Purchasing, Cash expenses, Reports & sign-off, Owner reports (with Sales log), Products & prices, Staff

## Known limits and open items
- The old payment, queue and cash hand-in database functions are kept (unused) so old test data stays readable. The app no longer calls them.
- Cash/M-Pesa views in the database stay empty from now on; the Cash, M-Pesa & credit owner report is hidden.
- A table that still has an OLD open tab (from before 022) cannot take a new order until a manager closes that tab.
- Captain orders print at the waiter's terminal only (decided). If the printer is not connected, each slip can be printed through the browser print window one at a time.
- NOT SENT retries only run while that waiter is signed in.
- Cancelling an accepted item needs the approval flow (Phase 3/4).
- Item notes, favourites ordering and the bar direct-sale screen are not built yet.
- Products & prices screen (office, Admin group) is built: edit prices, rename, hide, add. The CSV/Excel catalogue import screen is still not built (the import RPC exists).
- Two npm audit warnings to review in Phase 7.
- Three shared terminals will bottleneck on a busy night; a fourth device is advised.
- Real catalogue, prices, opening stock and staff list are needed before the Phase 4 pilot.
- Testing two people at once needs separate browser profiles or an incognito window.

## Later
Phase 7 production readiness · UI polish pass

## 9 Nov 2026 — waiter sales
- "My sales" (waiters): own sales today / this week / this month, per-day list, what they sold most. Run 029.
- "Waiter sales" (manager, accountant; needs report.sales): all waiters ranked, with what each sold most, per-day figures, CSV.
- **9 Nov 2026: go-live move (migration 030).** One-time: moves every drink's counter balance to the store (counter = 0). Then Issue to counter drink by drink. Run 030 once, before the first issue.
- **10 Nov 2026: restaurant + choma menu (migration 034).** Loads the GLIZZ Lounge Ndagani menu (79 items): kitchen items on the Kitchen station, Mbuzi choma on the Choma station; existing items with the same name (e.g. Mukimo) are updated, other old choma items are switched off.
- **13 Nov 2026: clear each waiter (migration 041).** Reconciliation > Waiters tab: every waiter with what they sold on the day, then cash handed over + M-Pesa total from the till phone (tick "every M-Pesa code confirmed"), difference needs a reason, then Clear. A manager can re-open with a reason. Day close lists waiters not yet cleared. Run 041 first, then merge.
- **13 Nov 2026: day summary for filing.** Reconciliation > Waiters: "Print / save as PDF" (A4: totals, per-waiter cash / M-Pesa / result, everything sold, what each waiter sold, signature lines; choose "Save as PDF" in the print window to download) and "Download for Excel" (CSV). Uncleared waiters are flagged on the page. No SQL needed.
- **13 Nov 2026: counter warning on the selling screen (migration 042).** A drink with nothing on the counter shows a red "None on counter" tag; an order line that needs more than the counter has shows a red note; sending asks "Send anyway?". It only warns, never blocks. Run 042 first, then merge.
- **13 Nov 2026: Trends report (migration 043).** Reports > Trends: weekly and monthly drink profit (sales, cost, profit, change vs previous), best / worst drinks by profit, best sellers, drinks in stock that did not sell, and waiters whose shortages repeat (short on 2+ cleared days; fills in from the Waiters clearing tab). Profit needs report.profit (accountant); the waiter shortages need recon.view_all (manager, accountant). Run 043 first, then merge.
- **21 Nov 2026: gate passes (migration 050).** Manager sets the night's entry amount (e.g. KES 500), sells passes at the gate (cash, or M-Pesa with the code) and prints each on the handheld printer with a unique 6-digit code. At the counter, "Redeem gate pass": type the code, apply the value of the drinks served (one or several times) against the waiter whose order it covers. Valid on the night sold only; cancel unused passes with a reason. Waiter clearing takes passes off what a waiter must hand in (short = sales - passes - cash - M-Pesa); the printed day summary shows them. Run 050 first, then merge.

- Reprints are manager-only: waiters and the counter can no longer reprint a receipt or captain slip (My orders buttons removed; the Sale screen allows each paper to print once for them). VOID slips still print once. No SQL to run.
- Issue to store (migration 051): new stock is put into the store first (Stock > Issue to store), then moved with Issue to counter. Bar stock "Add stock" for a delivery now also lands in the store; only opening stock goes straight to the counter.

- Issue to store: Search button, Clear, and category buttons with counts.

- Edit in Issue to store / Issue to counter (migration 052): a manager can edit the quantity of an entry in History (or set 0 to cancel), with a reason. Stock moves by the difference; the old figure stays on record.

- Edit right on the screen (migration 053): Issue to store / Issue to counter show the last 24 hours of entries at the top with an Edit button. The person who made an entry can correct it for 24 hours; a manager can edit any entry. Run 053 after 052.
