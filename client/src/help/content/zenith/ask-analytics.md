# Ask Zenith (natural language)

**Sales**, **Management**, **Admin**, **Operations**, and **Finance** can use **Ask Zenith** for three kinds of requests. On **laptop / desktop**, tap **Ask Zenith** in the header (or press **/** or **A** on Zenith) to open a **draggable floating window** over the page you are on. On **phone / narrow** layouts, open the **Ask** tab in the bottom nav (or the floating **Ask** button on Today).

1. **Analytics** — maps the question to a known metric, computes numbers from the same CRM data as the rest of Zenith, and shows **one insight** plus **one chart or table**.
2. **Help** — how-to questions (**Where do I add the Panel and Inverter brand in CRM?**, **How do I change my password?**) search the same Help articles as this site and answer from those pages. **Open in Help →** opens the matching section. Data questions (**how many**, **list**, **revenue**) still use analytics, not Help.
3. **Tasks** — phrases like **New Customer**, **Open My Day**, **Open Pending Subsidy Projects**, or **find customer Ramesh** navigate to the matching CRM screen. **List pending subsidy projects** stays in Ask as a table. The same task set is in the global **command palette** (**Ctrl+K** / **⌘K**) from any page — see [Command palette](/help/getting-started#command-palette-anywhere). **Open Help** still jumps to Help without answering.

## How to use Ask

1. **Dates for analytics:** while you are **on Zenith**, Ask uses the command-bar **FY / Quarter / Month**. From **any other page** (or when the bar is empty), Ask applies your **Ask prefs → Default period** (ships as **this FY**). You can override that any time by naming a relative period in the question (**last FY**, **this / last / next quarter**, **this / last / next half year** — H1 = Q1+Q2, H2 = Q3+Q4 — **this month**, **FY 2024-25**). You can also ask **year-on-year (YoY)** or **quarter-on-quarter (QoQ)** growth / comparison for **revenue**, **gross profit**, or **average margin** — Ask compares both periods in one table. The answer eyebrow shows which filters were used (**Using … · your Ask default** when prefs applied). Example chips use your current filters unless the question itself names a period. (Date filters apply to **analytics** answers, not task shortcuts.)
2. Open Ask with the header **Ask Zenith** button (any CRM page), **/** or **A** on Zenith (when you are not already typing in a field), or **Ask Zenith…** from the command palette (**Ctrl+K** / **⌘K**). Type a question or task, or tap **Dictate** (Chrome / Edge / Safari; allow mic permission), then press **Ask**. Dictation fills the box — it does not submit by itself. From the palette you can also type a question and choose **Ask Zenith: “…”** to open Ask and run it.
3. For analytics: read the insight and the chart/table. Click a **chart bar/slice** or **table row** when links are shown to open the matching **Projects** (or Support Tickets) list. Use **Follow up** or **More questions** chips to refine without starting over. After call-list / stall / unpaid-style answers, use the cohort buttons (**Add all to My Day**, **Open these in Projects**) when shown.
4. For tasks: Zenith navigates you to the form or list (e.g. new customer, create ticket, customers/projects search, filtered queues).
5. **Recent asks** (analytics) are saved for your login on the server (up to 12) so they follow you across devices after login. A local cache keeps them available if the network blips. **Ask prefs** (default period + starred favorite chips) also sync across devices. **Clear** (gold pill next to Ask) clears the current answer; history stays for your next ask. **×** on the title bar closes the window.
6. When available, use **Open in Projects →**, **Open in Reports →**, or **Open Support Tickets →** for the **same deals as the answer** (not the full Projects list). Stalled pipeline opens those stalled deals; a lead-source chart opens that source; **Open Support Tickets →** opens the matching ticket queue. Help answers use **Open in Help →**. Report KPI answers open the matching **Reports** pack.

## Floating window (laptop / desktop)

On **wide screens**, Ask is **not** a panel inside the Zenith page. The header **Ask Zenith** button and the command palette open an **opaque floating window** **over whatever page you are on** (Projects, Customers, Reports, Zenith, and so on).

- The page **stays visible and usable** — there is **no** dim overlay. Scroll or click the list behind the window; drag Ask aside if it covers a row.
- **Drag the title bar** to move. **Drag the bottom-right corner** to resize. **Double-click the title** to reset size and position.
- The window starts **compact** and **grows** when an answer (chart or table) appears.
- **Esc** or the title-bar **×** closes the window. **Clear** only clears the answer so you can ask again.
- Position and size are remembered **for this browser tab** until you close the tab (not synced across devices).

On **phone / narrow** layouts, Zenith still uses the **Ask** tab instead of this window.

Ask is **disabled while Offline** (typed questions, Dictate, and example chips). Saved Zenith dashboard charts may still show from cache — wait for **Live** in the command bar before asking. Free-text analytics also needs **Anthropic** credentials on the server: `ANTHROPIC_API_KEY`, and often `ANTHROPIC_WORKSPACE_ID` when the key is not scoped to one workspace. Exact example chips and some entity matches can still run when Claude is unavailable.

## Analytics you can ask

Role packs differ — example chips under the Ask box show questions allowed for **your** role. Outside the catalog, Zenith asks you to clarify (and suggests catalog matches). Star a chip (**★**) to pin it as a **favorite** — favorites appear first and sync with your login.

### Ask prefs (cross-device)

Open **Ask prefs** above the chips (Zenith Ask tab or floating window):

- **Default period** — This FY (default), This quarter, This month, Last FY, Last quarter, or All time. Used when Zenith filters are empty and the question has no dates.
- **Favorites** — up to 8 starred questions. Unpin from the prefs panel or toggle ★ on a chip.

### Morning Ask and guided playbooks

These are **closed packs** (stacked steps with Call / WA / Payment actions) — not free-form agents.

- **My morning Ask** — role stack of 2–3 blocks (Sales: who-to-call + stalled + latest payments; Ops: call + subsidy chase + overdue tickets; Finance: call + latest payments)
- **Playbooks** row (role-filtered):
  - **Chase unpaid under-install** — under-installation deals with balance + who to call next
  - **Unstick stalled pipeline** — stalled deals + who to call *(Sales / Mgmt / Admin)*
  - **Chase subsidy credit** — pending credit + docs gaps + owner + days waiting
  - **Clear overdue tickets** — overdue ticket queue with Start / Close on each row *(not Finance)*

### Who to call and stalled deals

- **Who should I call today?** — Hit List (overdue / stalled / going cold) plus outstanding payment chase, with a reason for each name
- **Why is my pipeline stalling?** — Deal Health list of quiet / over-SLA deals. **Open in Projects →** opens only those stalled deals.

### Subsidy chase

- **Subsidy chase pack** / **List pending subsidy projects** — completed / submitted subsidy jobs awaiting credit
- Chase rows show **owner**, **days waiting**, and **docs** gaps, with **Call** / **WhatsApp** / **Remark** on each row

### Pipeline, revenue, and equipment

- Which lead sources drove the most revenue? · Revenue by salesperson · Show my pipeline by stage · What's my weighted pipeline? (order value × Sales Probability)
- How many projects used Adani panels? / revenue with Deye inverters / SBI loans
- Which panel brands sold most? · Which inverter brands sold most? · Which banks are financing loans? *(Management / Admin / Finance)*
- Top customers by profit · Proposal Engine bucket counts · Capacity sold

### Segment mixes and capacity

- Subsidy vs Non-Subsidy revenue · **Subsidy vs Non-Subsidy profitability**
- **DCR vs Non-DCR profitability** · **Compare bank profitability** · **City profitability** · **Salesperson profitability** (works with **this / last half year** or FY on the question / date bar)
- DCR vs Non-DCR mix (order value)
- Revenue by customer type (Residential / Apartment / Commercial)
- Service type mix (EPC, cleaning, maintenance…) · Roof type · System type (on-grid / off-grid / hybrid)
- Capacity sold by size band (under 3 / 3–5 / 6–10 / above 10 kW)
- **Revenue by city** · **Loan vs cash revenue**

### Project & customer records

- **Status of SL 123** / **status of Ramesh** — one project card (payments, KSEB/MNRE dates, commissioning, site address, remarks, PE/hub, docs)
- **Customer details for {name}** — customer record (contact, city, GST, linked projects). Example chips use a name from **your** book. If nobody matches, Ask suggests a nearby name instead of an empty table.
- **List customers in Kochi** / residential / for salesperson X — customer lists
- Pair detail lists with **for salesperson X** or **for ops Y** (e.g. payment timeline for salesperson Anoop)

### Payment, compliance, documents

- **Payment timeline** · **projects with advance only** · **projects with no P2**
- **No feasibility** · **no registration** · **subsidy request sent not credited** (lists with dates)
- **Overdue commissioning** (pair with this quarter / FY on the date bar) · site address / city on list rows
- **Confirmed projects with no documents** · missing KSEB / MNRE / agreement docs
- **Projects mentioning …** · **last remark on SL 123**
- **PE missing BOM / ROI / costing / proposal** · **Hub station IDs** / **Hub unlinked projects**
- **Ravi's under-installation unpaid** — salesperson (or ops) name + status + payment filters
- **550W panels** / inverter kW · **incentive eligible** · **lost deal details**

### Edit from Ask (opens the form — does not save for you)

- **Update payment for SL 123** · **Change status of SL 123** · **Assign ops to SL 123** · **Add remark to SL 123** · **Edit customer Ramesh**

### Operations and compliance

- Ops workload (by assigned ops) · Project stage mix · SLA status indicators (GREEN / AMBER / RED)
- Compliance backlog (KSEB feasibility/registration, install, MNRE portal, subsidy credit)
- Subsidy funnel · Installation status / installation records · AMCs expiring
- Hub plant link status (Solis / Deye / Sunways station ids)
- Projects pending subsidy credit

### Weekly Reports packs (same numbers as **Reports**)

Ask computes from the same builders as the Reports screens (role-filtered; Sales = own book). KPI answers use **Open in Reports →**; deal lists still open Projects.

- **Sales Review achievement / forecast** — closed YTD, CQ–NQ+2 forecast *(Admin / Management / Sales)*
- **Funnel Velocity SLA red / median days / win rate** — Lead 7 / Survey 14 / Proposal 21 *(Admin / Management / Sales)*
- **Delivery Control blockers / subsidy clock** — in-delivery jobs and subsidy steps *(+ Operations)*
- **Collections outstanding / aging / loan-stuck** — confirmed orders only, not pipeline *(+ Finance)*
- **Thin margin jobs / missing cost / Margin & Mix** — won-book GP *(Admin / Management / Finance)*

**Open Sales Review** still jumps to the pack. **What is Sales Review?** stays a Help answer.

### Finance and collections

- Profit summary (order value, expected / gross / final profit, margin, collected, outstanding, kW)
- **YoY / this FY vs last FY** — revenue growth, gross profit, or average margin comparison
- **QoQ / this quarter vs last quarter** — same metrics, quarter-on-quarter growth
- **Profit / revenue this · last · next quarter** — profit summary for that Indian FY quarter
- Payment status breakdown · Outstanding balance · Outstanding by salesperson
- Payment mode mix (UPI / Bank / Cheque) · Unpaid invoices · Which projects are availing loan?

### Support tickets

- **Who has the oldest open ticket?** · **Show open support tickets** · **Show overdue support tickets** — a queue (age, owner, SLA), not only a pie. Empty books say so and offer **Create a Support Ticket**.
- **Create a ticket for SL 141 inverter fault** — opens the ticket form with that project and title filled in.
- Totals pie: **Show me the total support tickets raised**. *(Sales own book; Ops / Management / Admin company-wide — **not Finance**)*
- Support tickets by salesperson · Ticket resolution time (avg / median days to close)

### Ask from Help

- **Where do I add the Panel and Inverter brand in CRM?** — **Project Lifecycle** on **Edit Project** (not the create form)
- **How do I change my password?** · **What is Ask Zenith?** · **Where is the command palette?** · **How do I move Ask Zenith?**
- **What are Ask playbooks and Morning Ask?** · **Can I save favorite Ask questions?** · **Why don’t Ask numbers match the Zenith date filters?**
- Any **FAQ** wording works the same way (**How do I create a customer?**, **What is Needs review?**, **Who can use the Proposal Engine?**). Ask names the Help section and lists matching topics. It does **not** invent screens that are not in Help.
- **Open Help** still jumps to Help. **How many / list / revenue** questions still use live CRM numbers.

### Act on an answer

Call-list, stalled-deal, chase-pack, PE-missing, and ticket rows can act **without leaving Ask**. Each write asks you to **Confirm** before it saves:

| Action | What it does |
| :-- | :-- |
| **Call** / **WhatsApp** | Opens the phone / WA link from the customer record |
| **Add to My Day** | Pins a follow-up task for that project |
| **Remark** | Saves a project remark; optional **Also add to My Day** |
| **Payment** | Records a receipt (same installment routing as Finance drawer) + optional note |
| **Proposal** | Opens Proposal Engine for that CRM project |
| **Ticket** | Opens create-ticket for the project |
| **Start** / **Close** | On ticket-queue rows: mark in progress (activity note) or close with a resolution |

Cohort answers may also offer **Add all to My Day** and **Open these in Projects**.

### Ask everywhere

The header **Ask Zenith** button and command palette (**Ask Zenith: “…”**) open the same floating window on Customers, Projects, Support Tickets, Zenith, Reports, and other CRM pages. On **phone**, Zenith still uses the **Ask** tab.

Quota: **60 asks / 10 minutes** per person. The composer shows how many are left.

### Lost deals

- Summarise lost deals by reason · Lost to competition reasons (price, features, timeline, brand, relationship)
- **List the Lost Deals that have Active Proposals in Proposal Engine** — Lost deals that still have **PE Ready** or **PE Draft** work (not Not Yet Created)

### Proposal Engine lists

- **List the Deals in (any stage) that have Active (PE Ready / Draft) proposals in Proposal Engine** — every stage, including Lost, Completed, and Under Installation, where costing/BOM/ROI/proposal is stored
- **Show PE Ready projects** / **Show PE Draft projects** — one bucket at a time
- **Proposal Engine bucket counts** — Ready / Draft / Not Yet Created / Rest totals (not a deal list)

### Filters you can say in a question

City · project stage · SLA colour · salesperson name *(Mgmt/Admin)* · unassigned salesperson · missing lead source · incentive eligible · incomplete specs · Hub linked/unlinked · capacity bands / panel watts · subsidy / DCR / residential / EPC / metal roof / hybrid, and similar CRM dimensions.

## Tasks from Ask (same as command palette)

Say the action in plain language; Ask navigates when your role allows. Full palette list: [Keyboard shortcuts → Command palette](/help/getting-started#command-palette-anywhere).

| Group | Examples |
| :-- | :-- |
| **Create** | New Customer · New Project · Create Support Ticket · New User |
| **Personal** | Open My Day · **What's on my day?** (task table) · Open My Day Journal · Show Tip of the Day |
| **Lists / queues** | Overdue / open / Hub support tickets · Proposal / Confirmed / Under Installation · Under installation not fully paid (pending + partial) · Pending Subsidy · Availing Loan · Projects Needing Review · **Data Sense summary** · PE Not Started / Draft / Ready · Solar Hub users (linked / unlinked) |
| **Go to** | Zenith · Customers · Projects · Reports · Sales Review · Funnel Velocity · Delivery Control · Collections & Cash · Margin & Mix · Lost Deals · **Chart Builder** · Support Tickets · Dashboard · **Proposal Engine** (app home) · Solar Hub (+ provisioning / unlinked / maintenance / **help**) · Tally Export · Users · Audit · **About** · Change Password · Help |
| **Search / open** | Customer Search · find customer *name* · Project Search · find project *text* · **Open {name}'s proposal** (Proposal Engine for that deal) |

## Trust and scope

- Numbers are **server-computed** from project data — the language model only chooses *which* metric to run, not the figures.
- **Sales** analytics stay scoped to your own book (same as Zenith Sales KPIs).
- Other roles see company-wide metrics allowed for their pack under the current filters.
- Classic **AI Insights** ticker and **Daily briefing** stay rule-based and separate from Ask.
- Prefer **Ctrl+K** / **⌘K** for jumps and create. For analytics on any CRM page, use header **Ask Zenith** or **Ask Zenith: “…”** in the palette.
