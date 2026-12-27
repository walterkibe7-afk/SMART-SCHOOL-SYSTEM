# Mlimani Ridge School — Front-End School Management System

A mobile-first, front-end only web app for a private Kenyan school (Grades 1–6, Blue and Yellow streams), built with React, TypeScript, Tailwind CSS, and `react-router-dom`.

## Architecture

- **Single data layer (`src/data/schoolData.ts`)**: All TypeScript types, Kenyan seed data (~122 students across Grade 1–6), formatters (`KES`, `DD/MM/YYYY`, `Africa/Nairobi`), offline queue logic, audit logging, and React Context state live in one file so a real backend API can replace it later.
- **One folder per domain (`src/domains/*`)**: `admin`, `registration`, `finance`, `teachers`, `transport`, `students`, `kitchen`, `sports`, `uniform`, `books`, `library`, `exams`, and `parent`.
- **Shared UI (`src/components/ui`)**: Reusable touch-friendly components designed for fast loading and calm contrast (`>= 44px` mobile hit targets).
- **Role-based route guards (`src/components/layout/RoleGuard.tsx`)**: Enforces screen and navigation visibility across all 11 roles (`Admin`, `Registrar`, `Teacher`, `Bursar`, `Exams officer`, `Transport officer`, `Kitchen manager`, `Sports master`, `Store keeper`, `Librarian`, `Parent`).

## Class Registration Highlights

- **Registrar Admissions**: Name + grade + passed interview confirmation. Displays stream capacities and auto-assigns the stream with fewer active students. Grade 2 is seeded full (`10/10` Blue, `10/10` Yellow) to demonstrate the **"No spots"** overflow decision workflow.
- **Strict Class Records**: Uses `toClassRecord()` to expose **only** admission number, name, grade and stream, year and term, and status (`Active`, `Transferred out`, `Withdrawn`).
- **Teacher Class Register**: Teachers only see their assigned classes (demo teacher Mary Akinyi is assigned Grade 1 Blue and Grade 2 Yellow). Same-day edits are allowed; earlier registers are locked to Admin and require a written correction reason.
- **KEMIS Tab (Registrar & Admin only)**: Tracks UPI, KEMIS status (`Not registered`, `Registered`, `Needs fixing`), date registered, notes, and a missing-UPI checklist.

## What Is Mocked (No Backend / No External API Calls)

1. **Persistence & Sync**: State is stored in `localStorage` (`mlimani_ridge_sms_v1`) rather than a remote database. The **Offline** toggle in the top bar simulates offline mode, queuing class registers and SMS messages locally until reconnected.
2. **Authentication & Roles**: The top-bar role switcher stands in for login/SSO. The Parent Portal defaults to demo parent **Grace Wanjiku Kamau** (`Brian Kamau` in Grade 1 Blue and `Stacy Wanjiku` in Grade 4 Yellow).
3. **M-Pesa Paybill & STK Push**: Paybill `408210` payments, unmatched queue, and the **STK Push request** button are simulated locally with generated receipt codes—no Safaricom Daraja API calls are made.
4. **SMS Gateway**: Sending messages logs them locally as `Delivered` (or `Queued offline`) without calling an SMS provider.
5. **KEMIS Portal**: UPI records and verification notes are stored locally without connecting to the Ministry of Education KEMIS/NEMIS API.
6. **Seed Data**: ~122 realistic Kenyan students, 10 teachers, 4 buses/routes, menus, uniform items, textbooks, library loans, exams, and audit history are generated deterministically inside `src/data/schoolData.ts`. Use **Reset demo data** in the sidebar to restore initial seed values.
