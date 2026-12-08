# Customers, projects, and data

## Customers

### How do I create a customer?
**Customers** → **New Customer**, or **Ctrl+Shift+N** / **⌘⇧N**, or `/customers?new=1` when your role allows. Choose **Customer type** (Residential, Apartment, Commercial) and complete the matching fields. **Sales**, **Management**, and **Admin** can create customers. Guide: [Customer Master](/help/modules#customer-master-module).

### Who can edit or delete customers?
**Admin** and **Management** edit any customer. **Sales** edits customers **assigned to them**. **Admin** deletes customers with **no projects**. **Management** can reassign salesperson but not delete. [Customer Master](/help/modules#customer-master-module) · [Permission matrix](/help/roles#permission-matrix).

## Projects

### How do I create a new project?
**Projects** → **New Project** (**Ctrl+Shift+E** / **⌘⇧E** when allowed). Select a **customer** first (create in Customer Master if needed). Fill segment, type, capacity, value, lead source, etc. **Sales** and **Admin** create projects. Guide: [Projects module](/help/modules#projects-module).

### How do I update project status?
Open **Project detail** → **Edit** (if your role allows). Change **status** and related fields in the form, then save. Status gates what Operations and Finance can see — [Projects module](/help/modules#projects-module).

### Can I upload documents to projects?
Yes. **Project detail** → **Key Artifacts** — upload photos, PDFs, and sheets. Guide: [Key Artifacts](/help/modules#key-artifacts-module).

### Why don't dashboard and project filters match?
Dashboard **FY / Quarter / Month** apply to tiles and charts. Opening **Projects** from a Quick Access tile **passes** those dates; filters you set manually on Projects stay until you **Clear All** or click a dashboard tile again. [Dashboard → Filters](/help/dashboard#dashboard-filters).

### What is Needs review?
**Needs review** flags project dates, payments, or system size that do not match the current stage (for example a past expected commissioning date while the deal is still open, or a confirmation date that has already passed while the deal is still Lead / Site Survey / Proposal). Use the **Projects** filter, the **Review** pill (**red** when critical), and the banner on **Project detail**. On **Zenith**, **Sales**, **Admin**, and **Management** see the same flags in **Things needing attention**; Management and Admin also see counts **by salesperson**. Full table of flags: [Modules → Needs review](/help/modules#needs-review-data-sense).

### Does Needs review stop me from saving a project?
Only two cases ask you to confirm: **expected commissioning before confirmation**, or **advance greater than order value**. Choose **Go back** to fix, or **Save anyway**. Other Needs review flags do **not** block save. [Needs review](/help/modules#needs-review-data-sense).

### Why is Hub Track still showing typical (estimated) generation?
Live months appear after **Operations / Admin** map **one** inverter cloud on **Solar Hub → user detail** (**SolisCloud plant** or **Deye Cloud plant**). Save pulls kWh once; Hub also refreshes about every six hours. **Pull kWh** is only for an immediate update. One cloud per project — unlink before switching. Do not enter KSEB export as generation. Guide: [Solar Hub plants](/help/modules#solar-hub-plants-and-generation).

### How do I work Solar Hub Users / Provisioning on a phone?
Open **Solar Hub** → **Users**, **Maintenance**, or **Provisioning**. On phones the lists use **cards** (tap the card to open). Use **Start here** the first time, then **Quick views** (e.g. Unlinked plants). After **Provision** or **password reset**, copy the one-time password from the on-page credentials panel before dismissing. Guide: [Solar Hub staff lists](/help/modules#solar-hub-staff-lists).

### What is Pending subsidy on Projects?
**Pending subsidy** means **Segment = Subsidy** and **Status = Completed** (not yet **Completed – Subsidy Credited**). Use the **Quick views** chip or the checkbox under **Show Filters**. Guide: [Projects module](/help/modules#projects-module).

### What is the Lost Deals page?
**Lost Deals** (Admin / Management) is a **Reports** pack. Use **All sellers** to scope KPIs, charts, list, and **Export** (Excel / PDF / PowerPoint — no Print). A gold **proposal icon** next to a name means a **PE Ready** proposal is still in Proposal Engine. On phones the list uses **cards** and charts sit in an **Insights** accordion. Search and chart chips filter the list only. Guide: [Lost Deals](/help/modules#lost-deals-analytics).

### What is Chart Builder?
**Chart Builder** (Admin / Management) is under **Reports**. Pick a starter template or your own dimension, measure, cohort, and chart type; optionally filter by FY / quarter; **Save** to a **shared library** stored on the CRM server so every Admin / Management user sees the same charts after login on any device. No Excel/PDF export in v1 — use browser print or a screenshot. From **Ask Zenith**, say **Open Chart Builder** or **Go to Chart Builder**. Guide: [Chart Builder](/help/modules#chart-builder).

### How do I open Proposal Engine from Ask?
Say **Open Proposal Engine** for the PE app home, or **Open {customer}'s proposal** / **open proposal for SL 12** to fuzzy-match a deal and open that project in Proposal Engine. Guide: [Ask Zenith](/help/zenith#ask-zenith-natural-language).

### How do I see My Day tasks in Ask?
Ask **What's on my day?** or **my day tasks** for a table of open/due tasks. Say **Open My Day** to open the drawer. Guide: [My Day](/help/zenith#my-day-personal-productivity-drawer).

### What is Data Sense summary in Ask?
Ask **Data Sense summary** or **which projects need review** for a quality-gap table (commissioning, confirmation, payments, etc.). **Projects Needing Review** opens the Projects filter. Guide: [Needs review](/help/modules#needs-review-data-sense).

## Support Tickets

### How do I create a support ticket?
From **Support Tickets** → **Create ticket** (search a project by customer or project number), or **Project detail** → **Support / Service Tickets** → **Create Ticket** (not available for **Lost** projects). Shortcut **Ctrl+Shift+K** / **⌘⇧K**. Guide: [Support Tickets](/help/modules#support-tickets-module).

### How do I add follow-ups to tickets?
Open the ticket (list or project) → **Ticket Details** drawer → add a follow-up. Timeline shows history. [Support Tickets](/help/modules#support-tickets-module).

### Can I close tickets?
Closing **requires a resolution note** (saved on the timeline). **Sales** closes tickets on their own projects. **Operations** and **Management** can close any ticket — Operations owns the company-wide open queue, including Lead / Survey / Proposal tickets they cannot open on the Projects page. After close, only **Admin** can add a note. **Finance** has no Support Tickets menu. [Support Tickets](/help/modules#support-tickets-module).

## Data and reports

### Where are the weekly Reports packs?
Top menu → **Reports** (`/reports`), or **Ctrl+K** / **⌘K** → **Go to Reports**. Packs: **Sales Review**, **Funnel Velocity**, **Delivery Control**, **Collections & Cash**, **Margin & Mix**, **Lost Deals**, **Chart Builder**. Press **?** on a pack for that pack’s guide. [Reports](/help/modules#reports).

### Who can see which report?
**Sales Review** and **Funnel Velocity** — Admin, Management, Sales (own book). **Delivery Control** — Admin, Management, Operations, Sales (own book). **Collections & Cash** — Admin, Management, Finance, Sales (own book). **Margin & Mix** — Admin, Management, Finance only. **Lost Deals** and **Chart Builder** — Admin, Management only. [Permission matrix](/help/roles#permission-matrix).

### Why did my report filters reset when I opened a deal?
They should not on the five weekly packs. Seller/ops/FY/Qtr pickers and table filters stay until **Clear filters** (or logout). **Lost Deals** reloads when you change **All sellers** or FY / Quarter / Month; list search and chart chips do not persist across that reload. Tap the active **Open** / **Closed** quick view on Sales Review again to show every open deal.

### What is Open vs Closed on Sales Review?
**Open** = Lead, Site Survey, Proposal. **Closed** = Confirmed Order and Under Installation. Submitted for Subsidy stays in the full list. [Sales Review](/help/modules#sales-review).

### What does Median Days mean on Funnel Velocity?
Median **days in the current stage** for open Lead / Survey / Proposal deals (not an average, and not created-date → close). Stage entered is used; if missing, created date is used and the row is flagged. [Funnel Velocity](/help/modules#funnel-velocity).

### How do I export data?
Use export actions where your role allows — **Projects** and **Customers** exports are **Admin** only; **Tally Export** for Finance handoff; **Reports** packs (including Lost Deals) export Excel / PDF / PowerPoint of the current seller/ops/period pack. **Chart Builder** has no pack Export in v1. [Permission matrix](/help/roles#permission-matrix) · [Reports](/help/modules#reports).

### Where is Tally Export and who can use it?
Top menu → **Tally Export** (**Finance** and **Admin**). Export Projects, Invoices, or Payments as Excel, CSV, or Tally XML with optional date filters. Guide: [Tally Export](/help/modules#tally-export-module).

### Can I filter data?
Yes — **status**, FY/Quarter/Month on Dashboard and Projects; **My / All customers** on Customers; role-specific project filters. Module guides: [Modules](/help/modules).

### How do I search?
Use each module’s **search** bar — customer name, ID, or consumer number on **Customers**; customer or project fields on **Projects**.
