# Mlimani Ridge School — School Management System

A mobile-first web app for a private Kenyan school (Grades 1–6, Blue and Yellow streams), built with React, TypeScript, Tailwind CSS, and `react-router-dom`.

## Running locally

Needs only [Podman](https://podman.io) (`winget install RedHat.Podman`, then restart the computer). The script sets up and starts Podman's Linux machine itself; the first run needs an internet connection. Packages are installed inside the containers, so Bun, Node and Rust do not need to be installed. The script uses Windows PowerShell.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\app.ps1
```

Or double-click `start.bat`, which does the same and opens the app.

This builds and starts PostgreSQL, Redis, the Rust API (http://127.0.0.1:3001) and the app (http://localhost:3000). Changes in `src/` show without restarting. Run it again after changing Rust code, packages or config files. To stop everything and keep the data:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\app.ps1 -Stop
```

## Signing in

The app asks everyone to sign in. With it running, create the first Admin (it asks for an email or phone number, a name and a password):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\app.ps1 -CreateAdmin
```

The Admin creates all other accounts on the **Accounts** screen. Teachers and parents can also use **Sign up** on the sign-in page; an Admin then approves or rejects the request there. Both parents share one family account: either can give both phone numbers and each child's admission number, and the Admin ticks the children to link. Each parent then signs in with their own phone number and the same password. Call both numbers first: approving opens those children's records. A child can have only one family account; add or remove the other parent on **Accounts**. The app cannot create or promote an Admin: for another one, run the same command again. Before real parents use it, finish "Before real use" in [docs/login-plan.md](docs/login-plan.md).

A teacher or parent account shows the records of the teacher or guardian with the same email or phone number.

For a made-up school to try, `-DummyData` adds families, fees, exams and marks, attendance, bus trips and stock to a school whose students and `@example.com` teachers are already there, and lists 8 family logins in `test-parent-accounts.csv`. It refuses to run if such records already exist.

For testing on your own machine, `-DevAccounts` creates one account per role (such as `teacher@dev.test`; the parent is `+254700000000`). Their shared password is `DEV_ACCOUNT_PASSWORD` in `.env`.

If the database holds made-up teachers (their email ends in `@example.com`), `-TeacherAccounts` gives each a login with that email and a password of its own, listed in `test-accounts.csv` (not committed). Running it again replaces those passwords. `-DriverAccounts` does the same for drivers with `(dummy)` after their name, under the phone number on their bus, listed in `test-driver-accounts.csv`.

To try the app on a phone, for example the driver's location, `-Tunnel` gives it a temporary public HTTPS address through Cloudflare. Anyone who has the address can reach the sign-in page, so use it with made-up data only and close it with `-Stop` when you are done.

Add `-Test` to run the Rust tests, which use temporary PostgreSQL and Redis containers. With [Bun](https://bun.sh) installed you can instead use `bun run backend` with `bun run dev`, and `bun run lint` to type-check.

The plan for the backend is in [docs/backend-plan.md](docs/backend-plan.md). Accounts and all school records are in the database. How exams work is in [docs/exams.md](docs/exams.md).

## Logs

The API writes `logs/app-YYYY-MM-DD.log`, one JSON object per line. Nothing is shown in the app.

It records server starts, crashes and API requests, plus what the browser reports: errors, page visits and action names. It leaves out names, phone numbers and request bodies, although an error message could contain them. Files are deleted after 14 days (checked when the API starts) and are not committed to Git.

The API must be running. Browser entries sent while it is down are lost.

```powershell
Get-Content logs\app-*.log -Tail 50                        # latest entries
Select-String -Path logs\*.log -Pattern '"level":"error"'  # errors only
```

## Architecture

- **Client data layer (`src/data/schoolData.ts`)**: TypeScript types, formatters, and React Context state connect the screens to the Rust API. `src/data/offlineSync.ts` handles cached snapshots and the supported offline mutation queue.
- **One folder per domain (`src/domains/*`)**: `admin`, `registration`, `finance`, `teachers`, `transport`, `students`, `kitchen`, `sports`, `uniform`, `books`, `library`, `exams`, and `parent`.
- **Shared UI (`src/components/ui`)**: Reusable touch-friendly components designed for fast loading and calm contrast (`>= 44px` mobile hit targets).
- **Role-based route guards (`src/components/layout/RoleGuard.tsx`)**: Enforces screen and navigation visibility across all 12 roles (`Admin`, `Registrar`, `Teacher`, `Bursar`, `Exams officer`, `Transport officer`, `Kitchen manager`, `Sports master`, `Store keeper`, `Librarian`, `Parent`, `Driver`). A Driver signs in with the phone number written on their bus and gets one screen, **My Bus**, to run its trips.

## Class Registration Highlights

- **Registrar Admissions**: Name + grade + passed interview confirmation. Displays stream capacities and auto-assigns the stream with fewer active students. A full grade shows the **"No spots"** overflow decision.
- **Strict Class Records**: Uses `toClassRecord()` to expose **only** admission number, name, grade and stream, year and term, and status (`Active`, `Transferred out`, `Withdrawn`).
- **Class and subject teachers**: Each class has one class teacher, who sees its pupils, timetable, registers, lesson notes and parents' contacts, and their discipline notes. Each subject in a class has one subject teacher, who takes its registers and enters its marks. An Admin sets both under **Teachers → Classes**.
- **Teacher Class Register**: Teachers work from **My Portal** (lessons, class lists, registers, their class, timetable and leave) and **Exams**. A register opens when its lesson starts and closes 40 minutes later, by the server's clock. After that only an Admin can enter or change it, with a written reason from the next day on.
- **KEMIS Tab (Registrar & Admin only)**: Tracks UPI, KEMIS status (`Not registered`, `Registered`, `Needs fixing`), date registered, notes, and a missing-UPI checklist.

## Parent Portal

A parent sees only their own children: attendance by lesson, today's bus trips, fee balance and payments, and CAT and exam marks. They can send a note to the class teacher, and nobody else is shown it. The page refreshes every 30 seconds.

Bus progress comes from the Transport officer, who starts a trip under **Transport** and marks each pupil on and off. While their child waits for the bus or rides it, the parent also sees it move on a map, which says when the bus was last seen if positions stop coming. The position comes from the driver's phone: while today's trip is open on **My Bus**, the screen sends its location every 10 seconds. The driver must allow location and keep the screen open, and browsers give a location only over HTTPS or on `localhost`. No separate GPS tracker is connected: `-SimulateBus` pretends to drive the buses that have a trip running, for up to 10 minutes, to try the map. The newest position is kept in Redis, and a trail of one point every 30 seconds in PostgreSQL for 30 days. A pupil appears once their transport request is approved, or an Admin or Registrar sets their bus stop on **Students & Parents**.

## School Transport

- **Areas**: Every route lists the areas it serves, kept as stops. The Transport officer adds them under **Transport → Routes → Stops** and can pin each on the map, so a parent's map opens there. A stop can be private, which other parents never see. A stop in use cannot be removed.
- **Office**: An Admin or Registrar chooses a pupil's stop on **Students & Parents**, which also sets the route. If a brother or sister already rides, their stop is offered. A stop is kept from term to term.
- **Request**: A parent asks once for each child: the area, the pick-up and drop-off point pinned inside it, and which of their children it is for. Once a child rides, only the school changes either.
- **Approval**: The Transport officer decides under **Transport → Requests**. The route needs a bus with a free seat for every child on the request, so a family is never split.
- **Pick-up point**: The parent's pin is kept as the home of their children, and brothers and sisters share it. Only the school changes it once a child rides. A parent whose child the school put on the bus without one can pin it once. The Admin or Registrar can set it on **Students & Parents**.
- **Charge**: Joining a route adds its term fee to the pupil's fees, kept apart from the grade's fee. Each new term charges those still on a route. Leaving the bus keeps the term's charge until an Admin removes it. Pupils who were on a route before this was added are first charged next term.
- **Privacy**: Pick-up points are shown to Admins, the Registrar, the child's own parent, and, for pupils who ride or are asking to, the Transport officer. A driver sees only those on their own bus. The map pictures come from OpenStreetMap, which can see which area is viewed but not whose home it is.

## What Is Not Connected Yet

1. **Offline storage**: PostgreSQL remains the source of truth. The browser caches the latest school snapshot and queues supported register, transport, and conflict-resolution mutations in IndexedDB. IndexedDB is not a complete offline copy of all records or file uploads.
2. **Access to records**: The server decides who sees and changes every record.
3. **Payments**: M-Pesa is not connected. The Bursar or an Admin records each payment received, with its receipt number, under **Finance**.
4. **SMS**: No provider is connected. Messages are written to a log as `Not sent`.
5. **KEMIS Portal**: UPI records and verification notes are stored without connecting to the Ministry of Education KEMIS/NEMIS API.
6. **Starting data**: The app starts with no records, only the class streams, the term and the fee amounts, which are in the database. An Admin changes fees and starts the next term under **Finance → Fees & Term**. Teachers, guardians, buses, stock, books and other records are added with the buttons at the top of each screen.

## Implemented Feature Areas

- **CBC and assessment**: CBC learning-area hierarchy, strands, sub-strands, competencies, portfolio evidence, schemes of work, lesson plans, competency assessments, and exam-seating planning.
- **Special educational needs**: Student special-needs profiles, accommodations, IEP goals, and exam-time/accommodation badges.
- **Student records**: Health records, discipline records, leadership roles, clubs, competitions, KEMIS verification fields, and boarding/dormitory assignments.
- **Finance**: Votehead priorities and allocations, brought-forward balances and credits, class promotion/rollover, reasoned penalties, printable fee statements, and term-closing newsletters.
- **Offline support**: IndexedDB snapshot caching and a queued-mutation sync path for class registers and transport boarding marks, with server-timestamp conflict detection.
- **Bulk operations**: Bulk student CSV import, bulk class promotion/graduation, and timetable/open-slot scheduling.

## Verification Status

- The Rust backend suite contains 56 tests (`3` unit, `7` API, `13` auth, and `33` school tests).
- The frontend production build and TypeScript typecheck pass in the Podman web image.
- Frontend and backend changes are migration-backed; PostgreSQL migrations `0018` through `0021` cover offline timestamps, finance, student enrichment, CBC/IEP, and seating utilities.

**Existing databases:** If an earlier development version applied the offline, finance, enrichment, or CBC migrations as versions `0017`–`0020`, back up the database and inspect its SQLx migration history before upgrading. These migrations were renumbered to follow the published driver-role migration; SQLx will reject conflicting histories rather than reconcile them automatically.

## Known Bugs and Verification Notes

1. **Rust compiler warnings remain**: `seating.rs` uses a `grade`/`stream` pair in a loop that is no longer consumed, `write.rs` calculates `row_num` without using it, and `seating.rs` declares a `Room.name` field that is not read. These warnings do not currently fail the test suite.
2. **Offline mutations are limited**: The queue synchronizes class-register and transport boarding changes; it is not an all-features-offline implementation, and queued mutations do not include an offline copy of every API action or uploaded evidence.
