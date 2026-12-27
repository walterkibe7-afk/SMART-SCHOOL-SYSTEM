# Plan: the registrar

## What a registrar does

The registrar keeps the official record of every learner, from first enquiry until after they leave. Job descriptions vary by school, but these duties recur in the ones read ([US Bureau of Indian Education][bie], [Princeton ISD][princeton], [Jefferson City Schools][jcps]). No job description for a Kenyan primary school registrar was found.

- Enrol new learners, and check their birth certificate, grade and previous school records.
- Keep each current and past learner's record accurate, complete and confidential.
- Process transfers and withdrawals, and send records to the next school.
- Answer requests for records, and issue letters.
- Look after attendance records and report cards.
- Compile monthly, yearly and special reports.

In Kenya there is also registration on KEMIS, the ministry's learner system.

## What Kenyan rules ask for

From the [Basic Education Regulations, 2015][regs]:

| Regulation | The school must keep | In the system now |
|---|---|---|
| 61 | Learner's name and date of birth | Name only |
| 61 | Medical history and special needs | A note that nobody can edit |
| 62 | Parent's name, nationality and residence | Name and home area |
| 62 | Parent's occupation and two phone contacts | One phone number |
| 63(d) | Admissions register with date and number | Data is there, no register to print |
| 63(e) | Parents register | Data is there, no register to print |
| 63(g) | Daily attendance registers | Per lesson, not per day |
| 63(h) | Learners' progress reports | Marks are kept in one browser only |
| 63(i) | Register of transfers, drop-outs and completions | A status with no date, reason or destination |
| 63(k) | Register of disciplinary action | A note that nobody can edit |

- Regulation 63 asks for these registers in both hard and soft copy, so each needs a print view.
- Regulation 43 says a learner is transferred by the County Director of Education, on a parent's written request, on medical grounds, or because of insecurity or natural calamity.
- Regulation 58 lets a learner move up each year, except on medical advice or after missing a year.

From the data protection regulator's [guidance for schools][odpc]:

- A parent or guardian gives consent for a child.
- Health details need stronger protection.
- A written request to see records must be met within seven days.
- The school must set how long it keeps records.

KEMIS details come from a [software vendor's checklist][edupath], not the ministry. It lists the birth certificate *entry* number (not the printed serial number), nationality, place of birth, guardian ID, previous school and special needs. Confirm the list with the sub-county education office before building the form.

## What the registrar can do today

Admit a learner (name, gender, grade, interview passed), change a status, change class capacity, add and link guardians, assign a bus route, and record KEMIS details.

Problems found in the code:

1. **The year and term are fixed at 2026, Term 3** (`backend/src/school/write.rs`). Learners admitted in January 2027 would be recorded in the wrong year, with an `MR-2026-` number.
2. There is no way to move learners up a grade, and no "Completed" status for Grade 6 leavers.
3. A learner's name, a guardian's phone number and a learner's stream cannot be corrected after saving.
4. A learner has one class, with no history of earlier years.

## Stages

Each stage is one pull request that leaves the app working, with tests for who can see and change what.

### 1. School year and moving up (before January admissions)

- Tables `school_years`, `terms` and `enrolments` (learner, year, grade, stream, outcome). Existing learners get a 2026 enrolment.
- An Admin opens the next year. Admissions use the open year and term.
- An end-of-year screen: every learner moves up by default, and the registrar marks the exceptions with a reason. Grade 6 becomes "Completed".
- Move a learner between Blue and Yellow, within capacity.

### 2. Complete learner file

- Learner: date of birth, birth certificate entry number, nationality, place of birth, previous school, special needs, medical history.
- Guardian: nationality, occupation, second phone, ID number, and who to call first.
- Editing for both, with each change in the audit log.
- A "Missing information" list, so existing records can be filled in gradually. Admission stays quick: only the essentials are required on the day.

### 3. Transfers, withdrawals and completions

- Replace the status dropdown with a form: date, reason, destination school, who asked, and the county approval reference.
- A clearance check before leaving: fees, textbooks, library books, uniform. It warns but does not block. The book and uniform checks wait until those records are in the database.
- Transfers in: previous school, and which records have arrived.
- A printable leaving letter.

### 4. Registers, letters and reports

- Printable registers: admissions, parents, and transfers, drop-outs and completions. Also as CSV.
- Letters: admission offer, confirmation of enrolment, leaving letter.
- Counts by class, gender and status, plus KEMIS progress.
- Attendance: a daily summary per class, with learners absent three days running.

### 5. Applications and waiting list

- Enquiry, application, interview booked, passed or declined, offered, admitted.
- A waiting list per grade, used when a grade is full.
- Admitting someone copies their application, so nothing is typed twice.

### 6. Documents and privacy

- Scans of the birth certificate, guardian ID and previous reports. Only the registrar and Admin can open them, and each view is logged.
- Consent recorded with a date.
- A log of record requests with the seven-day deadline.
- Removal of old records once the school sets a period.

This comes last because it needs file storage and tested backups.

## Who does what

| Task | Registrar | Admin | Class teacher | Subject teacher |
|---|---|---|---|---|
| Admissions, learner and guardian details | Change | Change | See own class | See own classes |
| Transfers and withdrawals | Change | Change | See own class | No |
| Moving up a grade | Prepare | Approve | Suggest exceptions | No |
| Medical history | Change | Change | See own class | Alerts only |
| Class and subject teachers | See | Change | See own class | See own subjects |
| Lesson registers | See | Correct | See own class | Take own lessons |
| KEMIS and documents | Change | Change | No | No |

Two of these change what happens today. The registrar cannot currently see health notes or registers, and every teacher of a class can see its health notes.

## To decide

1. Should the registrar assign class teachers, or only the Admin (as now)?
2. Does the class teacher take one daily register, as well as the lesson registers?
3. Who approves learners moving up: the Admin alone, or the head teacher too?
4. How long are records kept after a learner leaves?

[bie]: https://bie.edu/sites/default/files/documents/idc010354.pdf
[princeton]: https://princetonisd.tedk12.com/hire/ViewJob_Description.aspx?JobID=2937
[jcps]: https://jcps.tedk12.com/hire/ViewJob_Description.aspx?JobID=4371
[regs]: https://new.kenyalaw.org/akn/ke/act/ln/2015/39/eng@2022-12-31
[odpc]: https://www.odpc.go.ke/wp-content/uploads/2024/02/ODPC-Guidance-Note-for-the-Education-Sector.pdf
[edupath]: https://www.edupath.co.ke/blog/kemis-learner-registration-checklist-kenya
