//! What each grade pays, the current term, votehead priorities, B/F adjustments, and penalties.

use super::{allow, one_of, record, required, today};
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
use serde_json::{json, Value};

const CASHIERS: [&str; 2] = ["Admin", "Bursar"];

pub const VOTEHEADS: [&str; 9] = [
    "Brought Forward",
    "Penalty",
    "Lunch/Kitchen",
    "Transport",
    "Tuition",
    "Exam",
    "Activity",
    "Books",
    "Development",
];

/// The current year and term.
pub async fn current(db: impl sqlx::PgExecutor<'_>) -> Result<(i32, String)> {
    Ok(sqlx::query_as("SELECT year, term FROM current_term").fetch_one(db).await?)
}

/// Sets a grade's fee across voteheads. Pupils already charged this term change only when `applyNow` says so.
pub async fn set(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(grade): Path<i32>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &["Admin"])?;
    let mut parts = [0.0; 6];
    for (i, name) in ["tuitionKES", "mealsKES", "activityKES", "booksLevyKES", "examKES", "developmentKES"].iter().enumerate() {
        let raw = &body[*name];
        let amount = if raw.is_null() && i >= 4 {
            // Optional for backwards compatibility when examKES/developmentKES are omitted.
            0.0
        } else {
            let Some(a) = raw.as_f64().filter(|a| (0.0..=1_000_000.0).contains(a)) else {
                return reject(StatusCode::BAD_REQUEST, "Enter each amount as a number from 0 to 1,000,000.");
            };
            a
        };
        parts[i] = amount;
    }
    let mut tx = state.db.begin().await?;
    let total: Option<(String,)> = sqlx::query_as(
        "UPDATE term_fees SET tuition = $2::float8::numeric(12,2), meals = $3::float8::numeric(12,2),
             activity = $4::float8::numeric(12,2), books = $5::float8::numeric(12,2),
             exam = $6::float8::numeric(12,2), development = $7::float8::numeric(12,2)
         WHERE grade = $1 RETURNING (tuition + meals + activity + books + exam + development)::text",
    )
    .bind(grade)
    .bind(parts[0])
    .bind(parts[1])
    .bind(parts[2])
    .bind(parts[3])
    .bind(parts[4])
    .bind(parts[5])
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

/// Starts the next term: saves historical ledger snapshots, carries over debts or credits, and charges the new fee.
/// The request names the term, so pressing twice cannot start two.
pub async fn start_term(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &["Admin"])?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT 1 FROM current_term FOR UPDATE").execute(&mut *tx).await?;
    let (old_year, old_term) = current(&mut *tx).await?;
    let (year, term) = after(old_year, &old_term);
    if body["year"] != year || body["term"] != term {
        return reject(StatusCode::CONFLICT, "That is not the next term. Refresh and look again.");
    }

    // Preserve closing term fee ledgers for all active students before rolling balances forward.
    sqlx::query(
        "INSERT INTO fee_ledger_snapshots (
            student_id, year, term, grade, stream, brought_forward,
            tuition, meals, activity, books, exam, development, transport, penalties, paid, closing_balance
         )
         SELECT s.id, $1, $2, s.grade, s.stream, s.fee_brought_forward,
                f.tuition, f.meals, f.activity, f.books, f.exam, f.development, s.transport_fee,
                coalesce((SELECT sum(fp.amount) FROM fee_penalties fp WHERE fp.student_id = s.id AND fp.year = $1 AND fp.term = $2), 0),
                s.fee_paid,
                s.fee_brought_forward + s.term_fee + s.transport_fee
                    + coalesce((SELECT sum(fp.amount) FROM fee_penalties fp WHERE fp.student_id = s.id AND fp.year = $1 AND fp.term = $2), 0)
                    - s.fee_paid
         FROM students s
         JOIN term_fees f ON f.grade = s.grade
         WHERE s.status = 'Active'
         ON CONFLICT (student_id, year, term) DO UPDATE SET
            brought_forward = EXCLUDED.brought_forward,
            penalties = EXCLUDED.penalties,
            paid = EXCLUDED.paid,
            closing_balance = EXCLUDED.closing_balance,
            closed_at = now()",
    )
    .bind(old_year)
    .bind(&old_term)
    .execute(&mut *tx)
    .await?;

    sqlx::query("UPDATE current_term SET year = $1, term = $2, started = $3::text::date")
        .bind(year)
        .bind(term)
        .bind(today(&state).to_string())
        .execute(&mut *tx)
        .await?;

    let pupils = sqlx::query(
        "UPDATE students s SET
             fee_brought_forward = s.fee_brought_forward + s.term_fee + s.transport_fee
                 + coalesce((SELECT sum(fp.amount) FROM fee_penalties fp WHERE fp.student_id = s.id AND fp.year = $3 AND fp.term = $4), 0)
                 - s.fee_paid,
             fee_paid = 0,
             transport_fee = coalesce((SELECT (r.data->>'termFeeKES')::numeric FROM records r
                 WHERE r.kind = 'routes' AND r.id::text = s.transport_route_id), 0),
             term_fee = f.tuition + f.meals + f.activity + f.books + f.exam + f.development,
             year = $1,
             term = $2
         FROM term_fees f WHERE f.grade = s.grade AND s.status = 'Active'",
    )
    .bind(year)
    .bind(term)
    .bind(old_year)
    .bind(&old_term)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    tx.commit().await?;
    record(&state, &user, "Finance", "Term Started", &format!("{term} {year}, {pupils} pupils charged")).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Updates the votehead payment allocation priority order.
pub async fn set_priorities(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &["Admin"])?;
    let Some(list) = body["priorities"].as_array() else {
        return reject(StatusCode::BAD_REQUEST, "Provide a list of all voteheads in priority order.");
    };
    let names: Vec<&str> = list.iter().filter_map(|v| v.as_str()).collect();
    if names.len() != VOTEHEADS.len() || !VOTEHEADS.iter().all(|v| names.contains(v)) {
        return reject(StatusCode::BAD_REQUEST, "Include every votehead exactly once.");
    }
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM votehead_priorities").execute(&mut *tx).await?;
    for (idx, name) in names.iter().enumerate() {
        sqlx::query("INSERT INTO votehead_priorities (votehead, priority) VALUES ($1, $2)")
            .bind(*name)
            .bind((idx + 1) as i32)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    record(&state, &user, "Finance", "Votehead Priorities Updated", &names.join(" > ")).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Explicitly sets or adjusts a student's Brought-Forward (B/F) balance (positive = arrears, negative = credit).
pub async fn adjust_brought_forward(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &CASHIERS)?;
    let student_id = required(&body, "studentId", 64)?;
    let reason = required(&body, "reason", 300)?;
    let mode = body["mode"].as_str().unwrap_or("set");
    if !matches!(mode, "set" | "adjust") {
        return reject(StatusCode::BAD_REQUEST, "Mode must be 'set' or 'adjust'.");
    }
    let Some(amount) = body["amountKES"].as_f64().filter(|a| (-10_000_000.0..=10_000_000.0).contains(a)) else {
        return reject(StatusCode::BAD_REQUEST, "Enter a valid B/F amount in KES.");
    };

    let mut tx = state.db.begin().await?;
    let sql = if mode == "set" {
        "UPDATE students SET fee_brought_forward = $2::float8::numeric(12,2) WHERE id::text = $1 RETURNING admission_number, name, fee_brought_forward::text"
    } else {
        "UPDATE students SET fee_brought_forward = fee_brought_forward + $2::float8::numeric(12,2) WHERE id::text = $1 RETURNING admission_number, name, fee_brought_forward::text"
    };
    let row: Option<(String, String, String)> = sqlx::query_as(sql)
        .bind(&student_id)
        .bind(amount)
        .fetch_optional(&mut *tx)
        .await?;
    let Some((adm, name, new_bf)) = row else {
        return reject(StatusCode::NOT_FOUND, "No such student.");
    };
    tx.commit().await?;
    record(
        &state,
        &user,
        "Finance",
        "Brought Forward Updated",
        &format!("{adm} ({name}) · B/F KES {new_bf} · {reason}"),
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Applies an ad-hoc reasoned debit/penalty to a student's ledger for the current term.
pub async fn add_penalty(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &CASHIERS)?;
    let student_id = required(&body, "studentId", 64)?;
    let category = one_of(
        &body,
        "category",
        &["Lost Library Book", "Broken Lab Equipment", "Late Fee", "Damage", "Other"],
    )?;
    let reason = required(&body, "reason", 300)?;
    let Some(amount) = body["amountKES"].as_f64().filter(|a| *a > 0.0 && *a <= 1_000_000.0) else {
        return reject(StatusCode::BAD_REQUEST, "Enter a penalty amount above zero.");
    };

    let mut tx = state.db.begin().await?;
    let student: Option<(String, String)> =
        sqlx::query_as("SELECT admission_number, name FROM students WHERE id::text = $1")
            .bind(&student_id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some((adm, name)) = student else {
        return reject(StatusCode::NOT_FOUND, "No such student.");
    };
    let (year, term) = current(&mut *tx).await?;
    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO fee_penalties (student_id, year, term, amount, category, reason, recorded_by)
         VALUES ($1::uuid, $2, $3, $4::float8::numeric(12,2), $5, $6, $7)
         RETURNING id::text",
    )
    .bind(&student_id)
    .bind(year)
    .bind(&term)
    .bind(amount)
    .bind(&category)
    .bind(&reason)
    .bind(&user.name)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;

    record(
        &state,
        &user,
        "Finance",
        "Fee Penalty Applied",
        &format!("{adm} ({name}) · {category} · KES {amount:.2} · {reason}"),
    )
    .await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}
