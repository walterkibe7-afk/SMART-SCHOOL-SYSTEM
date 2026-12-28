# Plan: database and backend

## Goal

Replace the browser-only demo data (`localStorage`) with a shared database, a server API and real login, without redesigning the screens.

## Stack

| Part | Choice | Used for |
|---|---|---|
| Server | Rust with Axum, in `backend/`, built in a container | The API |
| Database | PostgreSQL | The only permanent record of school data |
| Queries and migrations | SQLx | SQL migrations run when the API starts |
| Cache | Redis | Sessions, login rate limits, dashboard totals |
| Login | HttpOnly session cookie, Argon2 password hashes | Easy to revoke |
| Logging | A small logger, one JSON line per event in `logs/` | Errors and activity, never shown in the app |

PostgreSQL, Redis and the API run locally in Podman containers.

Rules:

- Redis holds nothing that cannot be rebuilt or recreated by signing in again. Changes to data clear the matching cache entries.
- Events are written to an `outbox` table in the same database transaction as the change, then handled by a background task in the API (SMS, M-Pesa), so none are lost.
- A task can run twice, so it checks whether the work was already done. This matters most for payments and SMS.
- Kafka was considered and left out: it is more to run than one school needs.

## Tables

- **Access:** `users`, `audit_log`, `outbox` (sessions live in Redis)
- **People:** `students`, `guardians`, `student_guardians`, `teachers`, `class_subjects`, `kemis_records`
- **Classes:** `streams`, `enrolments` (per year and term), `registers`, `register_entries`, `register_corrections`, `timetable_slots`, `leave_requests`
- **Money:** `fee_structures`, `invoices`, `payments`, `payment_allocations`, `expenses`, `approvals`
- **Exams:** `exams`, `exam_marks`
- **Operations:** buses, routes, trips, menus, meal counts, kitchen stock, suppliers, teams, fixtures, equipment
- **Stores and library:** uniform items and issues, textbooks and issues, library books and loans
- **Messages:** `sms_messages`, `notices`

Rules:

- Link records by ID. The demo copies student names and book titles into other records.
- Store money as `numeric(12,2)`, never floating point.
- Calculate fee balances and available copies from transactions, or update them in the same transaction.
- `audit_log` is insert-only and written by the server.

## Rules that must move to the server

The server checks these on every request. The browser checks stay only for convenience.

- What each of the 11 roles can read and change (`ROLE_ROUTES` only hides screens).
- Parents see only their own children. Teachers see only the class they are in charge of and the classes they teach.
- Health and discipline notes are limited to named roles.
- Admission: stream capacity and admission numbers, safe when two people admit at once.
- Registers: teachers mark and edit only during the 40-minute lesson, by the server's clock; afterwards it is Admin only, with a reason from the next day on.
- Expenses over KES 50,000 need approval.

## Problems in the current code to fix on the way

In `src/data/schoolData.ts`:

1. Every newly admitted student is recorded as male and linked to the demo parent.
2. An STK push updates the student's balance but not the invoice.
3. An approval finds its expense by matching the title, so two expenses with the same title are both changed.

## Phases

Each phase ends with a working app and its own pull request into `main`.

1. **Setup (done):** PostgreSQL and Redis containers, the Rust API, first migration, health check, logging, Vite proxy.
2. **Login and roles:** users, sessions, permission checks; the role switcher becomes development-only.
3. **Students and registration:** students, guardians, streams, admissions, KEMIS, seed script.
4. **Registers and teachers:** attendance, corrections, leave, timetable.
5. **Finance:** fees, invoices, payments, expenses, approvals.
6. **Everything else:** exams, transport, kitchen, sports, uniform, books, library, parent portal.
7. **Go live:** remove `localStorage` data, backups with a tested restore, hosting, HTTPS.

While phases 3 to 6 are in progress, `useSchool()` keeps its current shape, so screens change little as each area moves to the API.

Every phase adds tests for its permissions and rules.

## Left for later

- **Real M-Pesa (Daraja) and SMS:** need provider accounts and a public HTTPS address. Keep them simulated until then.
- **Offline use:** needs a proper queue with conflict handling. The app assumes a connection until then.

## Before real data

The app holds children's personal and health details. Check the school's obligations under Kenya's Data Protection Act, 2019, including registration with the data protection regulator and parental consent.

## To decide

1. One school, or several on one system?
2. How do parents sign in: phone number with SMS code, or email and password?
3. Where will it be hosted?
