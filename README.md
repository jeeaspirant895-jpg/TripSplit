# TripSplit
**Collaborative Group Trip Planner with Multi-Stop Routes & Smart Expense Settlement**

## Overview
TripSplit replaces scattered group chats and manual spreadsheets with a real-time collaborative web app where friends can plan multi-stop trips, manage mid-trip joiners and early leavers, log shared expenses, and generate an automated end-of-trip financial report with minimal settlement transactions.

## Features
- **Trip & Role Management:** Create trips with unique 6-character join codes; automatically registers the creator as **Trip Admin** and collaborators as **Members**.
- **Mid-Trip Joiners & Early Leavers:** Tracks each member's `joined_at` and `left_at` dates. Expenses automatically exclude members who had not joined yet or had already left on the expense date (with Admin override via checkboxes).
- **Dynamic Multi-Stop Route Planner:** Add origin, destination, and unlimited intermediate stops at any position (`#`), reorder stops (`↑`/`↓`), edit travel modes (`train`, `car/cab`, `bus`, `flight`, `bike/two-wheeler`, `walking`), and attach arrival/departure times, duration, and notes.
- **Exact Paise-Level Expense Splitting:** Supports both **Equal Split** (distributing remainder paise deterministically so shares always sum to the exact total) and **Exact Amounts per Person**.
- **Live Running Balances & End-of-Trip Analytics:** Real-time net balance tracking, paid-vs-consumed breakdown table, Chart.js category doughnut chart, day-wise spending trend bar chart, and greedy debt simplification to minimize settlement transactions.
- **Demo Trip Ready:** Pre-populated trip join code `4K18WM` available for instant testing.

## Tech Stack
- **Frontend:** HTML5, CSS3, Vanilla JavaScript (ES6+), Chart.js
- **Backend / Database:** Supabase (PostgreSQL)

## How Late-Joiner & Settlement Logic Works
1. **Late-Joiner & Early-Leaver Filtering:** When an expense date is selected, the UI compares `expense_date` against each member's `joined_at` and `left_at` dates (`joined_at <= expense_date <= left_at`) and pre-selects only active participants.
2. **Deterministic Paise Rounding:** All currency values are converted to integer paise (`Math.round(amount * 100)`). For equal splits, `baseShare = Math.floor(totalPaise / n)` and the first `totalPaise % n` participants receive `+1` paise, guaranteeing zero rounding drift.
3. **Debt Simplification:** Net balance (`paid - consumed`) is computed per member. Creditors (`net > 0`) and debtors (`net < 0`) are sorted descending and greedily matched (`Math.min(debtor, creditor)`) to minimize total settlement transfers.

## Setup Instructions
1. Clone this repository.
2. Create a Supabase project with tables `trips`, `members`, `route_stops`, `expenses`, and `expense_splits`.
3. Update `SUPABASE_URL` and `SUPABASE_KEY` in `script.js`.
4. Open `index.html` in a browser or deploy as a static site.