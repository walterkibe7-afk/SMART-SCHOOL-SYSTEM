//! CATs, exams and exam day. A teacher marks only the subjects they teach, and records absences
//! only for the papers they supervise. See `docs/exams.md`.

use super::{calendar, curriculum, allow, date, one_of, optional, own_records, record, required, time_of_day, today, fees};
use crate::{
    auth::User,
    error::{reject, Result},
    AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use chrono::NaiveTime;
use serde_json::{json, Value};
use sqlx::PgConnection;

const MARKERS: [&str; 3] = ["Admin", "Exams officer", "Teacher"];
const OFFICE: [&str; 2] = ["Admin", "Exams officer"];
/// Held while papers are added, so two people cannot both take the same hour.
const LOCK: &str = "SELECT pg_advisory_xact_lock(hashtext('exam timetable'))";
const SAVED: &str = "A saved mark is locked. Ask the exams office to correct it.";
/// Enough for every paper of a long exam week.
const MOST_PAPERS: usize = 40;

/// One paper of one class.
#[derive(sqlx::FromRow)]
struct Paper {
    name: String,
    subject: String,
    grade: i32,
    stream: String,
    day: String,
    time: String,
    supervisor: String,
    submitted: bool,
}

impl Paper {
    fn label(&self) -> String {
        format!("{}, {}, Grade {} {}", self.name, self.subject, self.grade, self.stream)
    }

    /// By the school's clock. Nothing about a paper is recorded before it starts.
    fn started(&self, state: &AppState) -> bool {
        let now = (today(state).to_string(), time_of_day(state).format("%H:%M").to_string());
        (self.day.clone(), self.time.clone()) <= now
    }

    fn open(&self, state: &AppState) -> Result<()> {
        if !self.started(state) {
            return reject(StatusCode::BAD_REQUEST, "This paper has not started yet.");
        }
        if self.submitted {
            return reject(StatusCode::CONFLICT, "These marks are submitted. Ask the exams office to reopen them.");
        }
        Ok(())
    }
}

async fn paper(state: &AppState, id: &str) -> Result<Paper> {
    let found: Option<Paper> = sqlx::query_as(
        "SELECT name, subject, grade, stream, date::text AS day, time, coalesce(supervisor_id::text, '') AS supervisor,
             submitted_at IS NOT NULL AS submitted FROM exams WHERE id::text = $1",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    match found {
        Some(paper) => Ok(paper),
        None => reject(StatusCode::NOT_FOUND, "There is no such paper."),
    }
}

/// Times are compared as text, so they have to be written one way.
fn clock(value: &str) -> Result<String> {
    match NaiveTime::parse_from_str(value, "%H:%M") {
        Ok(time) => Ok(time.format("%H:%M").to_string()),
        Err(_) => reject(StatusCode::BAD_REQUEST, "Enter a valid time."),
    }
}

/// A class sits a paper only in a subject it takes, and nobody is examined in the Pastoral Programme.
async fn takes(db: &mut PgConnection, grade: i32, stream: &str, subject: &str) -> Result<bool> {
    if subject.eq_ignore_ascii_case(curriculum::PASTORAL) {
        return Ok(false);
    }
    let (takes,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM class_subjects WHERE grade = $1 AND $2 IN ('', stream) AND lower(subject) = lower($3))",
    )
    .bind(grade)
    .bind(stream)
    .bind(subject)
    .fetch_one(db)
    .await?;
    Ok(takes)
}

async fn must_teach(state: &AppState, user: &User, grade: i32, stream: &str, subject: &str) -> Result<()> {
    if user.role != "Teacher" {
        return Ok(());
    }
    let (teaches,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM class_subjects WHERE grade = $1 AND stream = $2
             AND lower(subject) = lower($3) AND teacher_id::text = ANY($4))",
    )
    .bind(grade)
    .bind(stream)
    .bind(subject)
    .bind(own_records(&state.db, "teachers", user).await?)
    .fetch_one(&state.db)
    .await?;
    if !teaches {
        return reject(StatusCode::FORBIDDEN, "You do not teach this subject in this class.");
    }
    Ok(())
}

pub async fn add(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &MARKERS)?;
    let name = required(&body, "name", 100)?;
    let kind = one_of(&body, "kind", &["CAT", "Exam"])?;
    let subject = required(&body, "subject", 60)?;
    let Some(grade) = body["grade"].as_i64().filter(|g| (1..=6).contains(g)) else {
        return reject(StatusCode::BAD_REQUEST, "Choose a grade.");
    };
    let stream = optional(&body, "stream", 20)?;
    if !["", "Blue", "Yellow"].contains(&stream.as_str()) {
        return reject(StatusCode::BAD_REQUEST, "One of the choices is not valid.");
    }
    must_teach(&state, &user, grade as i32, &stream, &subject).await?;
    let day = date(&required(&body, "date", 10)?)?;
    calendar::school_is_open(&state, day).await?;
    let day = day.to_string();
    let time = clock(&required(&body, "time", 5)?)?;
    let mut tx = state.db.begin().await?;
    sqlx::query(LOCK).execute(&mut *tx).await?;
    let (busy,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM exams WHERE grade = $1 AND $2 IN ('', stream) AND date = $3::text::date AND time = $4)",
    )
    .bind(grade as i32)
    .bind(&stream)
    .bind(&day)
    .bind(&time)
    .fetch_one(&mut *tx)
    .await?;
    if busy {
        return reject(StatusCode::CONFLICT, "That class already has a paper at this date and time.");
    }
    if !takes(&mut tx, grade as i32, &stream, &subject).await? {
        return reject(StatusCode::BAD_REQUEST, "No chosen class sits a paper in that subject.");
    }
    let (year, term) = fees::current(&state.db).await?;
    let ids: Vec<String> = sqlx::query_scalar(
        "INSERT INTO exams (name, kind, subject, grade, stream, date, time, venue, term, year)
         SELECT $1, $2, $3, $4, stream, $6::text::date, $7, $8, $9, $10 FROM streams
         WHERE grade = $4 AND $5 IN ('', stream) AND EXISTS (SELECT 1 FROM class_subjects c
             WHERE c.grade = streams.grade AND c.stream = streams.stream AND lower(c.subject) = lower($3))
         ORDER BY stream RETURNING id::text",
    )
    .bind(&name)
    .bind(&kind)
    .bind(&subject)
    .bind(grade as i32)
    .bind(&stream)
    .bind(&day)
    .bind(&time)
    .bind(optional(&body, "venue", 100)?)
    .bind(term)
    .bind(year)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    let Some(id) = ids.first() else {
        return reject(StatusCode::BAD_REQUEST, "There is no such class.");
    };
    record(&state, &user, "Exams", "Exam Scheduled", &format!("{kind}: {name}, {subject}, Grade {grade} {stream}")).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

/// Gives a paper a supervisor who is free, not on approved leave that day and does not teach the
/// subject to that class: one from the subject's department first, then whoever has the fewest duties.
/// The paper is left without one if nobody fits.
async fn pick_supervisor(db: &mut PgConnection, id: &str) -> Result<()> {
    sqlx::query(
        "UPDATE exams e SET supervisor_id = (
             SELECT t.id FROM teachers t
             WHERE NOT EXISTS (SELECT 1 FROM exams o WHERE o.supervisor_id = t.id AND o.id <> e.id
                               AND o.date = e.date AND o.time = e.time)
               AND NOT EXISTS (SELECT 1 FROM class_subjects c WHERE c.teacher_id = t.id AND c.grade = e.grade
                               AND c.stream = e.stream AND lower(c.subject) = lower(e.subject))
               AND NOT EXISTS (SELECT 1 FROM leave_requests l WHERE l.teacher_id = t.id AND l.status = 'Approved'
                               AND e.date BETWEEN l.start_date AND l.end_date)
             ORDER BY EXISTS (SELECT 1 FROM class_subjects c
                     JOIN department_subjects theirs ON lower(theirs.subject) = lower(c.subject)
                     JOIN department_subjects paper ON paper.department_id = theirs.department_id
                     WHERE c.teacher_id = t.id AND lower(paper.subject) = lower(e.subject)) DESC,
                 (SELECT count(*) FROM exams o WHERE o.supervisor_id = t.id), t.name
             LIMIT 1)
         WHERE e.id::text = $1",
    )
    .bind(id)
    .execute(db)
    .await?;
    Ok(())
}

/// When leave is approved, hands the teacher's papers that have not started to someone else.
pub(super) async fn cover_leave(state: &AppState, leave: &str) -> Result<()> {
    let mut tx = state.db.begin().await?;
    sqlx::query(LOCK).execute(&mut *tx).await?;
    let papers: Vec<String> = sqlx::query_scalar(
        "SELECT e.id::text FROM exams e JOIN leave_requests l ON l.teacher_id = e.supervisor_id
         WHERE l.id::text = $1 AND l.status = 'Approved' AND e.date BETWEEN l.start_date AND l.end_date
           AND (e.date::text, e.time) > ($2, $3) ORDER BY e.date, e.time",
    )
    .bind(leave)
    .bind(today(state).to_string())
    .bind(time_of_day(state).format("%H:%M").to_string())
    .fetch_all(&mut *tx)
    .await?;
    for id in &papers {
        pick_supervisor(&mut tx, id).await?;
    }
    tx.commit().await?;
    Ok(())
}

/// A whole exam at once: each paper for every class of the chosen grades that takes the subject, or nothing at all.
/// Each gets a supervisor, as `pick_supervisor` says.
pub async fn timetable(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &OFFICE)?;
    let name = required(&body, "name", 100)?;
    let kind = one_of(&body, "kind", &["CAT", "Exam"])?;
    let venue = optional(&body, "venue", 100)?;
    let grades: Vec<i32> =
        body["grades"].as_array().into_iter().flatten().filter_map(|g| g.as_i64()).map(|g| g as i32).collect();
    if grades.is_empty() || grades.iter().any(|g| !(1..=6).contains(g)) {
        return reject(StatusCode::BAD_REQUEST, "Choose a grade.");
    }
    let mut papers = Vec::new();
    for paper in body["papers"].as_array().into_iter().flatten() {
        let day = date(&required(paper, "date", 10)?)?;
        if day < today(&state) {
            return reject(StatusCode::BAD_REQUEST, "A paper cannot be set in the past.");
        }
        calendar::school_is_open(&state, day).await?;
        papers.push((day.to_string(), clock(&required(paper, "time", 5)?)?, required(paper, "subject", 60)?));
    }
    if papers.is_empty() || papers.len() > MOST_PAPERS {
        return reject(StatusCode::BAD_REQUEST, "Add from 1 to 40 papers.");
    }
    let (year, term) = fees::current(&state.db).await?;
    let classes: Vec<(i32, String)> =
        sqlx::query_as("SELECT grade, stream FROM streams WHERE grade = ANY($1) ORDER BY grade, stream")
            .bind(&grades)
            .fetch_all(&state.db)
            .await?;
    let mut tx = state.db.begin().await?;
    sqlx::query(LOCK).execute(&mut *tx).await?;
    let mut added = 0;
    for (day, time, subject) in &papers {
        let mut sitting = 0;
        for (grade, stream) in &classes {
            if !takes(&mut tx, *grade, stream, subject).await? {
                continue;
            }
            sitting += 1;
            let (busy, twice): (bool, bool) = sqlx::query_as(
                "SELECT EXISTS (SELECT 1 FROM exams WHERE grade = $1 AND stream = $2 AND date = $3::text::date AND time = $4),
                        EXISTS (SELECT 1 FROM exams WHERE grade = $1 AND stream = $2 AND lower(name) = lower($5)
                                AND lower(subject) = lower($6) AND term = $7 AND date >= $8::text::date - 90)",
            )
            .bind(grade)
            .bind(stream)
            .bind(day)
            .bind(time)
            .bind(&name)
            .bind(subject)
            .bind(&term)
            .bind(day)
            .fetch_one(&mut *tx)
            .await?;
            if busy {
                return reject(StatusCode::CONFLICT, "A class would have two papers at the same time. Nothing was added.");
            }
            if twice {
                return reject(StatusCode::CONFLICT, "A class already has that paper in this exam. Nothing was added.");
            }
            let (id,): (String,) = sqlx::query_as(
                "INSERT INTO exams (name, kind, subject, grade, stream, date, time, venue, term, year)
                 VALUES ($1, $2, $3, $4, $5, $6::text::date, $7, $8, $9, $10) RETURNING id::text",
            )
            .bind(&name)
            .bind(&kind)
            .bind(subject)
            .bind(grade)
            .bind(stream)
            .bind(day)
            .bind(time)
            .bind(&venue)
            .bind(&term)
            .bind(year)
            .fetch_one(&mut *tx)
            .await?;
            pick_supervisor(&mut tx, &id).await?;
        }
        if sitting == 0 {
            return reject(StatusCode::BAD_REQUEST, "No chosen class sits one of these subjects. Nothing was added.");
        }
        added += sitting;
    }
    tx.commit().await?;
    record(&state, &user, "Exams", "Exam Timetable Added", &format!("{kind}: {name}, {added} papers")).await?;
    Ok((StatusCode::CREATED, Json(json!({ "added": added }))))
}

/// An empty teacher leaves the paper without a supervisor.
pub async fn supervisor(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &OFFICE)?;
    let teacher = optional(&body, "teacherId", 40)?;
    let paper = paper(&state, &id).await?;
    let mut name = "nobody".to_owned();
    if !teacher.is_empty() {
        let found: Option<(String, bool, bool)> = sqlx::query_as(
            "SELECT t.name, EXISTS (SELECT 1 FROM exams o WHERE o.supervisor_id = t.id AND o.date = $2::text::date
                 AND o.time = $3 AND o.id::text <> $4),
                 EXISTS (SELECT 1 FROM leave_requests l WHERE l.teacher_id = t.id AND l.status = 'Approved'
                         AND $2::text::date BETWEEN l.start_date AND l.end_date)
             FROM teachers t WHERE t.id::text = $1",
        )
        .bind(&teacher)
        .bind(&paper.day)
        .bind(&paper.time)
        .bind(&id)
        .fetch_optional(&state.db)
        .await?;
        let Some((found, busy, away)) = found else {
            return reject(StatusCode::BAD_REQUEST, "That choice is not valid.");
        };
        if busy {
            return reject(StatusCode::CONFLICT, "That teacher supervises another paper at that time.");
        }
        if away {
            return reject(StatusCode::CONFLICT, "That teacher is on approved leave that day.");
        }
        name = found;
    }
    sqlx::query("UPDATE exams SET supervisor_id = nullif($2, '')::uuid WHERE id::text = $1")
        .bind(&id)
        .bind(&teacher)
        .execute(&state.db)
        .await?;
    record(&state, &user, "Exams", "Supervisor Set", &format!("{}: {name}", paper.label())).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Marks a pupil absent from a paper, or present again.
pub async fn absence(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path((id, student)): Path<(String, String)>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &MARKERS)?;
    let Some(absent) = body["absent"].as_bool() else {
        return reject(StatusCode::BAD_REQUEST, "Fill in every required field.");
    };
    let paper = paper(&state, &id).await?;
    // After the day of the paper its subject teacher may too, or they could never submit their marks.
    if user.role == "Teacher" && !own_records(&state.db, "teachers", &user).await?.contains(&paper.supervisor) {
        if paper.day >= today(&state).to_string() {
            return reject(StatusCode::FORBIDDEN, "Only the supervisor of this paper records who is absent.");
        }
        must_teach(&state, &user, paper.grade, &paper.stream, &paper.subject).await?;
    }
    paper.open(&state)?;
    let found: Option<(String, bool)> = sqlx::query_as(
        "SELECT admission_number, EXISTS (SELECT 1 FROM exam_marks m WHERE m.exam_id::text = $4 AND m.student_id = s.id)
         FROM students s WHERE s.id::text = $1 AND s.grade = $2 AND s.stream = $3 AND s.status = 'Active'",
    )
    .bind(&student)
    .bind(paper.grade)
    .bind(&paper.stream)
    .bind(&id)
    .fetch_optional(&state.db)
    .await?;
    let Some((admission, marked)) = found else {
        return reject(StatusCode::NOT_FOUND, "This pupil does not sit this exam.");
    };
    if absent {
        if marked {
            return reject(StatusCode::CONFLICT, "This pupil has a mark. Clear it before marking them absent.");
        }
        sqlx::query(
            "INSERT INTO exam_absences (exam_id, student_id, recorded_by) VALUES ($1::text::uuid, $2::text::uuid, $3)
             ON CONFLICT DO NOTHING",
        )
        .bind(&id)
        .bind(&student)
        .bind(&user.name)
        .execute(&state.db)
        .await?;
    } else if user.role == "Teacher" {
        return reject(StatusCode::FORBIDDEN, "A saved absence is locked. Ask the exams office to correct it.");
    } else {
        sqlx::query("DELETE FROM exam_absences WHERE exam_id::text = $1 AND student_id::text = $2")
            .bind(&id)
            .bind(&student)
            .execute(&state.db)
            .await?;
    }
    let shown = if absent { "absent" } else { "present" };
    record(&state, &user, "Exams", "Attendance Recorded", &format!("{admission} · {}: {shown}", paper.label())).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The subject teacher's word that a paper's marks are complete. They are locked after it.
pub async fn submit(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &MARKERS)?;
    let paper = paper(&state, &id).await?;
    must_teach(&state, &user, paper.grade, &paper.stream, &paper.subject).await?;
    paper.open(&state)?;
    let done = sqlx::query(
        "UPDATE exams e SET submitted_at = now(), submitted_by = $2 WHERE e.id::text = $1 AND e.submitted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM students s WHERE s.grade = e.grade AND s.stream = e.stream AND s.status = 'Active'
             AND NOT EXISTS (SELECT 1 FROM exam_marks m WHERE m.exam_id = e.id AND m.student_id = s.id)
             AND NOT EXISTS (SELECT 1 FROM exam_absences a WHERE a.exam_id = e.id AND a.student_id = s.id))",
    )
    .bind(&id)
    .bind(&user.name)
    .execute(&state.db)
    .await?;
    if done.rows_affected() == 0 {
        return reject(StatusCode::CONFLICT, "Every pupil needs a mark or to be marked absent first.");
    }
    record(&state, &user, "Exams", "Marks Submitted", &paper.label()).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Unlocks submitted marks so a mistake can be corrected.
pub async fn reopen(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &OFFICE)?;
    let paper = paper(&state, &id).await?;
    // What parents were shown is about to change, so they stop seeing it until it is published again.
    sqlx::query(
        "DELETE FROM result_publications r USING exams e WHERE e.id::text = $1
             AND (r.year, r.term, r.name, r.grade, r.stream) = (e.year, e.term, e.name, e.grade, e.stream)",
    )
    .bind(&id)
    .execute(&state.db)
    .await?;
    sqlx::query("UPDATE exams SET submitted_at = NULL, submitted_by = '' WHERE id::text = $1")
        .bind(&id)
        .execute(&state.db)
        .await?;
    record(&state, &user, "Exams", "Marks Reopened", &paper.label()).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Sets one pupil's mark. No score clears it.
pub async fn mark(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &MARKERS)?;
    let student = required(&body, "studentId", 40)?;
    let found: Option<(String, bool)> = sqlx::query_as(
        "SELECT s.admission_number, EXISTS (SELECT 1 FROM exam_absences a WHERE a.exam_id = e.id AND a.student_id = s.id)
         FROM exams e JOIN students s ON s.grade = e.grade AND s.stream = e.stream AND s.status = 'Active'
         WHERE e.id::text = $1 AND s.id::text = $2",
    )
    .bind(&id)
    .bind(&student)
    .fetch_optional(&state.db)
    .await?;
    let Some((admission, absent)) = found else {
        return reject(StatusCode::NOT_FOUND, "This pupil does not sit this exam.");
    };
    let paper = paper(&state, &id).await?;
    must_teach(&state, &user, paper.grade, &paper.stream, &paper.subject).await?;
    paper.open(&state)?;
    // A teacher only fills in what is missing. Changing what is saved is for the exams office.
    let teacher = user.role == "Teacher";
    if teacher && body["score"].is_null() {
        return reject(StatusCode::FORBIDDEN, SAVED);
    }
    if absent && !body["score"].is_null() {
        return reject(StatusCode::CONFLICT, "This pupil is marked absent from this paper.");
    }
    let score = &body["score"];
    let shown = if score.is_null() {
        sqlx::query("DELETE FROM exam_marks WHERE exam_id::text = $1 AND student_id::text = $2")
            .bind(&id)
            .bind(&student)
            .execute(&state.db)
            .await?;
        "cleared".to_owned()
    } else {
        let Some(score) = score.as_f64().filter(|s| (0.0..=100.0).contains(s)) else {
            return reject(StatusCode::BAD_REQUEST, "Enter a score from 0 to 100.");
        };
        let saved = sqlx::query(
            "INSERT INTO exam_marks (exam_id, student_id, score, entered_by) VALUES ($1::text::uuid, $2::text::uuid, $3::float8::numeric(4,1), $4)
             ON CONFLICT (exam_id, student_id)
             DO UPDATE SET score = excluded.score, entered_by = excluded.entered_by, entered_at = now() WHERE NOT $5",
        )
        .bind(&id)
        .bind(&student)
        .bind(score)
        .bind(&user.name)
        .bind(teacher)
        .execute(&state.db)
        .await?;
        if saved.rows_affected() == 0 {
            return reject(StatusCode::CONFLICT, SAVED);
        }
        score.to_string()
    };
    record(&state, &user, "Exams", "Mark Entered", &format!("{admission} · {}: {shown}", paper.label())).await?;
    Ok(StatusCode::NO_CONTENT)
}
