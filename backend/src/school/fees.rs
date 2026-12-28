//! What each grade pays, and the current term. Only an Admin changes them.

use super::{allow, record, today};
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

/// The current year and term.
pub async fn current(db: impl sqlx::PgExecutor<'_>) -> Result<(i32, String)> {
    Ok(sqlx::query_as("SELECT year, term FROM current_term").fetch_one(db).await?)
}

/// Sets a grade's fee. Pupils already charged this term change only when `applyNow` says so.
pub async fn set(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(grade): Path<i32>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &["Admin"])?;
    let mut parts = [0.0; 4];
    for (part, name) in parts.iter_mut().zip(["tuitionKES", "mealsKES", "activityKES", "booksLevyKES"]) {
        let Some(amount) = body[name].as_f64().filter(|a| (0.0..=1_000_000.0).contains(a)) else {
            return reject(StatusCode::BAD_REQUEST, "Enter each amount as a number from 0 to 1,000,000.");
        };
        *part = amount;
    }
    let mut tx = state.db.begin().await?;
    let total: Option<(String,)> = sqlx::query_as(
        "UPDATE term_fees SET tuition = $2::float8::numeric(12,2), meals = $3::float8::numeric(12,2),
             activity = $4::float8::numeric(12,2), books = $5::float8::numeric(12,2)
         WHERE grade = $1 RETURNING (tuition + meals + activity + books)::text",
    )
    .bind(grade)
    .bind(parts[0])
    .bind(parts[1])
    .bind(parts[2])
    .bind(parts[3])
    .fetch_optional(&mut *tx)
    .await?;
    let Some((total,)) = total else {
        return reject(StatusCode::NOT_FOUND, "No such grade.");
    };
    let mut detail = format!("Grade {grade}: KES {total} a term");
    if body["applyNow"] == true {
        let changed = sqlx::query("UPDATE students SET term_fee = $2::text::numeric WHERE grade = $1 AND status = 'Active'")
            .bind(grade)
            .bind(&total)
            .execute(&mut *tx)
            .await?
            .rows_affected();
        detail += &format!(", also for {changed} pupils this term");
    }
    tx.commit().await?;
    record(&state, &user, "Finance", "Fees Changed", &detail).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn after(year: i32, term: &str) -> (i32, &'static str) {
    match term {
        "Term 1" => (year, "Term 2"),
        "Term 2" => (year, "Term 3"),
        _ => (year + 1, "Term 1"),
    }
}

/// Starts the next term: what is owed or overpaid is carried over, and the new fee is charged.
/// The request names the term, so pressing twice cannot start two.
pub async fn start_term(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &["Admin"])?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT 1 FROM current_term FOR UPDATE").execute(&mut *tx).await?;
    let (year, term) = current(&mut *tx).await?;
    let (year, term) = after(year, &term);
    if body["year"] != year || body["term"] != term {
        return reject(StatusCode::CONFLICT, "That is not the next term. Refresh and look again.");
    }
    sqlx::query("UPDATE current_term SET year = $1, term = $2, started = $3::text::date")
        .bind(year)
        .bind(term)
        .bind(today(&state).to_string())
        .execute(&mut *tx)
        .await?;
    let pupils = sqlx::query(
        "UPDATE students s SET fee_brought_forward = s.fee_brought_forward + s.term_fee + s.transport_fee - s.fee_paid, fee_paid = 0,
             transport_fee = coalesce((SELECT (r.data->>'termFeeKES')::numeric FROM records r
                 WHERE r.kind = 'routes' AND r.id::text = s.transport_route_id), 0),
             term_fee = f.tuition + f.meals + f.activity + f.books, year = $1, term = $2
         FROM term_fees f WHERE f.grade = s.grade AND s.status = 'Active'",
    )
    .bind(year)
    .bind(term)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    tx.commit().await?;
    record(&state, &user, "Finance", "Term Started", &format!("{term} {year}, {pupils} pupils charged")).await?;
    Ok(StatusCode::NO_CONTENT)
}
