//! Publishing results to parents, and the class teacher's report card remarks. See `docs/exams.md`.

use super::{allow, optional, own_records, record, required};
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
use serde_json::Value;

const OFFICE: [&str; 2] = ["Admin", "Exams officer"];

/// One CAT or exam of one class.
struct Sitting {
    year: i32,
    term: String,
    name: String,
    grade: i32,
    stream: String,
}

impl Sitting {
    fn read(body: &Value) -> Result<Self> {
        Ok(Self {
            year: number(body, "year")?,
            term: required(body, "term", 10)?,
            name: required(body, "name", 100)?,
            grade: number(body, "grade")?,
            stream: required(body, "stream", 20)?,
        })
    }

    fn label(&self) -> String {
        format!("{}, {} {}, Grade {} {}", self.name, self.term, self.year, self.grade, self.stream)
    }
}

fn number(body: &Value, name: &str) -> Result<i32> {
    match body[name].as_i64().and_then(|n| i32::try_from(n).ok()) {
        Some(n) => Ok(n),
        None => reject(StatusCode::BAD_REQUEST, "Fill in every required field."),
    }
}

/// Lets the class's parents see it, once every paper is submitted. An end of term exam also needs
/// the class teacher's remark on every pupil.
pub async fn publish(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &OFFICE)?;
    let s = Sitting::read(&body)?;
    let (papers, open, exam, silent): (i64, i64, bool, i64) = sqlx::query_as(
        "SELECT count(*), count(*) FILTER (WHERE submitted_at IS NULL), coalesce(bool_or(kind = 'Exam'), false),
             (SELECT count(*) FROM students p WHERE p.grade = $4 AND p.stream = $5 AND p.status = 'Active'
              AND NOT EXISTS (SELECT 1 FROM report_remarks r WHERE r.student_id = p.id AND r.year = $1 AND r.term = $2))
         FROM exams WHERE year = $1 AND term = $2 AND name = $3 AND grade = $4 AND stream = $5",
    )
    .bind(s.year)
    .bind(&s.term)
    .bind(&s.name)
    .bind(s.grade)
    .bind(&s.stream)
    .fetch_one(&state.db)
    .await?;
    if papers == 0 {
        return reject(StatusCode::NOT_FOUND, "There is no such exam for this class.");
    }
    if open > 0 {
        return reject(StatusCode::CONFLICT, "Every paper has to be submitted first.");
    }
    if exam && silent > 0 {
        return reject(StatusCode::CONFLICT, "Every pupil needs the class teacher's remark first.");
    }
    sqlx::query(
        "INSERT INTO result_publications (year, term, name, grade, stream, published_by)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING",
    )
    .bind(s.year)
    .bind(&s.term)
    .bind(&s.name)
    .bind(s.grade)
    .bind(&s.stream)
    .bind(&user.name)
    .execute(&state.db)
    .await?;
    record(&state, &user, "Exams", "Results Published", &s.label()).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn withdraw(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &OFFICE)?;
    let s = Sitting::read(&body)?;
    sqlx::query("DELETE FROM result_publications WHERE year = $1 AND term = $2 AND name = $3 AND grade = $4 AND stream = $5")
        .bind(s.year)
        .bind(&s.term)
        .bind(&s.name)
        .bind(s.grade)
        .bind(&s.stream)
        .execute(&state.db)
        .await?;
    record(&state, &user, "Exams", "Results Withdrawn", &s.label()).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Writes a pupil's remark for a term. An empty one removes it.
pub async fn remark(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(student): Path<String>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &["Admin", "Exams officer", "Teacher"])?;
    let year = number(&body, "year")?;
    let term = required(&body, "term", 10)?;
    let text = optional(&body, "body", 500)?;
    let found: Option<(String, String)> = sqlx::query_as(
        "SELECT p.admission_number, coalesce(c.class_teacher_id::text, '')
         FROM students p JOIN streams c ON c.grade = p.grade AND c.stream = p.stream WHERE p.id::text = $1",
    )
    .bind(&student)
    .fetch_optional(&state.db)
    .await?;
    let Some((admission, class_teacher)) = found else {
        return reject(StatusCode::NOT_FOUND, "There is no such pupil.");
    };
    if user.role == "Teacher" && !own_records(&state.db, "teachers", &user).await?.contains(&class_teacher) {
        return reject(StatusCode::FORBIDDEN, "Only the class teacher writes this remark.");
    }
    // Parents have read a published report card, so it does not change under them.
    let (published,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM result_publications r
             JOIN exams e USING (year, term, name, grade, stream)
             JOIN students p ON p.grade = e.grade AND p.stream = e.stream
             WHERE p.id::text = $1 AND e.year = $2 AND e.term = $3 AND e.kind = 'Exam')",
    )
    .bind(&student)
    .bind(year)
    .bind(&term)
    .fetch_one(&state.db)
    .await?;
    if published {
        return reject(StatusCode::CONFLICT, "These results are published. Ask the exams office to withdraw them first.");
    }
    if text.is_empty() {
        sqlx::query("DELETE FROM report_remarks WHERE student_id::text = $1 AND year = $2 AND term = $3")
            .bind(&student)
            .bind(year)
            .bind(&term)
            .execute(&state.db)
            .await?;
    } else {
        sqlx::query(
            "INSERT INTO report_remarks (student_id, year, term, body, written_by) VALUES ($1::text::uuid, $2, $3, $4, $5)
             ON CONFLICT (student_id, year, term)
             DO UPDATE SET body = excluded.body, written_by = excluded.written_by, written_at = now()",
        )
        .bind(&student)
        .bind(year)
        .bind(&term)
        .bind(&text)
        .bind(&user.name)
        .execute(&state.db)
        .await?;
    }
    record(&state, &user, "Exams", "Remark Saved", &format!("{admission} · {term} {year}")).await?;
    Ok(StatusCode::NO_CONTENT)
}
