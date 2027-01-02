# Exams

How CATs and exams work, from setting the timetable to submitted marks.

**Supervise → mark on paper → enter marks → submit → remarks → publish → report card**

## Who does what

| Who | Can do | Where |
|---|---|---|
| Exams officer, Admin | Add an exam timetable or one paper, pick supervisors, record absences, enter and submit marks, reopen submitted marks | Exams |
| Subject teacher | Add a CAT for their class, enter and submit marks for the subject they teach there | My Portal, or Exams |
| Supervisor | Record who is absent from the paper they supervise. No marks, unless they also teach it | My Portal, or Exams |
| Class teacher | See every subject's marks for their class and write each pupil's remark | My Portal (Results), or Exams |
| Parent | See upcoming papers, and read and print their child's report card once published | Parent portal |

## A paper

A paper is one subject, for one class, at one date and time. An exam such as "End of term" is all the papers
with that name.

**New exam timetable** takes a name, the grades, and a list of date, time and subject. Every class in those
grades gets every paper. It adds all of them or none:

- No class can have two papers at the same time, or the same paper twice in one exam.
- No paper can be dated in the past.
- Each paper gets a supervisor, as under **Supervisors** below. The exams office can change any of them.

**Add CAT or exam** adds a single paper. Choosing a grade with no stream adds one paper for each stream.
It is refused if the class already has a paper at that date and time. Papers added before this check existed
are left as they are.

## On the day

A teacher's **My Portal** shows **Your exams today** (to mark or to supervise) and **Marks you still have to
submit** (earlier papers). The exams office sees **Today's papers** and **Waiting for marks** on the
**Exam day** tab.

| Status | Meaning |
|---|---|
| Scheduled | Not started. Nothing can be recorded. |
| Marks Missing | Started, and some pupils have no mark and are not marked absent |
| Ready to submit | Every pupil has a mark or is absent |
| Submitted | Locked |

## Rules the server enforces

- Absences and marks open at the paper's start time, by the school's clock (Nairobi), never the device's.
- Marks are from 0 to 100. Only the subject's teacher in that class, or the exams office, enters them.
- A pupil is either marked or absent. An absent pupil has no mark, and it does not count in any average.
- Absences are recorded by the supervisor. After the day of the paper, its subject teacher may record them too.
- A teacher only fills in missing marks. A saved mark or absence is locked to them; the exams office can correct it.
- Marks can be submitted only when every pupil in the class is marked or absent.
- Submitted marks and absences cannot change until the exams office reopens the paper.
- While a teacher supervises a paper, on that day they get that class's list, including health notes.
- Timetables, supervisors, absences, marks, submitting and reopening are written to the audit log.

## Results and the report card

Results are published for one CAT or exam of one class, by the exams office, on the **Results** tab.
**Publish all ready classes** does every class that is ready.

- Every paper of that CAT or exam for the class has to be submitted.
- For an exam (not a CAT), every pupil also needs the class teacher's remark for the term.
- **Parents see no mark until it is published.**
- While an exam is published, the class's remarks for that term are locked.
- **Withdraw from parents** hides the results again. Reopening a submitted paper does the same by itself,
  so it has to be published again after the correction.

A report card covers one term: each subject's score and level in each published CAT and exam, the average of
each, the lessons attended and the class teacher's remark. CATs and exams are shown in separate columns and
are not combined into one term mark, since the school has not said how to weigh them. Absences and missing
marks are left out of an average. A parent can switch between terms and print.

Lessons are counted by the term dates in the school calendar.

## Supervisors

A supervisor is never a teacher who is busy with another paper at that time, on approved leave that day, or the
one who teaches that subject to that class. Among the rest, a teacher from the subject's department comes
first, then whoever has the fewest duties. If nobody fits, the paper has no supervisor. Choosing by hand is
held to the same rules about time and leave.

When an Admin approves leave, the teacher's papers in those days that have not started are given to someone
else by the same rules.

**Subjects** follow KICD's curriculum designs (revised 2024), listed in `backend/src/school/curriculum.rs`.
A class can only be given a subject KICD sets for its grade, and it sits papers only in the subjects it takes.
The Pastoral Programme has a lesson but is not a learning area, so it has no papers. PE is not a subject of its
own: it is part of Creative Activities (Grades 1 to 3) and Creative Arts (Grades 4 to 6). The number of lessons
a week on the teaching timetable is not checked against KICD's.

**Departments** are groups of subjects and make themselves: the first time a subject gets a teacher, the
database puts it in Languages, Mathematics and Sciences, or Humanities and Arts by its name. A subject is in
one department at most. A teacher belongs to the department of every subject they teach, so often to several,
and there is no separate list of members to keep. An Admin can group subjects another way on the **Teachers**
screen by removing a department and adding their own; subjects already placed are left where they are. A
subject left without a department is placed again the next time it is given to a class. Where most teachers teach many subjects, most belong to several departments and the
preference makes little difference. Changing departments does not change supervisors already picked.

Papers added one at a time with **Add CAT or exam** get no supervisor.

`POST /api/departments` takes `{name, subjects}` and `DELETE /api/departments/{id}` removes one.

## The school calendar

An Admin enters the year's programme on the **Calendar** page: term dates, holidays, exam weeks and events.
Teachers and the exams office see the same page; parents see what is coming up in their portal.

- A paper cannot be set on a holiday.
- Once a year has any term dates, its papers must fall inside a term. A year with none is not restricted.
- Terms cannot overlap, and each is entered once a year.
- Exam weeks and events are information only. They do not restrict anything.
- The rules apply when a paper is added. Adding a holiday later does not move or remove papers already set.
- A date in no entered term is counted for attendance by the months January–April, May–August or
  September–December.

The calendar does not start a new term for fees. That is still done under Finance.
`POST /api/calendar` takes `{kind, title, starts, ends}` and `DELETE /api/calendar/{id}` removes an entry.
The rules are in `backend/src/school/calendar.rs`.

## Where the data is

Everything is in PostgreSQL. The browser keeps none of it: every change goes to the server, and the screen
reads the result back. Tables: `exams`, `exam_marks`, `exam_absences`,
`result_publications`, `report_remarks` (`backend/migrations/0007`, `0010` and `0011`; departments in `0013` and `0014`).

Migration `0010` splits any older paper that covered a whole grade into one paper for each stream, keeping
its marks.

| Request | Does |
|---|---|
| `POST /api/exam-timetable` | Add a whole timetable |
| `POST /api/exams` | Add one paper |
| `PUT /api/exams/{id}/supervisor` | `{teacherId}`, empty for none |
| `PUT /api/exams/{id}/absences/{student}` | `{absent: true or false}` |
| `PUT /api/exams/{id}/marks` | `{studentId, score}`, null clears |
| `POST /api/exams/{id}/submit` | Lock the marks |
| `POST /api/exams/{id}/reopen` | Unlock them |
| `POST /api/results/publish` and `/withdraw` | `{name, year, term, grade, stream}` |
| `PUT /api/results/remarks/{student}` | `{year, term, body}`, empty removes it |

The rules are in `backend/src/school/exams.rs` and `results.rs`, the screens in `src/domains/exams/`.

## Dummy data

`scripts\app.ps1 -DummyData` shows a school part way through its exams, made through the same functions the
app uses, so every rule above applies to it:

- **CAT 1**, two weeks ago: all marked and submitted.
- **End of term**, first day (the last school day): a third of the classes submitted, a third part way, a
  third not begun.
- **End of term**, today and the next school day: scheduled, with supervisors and no marks.
- Now and then a pupil is absent.
- CAT 1 is published for every class but the last two, left for you to publish.
- Grades 1 to 3 already have their class teachers' remarks.
- A calendar: this term, next year's Term 1, holidays, an exam week and two events.

"Today" is the day the command is run (the next school day if the school is closed). The command refuses a
database that already has guardians, payments, exams or other records.

## Not built yet

- A way to weigh CATs and exams into one term mark.
- Telling parents by message that results are out.
