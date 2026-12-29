//! Students, guardians, teachers, timetables and lesson registers.
//! Every rule about who sees or changes them is enforced here, not in the browser.

pub mod dummy;
mod calendar;
mod curriculum;
mod departments;
mod exams;
mod fees;
mod parents;
mod payments;
mod read;
mod records;
mod registers;
mod results;
pub mod tracking;
mod transport;
mod trips;
mod write;

use crate::{
    auth::{self, User},
    error::{reject, Error, Result},
    AppState,
};
use axum::{
    http::StatusCode,
    routing::{delete, get, patch, post, put},
    Router,
};
use chrono::{NaiveDate, NaiveTime, TimeDelta, Utc};
use serde_json::Value;
use sqlx::PgPool;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/school", get(read::school))
        .route("/api/students", post(write::admit))
        .route("/api/students/{id}", patch(write::update_student))
        .route("/api/fees/{grade}", put(fees::set))
        .route("/api/term", post(fees::start_term))
        .route("/api/payments", post(payments::add))
        .route("/api/payments/{id}", patch(payments::assign))
        .route("/api/exams", post(exams::add))
        .route("/api/exams/{id}/marks", put(exams::mark))
        .route("/api/exam-timetable", post(exams::timetable))
        .route("/api/exams/{id}/supervisor", put(exams::supervisor))
        .route("/api/exams/{id}/absences/{student}", put(exams::absence))
        .route("/api/exams/{id}/submit", post(exams::submit))
        .route("/api/exams/{id}/reopen", post(exams::reopen))
        .route("/api/results/publish", post(results::publish))
        .route("/api/results/withdraw", post(results::withdraw))
        .route("/api/results/remarks/{student}", put(results::remark))
        .route("/api/departments", post(departments::add))
        .route("/api/departments/{id}", delete(departments::remove))
        .route("/api/calendar", post(calendar::add))
        .route("/api/calendar/{id}", delete(calendar::remove))
        .route("/api/trips", post(trips::start))
        .route("/api/trips/{id}/end", post(trips::end))
        .route("/api/trips/{id}/pupils/{student}", put(trips::mark))
        .route("/api/trips/{id}/position", post(tracking::report))
        .route("/api/bus-positions", get(tracking::positions))
        .route("/api/routes/{id}/stops", post(transport::add_stop))
        .route("/api/stops/{id}", put(transport::change_stop).delete(transport::remove_stop))
        .route("/api/pickup-point", post(transport::pin_pickup))
        .route("/api/transport-requests", post(transport::request))
        .route("/api/transport-requests/{id}/cancel", post(transport::cancel))
        .route("/api/transport-requests/{id}/decide", post(transport::decide))
        .route("/api/parent-notes", post(parents::send_note))
        .route("/api/parent-notes/{id}/read", post(parents::read_note))
        .route("/api/records/{kind}", post(records::add))
        .route("/api/records/{kind}/{id}", patch(records::change))
        .route("/api/records/{kind}/{id}/issue", post(records::issue))
        .route("/api/streams/{id}", patch(write::update_stream))
        .route("/api/streams/{id}/class-teacher", put(write::set_class_teacher))
        .route("/api/streams/{id}/subjects", put(write::set_subject_teacher))
        .route("/api/guardians", post(write::add_guardian))
        .route("/api/teachers", post(write::add_teacher))
        .route("/api/teachers/{id}/attendance", put(write::set_attendance))
        .route("/api/timetable", post(write::add_lesson))
        .route("/api/leave", post(write::request_leave))
        .route("/api/leave/{id}", patch(write::decide_leave))
        .route("/api/registers", post(registers::submit))
        .route("/api/registers/{id}", put(registers::change))
}

/// The time of day at the school. Only the server's clock counts, never a phone's.
fn time_of_day(state: &AppState) -> NaiveTime {
    state.school_time.unwrap_or_else(|| (Utc::now() + TimeDelta::hours(3)).time())
}

/// The date at the school (Nairobi, UTC+3).
fn today(state: &AppState) -> NaiveDate {
    state.school_date.unwrap_or_else(|| (Utc::now() + TimeDelta::hours(3)).date_naive())
}

/// A temporary password gets nowhere, and only the listed roles get through.
fn allow(user: &User, roles: &[&str]) -> Result<()> {
    if user.must_change_password {
        return reject(StatusCode::FORBIDDEN, "Change your temporary password first.");
    }
    if !roles.contains(&user.role.as_str()) {
        return reject(StatusCode::FORBIDDEN, "Your role cannot do this.");
    }
    Ok(())
}

/// The teacher or guardian records carrying the account's email or phone number. A family account
/// opens the records of both parents, with the one signed in first.
async fn own_records(db: &PgPool, table: &'static str, user: &User) -> Result<Vec<String>> {
    let query = match table {
        "teachers" => "SELECT id::text FROM teachers WHERE email = $1 OR phone = $1 ORDER BY name",
        _ => {
            "SELECT DISTINCT g.id::text, (g.phone = $1 OR g.email = $1) AS own, g.name
             FROM guardians g JOIN users u ON g.phone IN (u.username, u.second_phone) OR g.email = u.username
             WHERE u.username = $1 OR u.second_phone = $1 ORDER BY own DESC, g.name"
        }
    };
    Ok(sqlx::query_scalar(query).bind(&user.username).fetch_all(db).await?)
}

/// The buses whose driver's phone number is the one this account signs in with.
async fn own_buses(db: &PgPool, user: &User) -> Result<Vec<String>> {
    let buses: Vec<(String, String)> =
        sqlx::query_as("SELECT id::text, coalesce(data->>'driverPhone', '') FROM records WHERE kind = 'buses'")
            .fetch_all(db)
            .await?;
    Ok(buses.into_iter().filter(|(_, phone)| auth::normalise_username(phone) == user.username).map(|(id, _)| id).collect())
}

/// A child has one family account, shared by both parents.
async fn one_family_each(tx: &mut sqlx::PgConnection, students: &[String]) -> Result<()> {
    let split: Option<(String,)> = sqlx::query_as(
        "SELECT student_id::text FROM family_children WHERE student_id::text = ANY($1)
         GROUP BY student_id HAVING count(*) > 1 LIMIT 1",
    )
    .bind(students)
    .fetch_optional(tx)
    .await?;
    if split.is_some() {
        return reject(StatusCode::CONFLICT, "These guardians have separate parent accounts. A child can have only one family account.");
    }
    Ok(())
}

/// Classes (as `5-Blue`) a teacher is in charge of, teaches a subject in or has lessons with.
async fn classes_of(db: &PgPool, teacher_ids: &[String]) -> Result<Vec<String>> {
    let rows: Vec<(String,)> = sqlx::query_as(
        "SELECT grade || '-' || stream FROM streams WHERE class_teacher_id::text = ANY($1)
         UNION SELECT grade || '-' || stream FROM class_subjects WHERE teacher_id::text = ANY($1)
         UNION SELECT grade || '-' || stream FROM timetable WHERE teacher_id::text = ANY($1)",
    )
    .bind(teacher_ids)
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(|r| r.0).collect())
}

fn optional(body: &Value, name: &str, max: usize) -> Result<String> {
    let value = body[name].as_str().unwrap_or("").trim();
    if value.chars().count() > max {
        return reject(StatusCode::BAD_REQUEST, "A field is too long.");
    }
    Ok(value.to_owned())
}

fn required(body: &Value, name: &str, max: usize) -> Result<String> {
    let value = optional(body, name, max)?;
    if value.is_empty() {
        return reject(StatusCode::BAD_REQUEST, "Fill in every required field.");
    }
    Ok(value)
}

fn one_of(body: &Value, name: &str, choices: &[&str]) -> Result<String> {
    let value = required(body, name, 40)?;
    if !choices.contains(&value.as_str()) {
        return reject(StatusCode::BAD_REQUEST, "One of the choices is not valid.");
    }
    Ok(value)
}

fn date(value: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .map_err(|_| Error::Rejected(StatusCode::BAD_REQUEST, "Enter a valid date."))
}

pub(crate) fn strings(value: &Value) -> Vec<String> {
    value.as_array().into_iter().flatten().filter_map(|v| v.as_str().map(str::to_owned)).collect()
}

/// Turns the database's refusal of a duplicate or a dangling link into an answer.
fn refused(error: sqlx::Error, duplicate: &'static str) -> Error {
    match error.as_database_error() {
        Some(e) if e.is_unique_violation() => Error::Rejected(StatusCode::CONFLICT, duplicate),
        Some(e) if e.is_foreign_key_violation() || e.is_check_violation() => {
            Error::Rejected(StatusCode::BAD_REQUEST, "That choice is not valid.")
        }
        _ => error.into(),
    }
}

async fn record(state: &AppState, user: &User, domain: &str, action: &str, detail: &str) -> Result<()> {
    sqlx::query("INSERT INTO audit_log (actor, role, domain, action, detail) VALUES ($1, $2, $3, $4, $5)")
        .bind(format!("{} ({})", user.name, user.role))
        .bind(&user.role)
        .bind(domain)
        .bind(action)
        .bind(detail)
        .execute(&state.db)
        .await?;
    Ok(())
}
