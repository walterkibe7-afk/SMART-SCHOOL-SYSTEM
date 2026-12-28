# Plan: real login

Phase 2 of [the backend plan](backend-plan.md). **Login is built**; the sections after "Next" are not.

## What this gives, and what it does not

After this phase, people sign in as themselves and the server knows who they are and their role. The role switcher is gone.

School data is in the database and the server limits what each role is sent. Finish "Before real use" below before giving real parents accounts.

## How sign-in works

- **Username and password.** Staff use their email address. Parents use their phone number (`+2547...`).
- **An Admin creates each account** and gets a temporary password, shown once. The user must change it at first sign-in.
- **Teachers may also sign themselves up** (`POST /api/auth/signup`, open to anyone). The account is always a Teacher and cannot sign in until an Admin approves it on the Accounts screen, which shows the teacher record it would open. Nobody else can self-register. At most 30 sign-ups an hour, and 100 waiting.
- **Forgotten password:** an Admin resets it. No SMS or email provider is needed. SMS codes can be added later.
- **Session:** a random token in an `HttpOnly`, `SameSite=Strict` cookie. Redis stores only the token's hash. It ends after 8 hours idle, or 7 days at most.
- Disabling an account, resetting its password or changing its role ends all its sessions at once.

## Database

New migration `0002_users.sql`:

| Column | Notes |
|---|---|
| `id` | uuid |
| `username` | unique, stored lower case |
| `display_name` | |
| `role` | one of the 11 roles |
| `password_hash` | Argon2id |
| `must_change_password` | true for temporary passwords |
| `disabled_at` | empty while active |
| `created_at` | |

Links from an account to a guardian or teacher record are added when those tables exist.

## API

| Route | Who | Does |
|---|---|---|
| `POST /api/auth/login` | anyone | checks the password, sets the cookie |
| `POST /api/auth/logout` | signed in | ends the session |
| `GET /api/auth/me` | signed in | name, role, whether the password must change |
| `POST /api/auth/password` | signed in | changes own password, ends other sessions |
| `GET`, `POST /api/users` | Admin | lists and creates accounts (never an Admin) |
| `PATCH /api/users/{id}` | Admin | changes role, disables, resets password |

`/api/health` and `/api/logs` stay open.

Rules:

- Every other route requires a session by default. Each states which roles may call it.
- With a temporary password, only `me`, `password` and `logout` work.
- A wrong username and a wrong password give the same answer.
- After 5 failures for a username, sign-in for it pauses for 15 minutes (counted in Redis).
- Requests that change data must come from the app's own origin.
- Sign-ins, failures and account changes go to `audit_log`. Passwords and tokens are never logged.

The first Admin is created with a command run on the server, which asks for the password. No default password is stored in the code.

## Screens

- Sign-in page, and a change-password page.
- "Accounts" page for Admin.
- Top bar: the user's name and "Sign out", replacing the role switcher and the person picker.
- `useSchool()` takes `role` and `userName` from `/api/auth/me`, so other screens change little.

The backend plan said the switcher would become development-only. Remove it instead: the containers run the Vite development server, so a "development-only" control would still appear. For testing, a script creates one local account per role.

Until teachers and guardians are in the database, a signed-in teacher or parent is matched to the browser's demo record by email or phone. With no match, they see no records.

## Steps

1. Users table, password hashing, create-admin command.
2. Sessions, login, logout, `me`, rate limit, permission check.
3. Account management routes.
4. Sign-in and password pages; remove the switcher.
5. Accounts page; README.

All in one branch and one pull request.

## Tests

Sign in and out; wrong password; rate limit; expired and revoked sessions; disabled account; forced password change; each protected route refused without a session and with the wrong role; request from another origin refused.

These need real PostgreSQL and Redis. Tests now run during an image build, which cannot reach them, so `scripts/app.ps1 -Test` changes to run them in a container beside a temporary database and Redis.

## The parent portal (built)

Both parents share one account and password, and either one's phone number signs in. They sign up with their phone numbers and their children's admission numbers, and an Admin confirms each child. The plan it came from:

The backend plan leaves the portal to phase 6. Bring a thin slice of it forward, straight after login:

1. Students, guardians and teacher classes move to the database. A child can have more than one guardian.
2. Registers move to the database.
3. Add the teacher's note.
4. A parent portal route returns only the signed-in parent's children: today's attendance, fee balance and notes. The balance is entered by staff until finance moves over.

Notes go from the parent to the class teacher only.

## Teacher lesson register

Built with step 2 above, on Grades 1 to 6 as they are now. Higher grades come later.

- A teacher sees their own timetable and opens a lesson from it. They cannot mark a lesson they do not teach.
- The class list shows names and admission numbers.
- Everyone starts unticked. A tick means present, Late can be marked, and anyone left unticked is recorded absent.
- Each register keeps the class, subject, teacher, date and lesson.
- "Today's attendance" in the parent portal lists each lesson and its mark.

## Before real use

- HTTPS, with the cookie marked `Secure`.
- A production build of the front end, not the development server.
- Backups with a tested restore.
- The Data Protection Act checks in the backend plan.
