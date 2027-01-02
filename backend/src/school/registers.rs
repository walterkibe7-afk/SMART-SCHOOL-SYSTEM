//! Lesson registers. A register is taken from a timetable lesson, while it is being taught.

use super::{allow, expected_timestamp, optional, own_records, record, refused, required, strings, time_of_day, today};
use crate::{
    auth::User,
    error::{reject, Result},
    AppState,
};
use chrono::{NaiveTime, Timelike};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use serde_json::{json, Value};

const TAKERS: [&str; 2] = ["Admin", "Teacher"];
const LESSON_MINUTES: u32 = 40;

/// Teachers may only mark between the start and the end of a lesson. An Admin may at any time.
fn during_lesson(state: &AppState, period: &str) -> Result<()> {
    let minutes = |time: NaiveTime| time.hour() * 60 + time.minute();
    let Ok(start) = NaiveTime::parse_from_str(period, "%H:%M") else {
        return reject(StatusCode::BAD_REQUEST, "This lesson has no start time.");
    };
    let (start, now) = (minutes(start), minutes(time_of_day(state)));
    if now < start {
        return reject(StatusCode::FORBIDDEN, "This lesson has not started yet.");
    }
    if now >= start + LESSON_MINUTES {
        return reject(StatusCode::FORBIDDEN, "This lesson has ended. Ask an Admin to make the change.");
    }
    Ok(())
}

/// Ticked students are present, those marked late are late, and everyone else is absent.
pub async fn submit(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &TAKERS)?;
    let lesson = required(&body, "lessonId", 40)?;
    let row: Option<(String, String, String, i32, String, String, String)> = sqlx::query_as(
        "SELECT l.day, l.period, l.subject, l.grade, l.stream, l.teacher_id::text, t.name
         FROM timetable l JOIN teachers t ON t.id = l.teacher_id WHERE l.id::text = $1",
    )
    .bind(&lesson)
    .fetch_optional(&state.db)
    .await?;
    let Some((day, period, subject, grade, stream, teacher_id, teacher_name)) = row else {
        return reject(StatusCode::NOT_FOUND, "No such lesson.");
    };
    if user.role == "Teacher" && !own_records(&state.db, "teachers", &user).await?.contains(&teacher_id) {
        return reject(StatusCode::FORBIDDEN, "This is not your lesson.");
    }
    let date = today(&state);
    if date.format("%A").to_string() != day {
        return reject(StatusCode::BAD_REQUEST, "A register can only be taken on the day of the lesson.");
    }

    let note = optional(&body, "note", 500)?;
    if user.role == "Teacher" {
        during_lesson(&state, &period)?;
    }

    let present = strings(&body["present"]);
    let late = strings(&body["late"]);
    let mut tx = state.db.begin().await?;
    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO registers (date, period, subject, grade, stream, teacher_id, teacher_name, note)
         VALUES ($1::date, $2, $3, $4, $5, $6::uuid, $7, $8) RETURNING id::text",
    )
    .bind(date.to_string())
    .bind(&period)
    .bind(&subject)
    .bind(grade)
    .bind(&stream)
    .bind(&teacher_id)
    .bind(&teacher_name)
    .bind(&note)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| refused(e, "A register for this class and lesson is already submitted."))?;
    let entries = sqlx::query(
        "INSERT INTO register_entries (register_id, student_id, mark)
         SELECT $1::uuid, id, CASE WHEN id::text = ANY($4) THEN 'Late'
             WHEN id::text = ANY($5) THEN 'Present' ELSE 'Absent' END
         FROM students WHERE grade = $2 AND stream = $3 AND status = 'Active'",
    )
    .bind(&id)
    .bind(grade)
    .bind(&stream)
    .bind(late)
    .bind(present)
    .execute(&mut *tx)
    .await?;
    if entries.rows_affected() == 0 {
        return reject(StatusCode::BAD_REQUEST, "This class has no active pupils.");
    }
    tx.commit().await?;

    let detail = format!("{subject} · Grade {grade} {stream} · {period} · {} students.", entries.rows_affected());
    record(&state, &user, "Registration", "Class Register Submitted", &detail).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

/// During the lesson: the teacher who took it. Any time: an Admin, with a reason after the day itself.
pub async fn change(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &TAKERS)?;
    let expected = expected_timestamp(&body)?;
    let reason = optional(&body, "reason", 500)?;
    let mut tx = state.db.begin().await?;
    let row: Option<(String, String, String, bool)> = sqlx::query_as(
        "SELECT date::text, coalesce(teacher_id::text, ''), period,
             CASE WHEN $2::text IS NULL THEN false ELSE updated_at > $2::timestamptz END
         FROM registers WHERE id::text = $1 FOR UPDATE",
    )
    .bind(&id)
    .bind(&expected)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((date, teacher_id, period, stale)) = row else {
        return reject(StatusCode::NOT_FOUND, "Register not found.");
    };
    if stale {
        return reject(
            StatusCode::CONFLICT,
            "This register was updated on the server after your offline copy was cached. Refresh to review the latest marks.",
        );
    }
    let same_day = date == today(&state).to_string();
    if user.role == "Teacher" {
        if !own_records(&state.db, "teachers", &user).await?.contains(&teacher_id) {
            return reject(StatusCode::FORBIDDEN, "This is not your register.");
        }
        if !same_day {
            return reject(StatusCode::FORBIDDEN, "Teachers can only edit registers on the same day.");
        }
        during_lesson(&state, &period)?;
    } else if !same_day && reason.is_empty() {
        return reject(StatusCode::BAD_REQUEST, "A correction reason is required.");
    }

    let mut changed = 0;
    for (student, mark) in body["marks"].as_object().into_iter().flatten() {
        let Some(mark) = mark.as_str().filter(|m| ["Present", "Absent", "Late"].contains(m)) else {
            return reject(StatusCode::BAD_REQUEST, "Unknown mark.");
        };
        changed += sqlx::query(
            "UPDATE register_entries SET mark = $3
             WHERE register_id::text = $1 AND student_id::text = $2 AND mark <> $3",
        )
        .bind(&id)
        .bind(student)
        .bind(mark)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    }
    if body.get("note").is_some() {
        sqlx::query("UPDATE registers SET note = $2, updated_at = now() WHERE id::text = $1")
            .bind(&id)
            .bind(optional(&body, "note", 500)?)
            .execute(&mut *tx)
            .await?;
    } else {
        sqlx::query("UPDATE registers SET updated_at = now() WHERE id::text = $1")
            .bind(&id)
            .execute(&mut *tx)
            .await?;
    }
    if !same_day {
        sqlx::query(
            "INSERT INTO register_corrections (register_id, corrected_by, reason, changed_count)
             VALUES ($1::uuid, $2, $3, $4)",
        )
        .bind(&id)
        .bind(&user.name)
        .bind(&reason)
        .bind(changed as i32)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;

    let action = if same_day { "Same-Day Register Updated" } else { "Admin Register Correction" };
    let detail = format!("{date} · {changed} changed. {reason}");
    record(&state, &user, "Registration", action, detail.trim()).await?;
    Ok(StatusCode::NO_CONTENT)
}
