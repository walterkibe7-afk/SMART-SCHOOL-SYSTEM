//! The year's programme, entered by an Admin. Exams cannot be set on a holiday or outside term.
//! See `docs/exams.md`.

use super::{allow, date, one_of, optional, record, required};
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
use chrono::{Datelike, NaiveDate};
use serde_json::{json, Value};

pub async fn add(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &["Admin"])?;
    let kind = one_of(&body, "kind", &["Term", "Holiday", "Exam week", "Event"])?;
    let title = if kind == "Term" {
        one_of(&body, "title", &["Term 1", "Term 2", "Term 3"])?
    } else {
        required(&body, "title", 100)?
    };
    let starts = date(&required(&body, "starts", 10)?)?;
    let ends = match optional(&body, "ends", 10)?.as_str() {
        "" => starts,
        value => date(value)?,
    };
    if ends < starts {
        return reject(StatusCode::BAD_REQUEST, "The end date is before the start date.");
    }
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('school calendar'))").execute(&mut *tx).await?;
    if kind == "Term" {
        if starts.year() != ends.year() {
            return reject(StatusCode::BAD_REQUEST, "A term starts and ends in the same year.");
        }
        let (clash,): (bool,) = sqlx::query_as(
            "SELECT EXISTS (SELECT 1 FROM calendar_entries WHERE kind = 'Term'
                 AND ((starts <= $2::text::date AND ends >= $1::text::date)
                      OR (title = $3 AND extract(year FROM starts) = extract(year FROM $1::text::date))))",
        )
        .bind(starts.to_string())
        .bind(ends.to_string())
        .bind(&title)
        .fetch_one(&mut *tx)
        .await?;
        if clash {
            return reject(StatusCode::CONFLICT, "That term is already entered, or the dates overlap another term.");
        }
    }
    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO calendar_entries (kind, title, starts, ends, added_by)
         VALUES ($1, $2, $3::text::date, $4::text::date, $5) RETURNING id::text",
    )
    .bind(&kind)
    .bind(&title)
    .bind(starts.to_string())
    .bind(ends.to_string())
    .bind(&user.name)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    record(&state, &user, "Calendar", "Entry Added", &format!("{kind}: {title}, {starts} to {ends}")).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

pub async fn remove(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &["Admin"])?;
    let gone: Option<(String, String)> =
        sqlx::query_as("DELETE FROM calendar_entries WHERE id::text = $1 RETURNING kind, title")
            .bind(&id)
            .fetch_optional(&state.db)
            .await?;
    let Some((kind, title)) = gone else {
        return reject(StatusCode::NOT_FOUND, "There is no such entry.");
    };
    record(&state, &user, "Calendar", "Entry Removed", &format!("{kind}: {title}")).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Refuses a paper on a holiday, or outside the terms of a year whose terms are entered.
/// A year with no terms entered yet is not restricted.
pub(super) async fn school_is_open(state: &AppState, day: NaiveDate) -> Result<()> {
    let (holiday, termed, inside): (bool, bool, bool) = sqlx::query_as(
        "SELECT
             EXISTS (SELECT 1 FROM calendar_entries WHERE kind = 'Holiday' AND $1::text::date BETWEEN starts AND ends),
             EXISTS (SELECT 1 FROM calendar_entries WHERE kind = 'Term'
                     AND extract(year FROM starts) = extract(year FROM $1::text::date)),
             EXISTS (SELECT 1 FROM calendar_entries WHERE kind = 'Term' AND $1::text::date BETWEEN starts AND ends)",
    )
    .bind(day.to_string())
    .fetch_one(&state.db)
    .await?;
    if holiday {
        return reject(StatusCode::BAD_REQUEST, "The school calendar has a holiday on that date.");
    }
    if termed && !inside {
        return reject(StatusCode::BAD_REQUEST, "That date is outside the school terms.");
    }
    Ok(())
}
