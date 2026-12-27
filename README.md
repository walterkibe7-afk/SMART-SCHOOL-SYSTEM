# Mlimani Ridge School — Front-End School Management System

A mobile-first, front-end only web app for a private Kenyan school (Grades 1–6, Blue and Yellow streams), built with React, TypeScript, Tailwind CSS, and `react-router-dom`.

## Running locally

Needs only [Podman](https://podman.io) with its machine started (`podman machine start`). Packages are installed inside the containers, so Bun, Node and Rust do not need to be installed. The script uses Windows PowerShell.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\app.ps1
```

Or double-click `start.bat`, which does the same and opens the app.

This builds and starts PostgreSQL, Redis, the Rust API (http://127.0.0.1:3001) and the app (http://localhost:3000). Changes in `src/` show without restarting. Run it again after changing Rust code, packages or config files. To stop everything and keep the data:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\app.ps1 -Stop
```

Add `-Test` to run the Rust tests. With [Bun](https://bun.sh) installed you can instead use `bun run backend` with `bun run dev`, and `bun run lint` to type-check.

The plan for the backend is in [docs/backend-plan.md](docs/backend-plan.md). The screens do not use the database yet.

## Logs

The API writes `logs/app-YYYY-MM-DD.log`, one JSON object per line. Nothing is shown in the app.

It records server starts, crashes and API requests, plus what the browser reports: errors, page visits and action names. It leaves out names, phone numbers and request bodies, although an error message could contain them. Files are deleted after 14 days (checked when the API starts) and are not committed to Git.

The API must be running. Browser entries sent while it is down are lost.

```powershell
Get-Content logs\app-*.log -Tail 50                        # latest entries
Select-String -Path logs\*.log -Pattern '"level":"error"'  # errors only
```

## Architecture

- **Single data layer (`src/data/schoolData.ts`)**: All TypeScript types, formatters (`KES`, `DD/MM/YYYY`, `Africa/Nairobi`), offline queue logic, audit logging, and React Context state live in one file so a real backend API can replace it later.
- **One folder per domain (`src/domains/*`)**: `admin`, `registration`, `finance`, `teachers`, `transport`, `students`, `kitchen`, `sports`, `uniform`, `books`, `library`, `exams`, and `parent`.
- **Shared UI (`src/components/ui`)**: Reusable touch-friendly components designed for fast loading and calm contrast (`>= 44px` mobile hit targets).
- **Role-based route guards (`src/components/layout/RoleGuard.tsx`)**: Enforces screen and navigation visibility across all 11 roles (`Admin`, `Registrar`, `Teacher`, `Bursar`, `Exams officer`, `Transport officer`, `Kitchen manager`, `Sports master`, `Store keeper`, `Librarian`, `Parent`).

## Class Registration Highlights

- **Registrar Admissions**: Name + grade + passed interview confirmation. Displays stream capacities and auto-assigns the stream with fewer active students. A full grade shows the **"No spots"** overflow decision.
- **Strict Class Records**: Uses `toClassRecord()` to expose **only** admission number, name, grade and stream, year and term, and status (`Active`, `Transferred out`, `Withdrawn`).
- **Teacher Class Register**: Teachers only see their assigned classes. Same-day edits are allowed; earlier registers are locked to Admin and require a written correction reason.
- **KEMIS Tab (Registrar & Admin only)**: Tracks UPI, KEMIS status (`Not registered`, `Registered`, `Needs fixing`), date registered, notes, and a missing-UPI checklist.

## What Is Mocked (No Backend / No External API Calls)

1. **Persistence & Sync**: State is stored in `localStorage` (`mlimani_ridge_sms_v2`) rather than a remote database. The **Offline** toggle in the top bar simulates offline mode, queuing class registers and SMS messages locally until reconnected.
2. **Authentication & Roles**: The top-bar role switcher stands in for login/SSO. For Teacher and Parent, a second list picks which person is using the app. A teacher reaches only their assigned classes, and a parent sees only the children linked to them. These checks run in the browser only.
3. **M-Pesa Paybill & STK Push**: Paybill `408210` payments, unmatched queue, and the **STK Push request** button are simulated locally with generated receipt codes—no Safaricom Daraja API calls are made.
4. **SMS Gateway**: Sending messages logs them locally as `Delivered` (or `Queued offline`) without calling an SMS provider.
5. **KEMIS Portal**: UPI records and verification notes are stored locally without connecting to the Ministry of Education KEMIS/NEMIS API.
6. **Starting data**: The app starts with no records, only the class streams and fee amounts set in `src/data/schoolData.ts`. Teachers, guardians, buses, stock, books and other records are added with the buttons at the top of each screen. Use **Clear all data** in the sidebar to return to that empty state.
