//! Fees received. A payment and its votehead allocations are always saved together.

use super::{allow, fees, one_of, optional, record, refused, required};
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
use std::collections::HashMap;

const CASHIERS: [&str; 2] = ["Admin", "Bursar"];

pub async fn add(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &CASHIERS)?;
    let Some(amount) = body["amountKES"].as_f64().filter(|a| *a >= 1.0 && *a <= 10_000_000.0) else {
        return reject(StatusCode::BAD_REQUEST, "Enter an amount above zero.");
    };
    let receipt = required(&body, "receiptCode", 40)?.to_uppercase();
    let account = required(&body, "accountNumber", 40)?.to_uppercase();
    let mut tx = state.db.begin().await?;
    // An account number that is nobody's leaves the payment unmatched, for someone to sort out.
    let (id, matched): (String, bool) = sqlx::query_as(
        "INSERT INTO payments (receipt_code, account_number, payer_name, payer_phone, amount, method, student_id)
         VALUES ($1, $2, $3, $4, $5::float8::numeric(12,2), $6, (SELECT id FROM students WHERE upper(admission_number) = $2))
         RETURNING id::text, student_id IS NOT NULL",
    )
    .bind(&receipt)
    .bind(&account)
    .bind(optional(&body, "payerName", 100)?)
    .bind(optional(&body, "payerPhone", 30)?)
    .bind(amount)
    .bind(one_of(&body, "method", &["M-Pesa Paybill", "Bank Transfer", "Cash"])?)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| refused(e, "A payment with this receipt number is already recorded."))?;
    credit(&mut tx, &id).await?;
    tx.commit().await?;
    let detail = format!("{receipt} · {account} · KES {amount:.2}{}", if matched { "" } else { " (unmatched)" });
    record(&state, &user, "Finance", "Fee Payment Recorded", &detail).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id, "matched": matched }))))
}

fn to_cents(amount: f64) -> i64 {
    (amount * 100.0).round() as i64
}

/// Adds the payment to its student's fees and allocates it across voteheads by priority.
/// Does nothing while the payment has no student.
async fn credit(tx: &mut sqlx::PgConnection, payment: &str) -> Result<()> {
    let row: Option<(String, f64)> = sqlx::query_as(
        "SELECT student_id::text, amount::float8 FROM payments WHERE id::text = $1 AND student_id IS NOT NULL",
    )
    .bind(payment)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((student_id, amount)) = row else {
        return Ok(());
    };

    sqlx::query("UPDATE students s SET fee_paid = s.fee_paid + p.amount FROM payments p WHERE p.id::text = $1 AND s.id = p.student_id")
        .bind(payment)
        .execute(&mut *tx)
        .await?;

    let (year, term) = fees::current(&mut *tx).await?;
    let charges: (f64, f64, f64, f64, f64, f64, f64, f64) = sqlx::query_as(
        "SELECT s.fee_brought_forward::float8, s.transport_fee::float8,
                f.tuition::float8, f.meals::float8, f.activity::float8,
                f.books::float8, f.exam::float8, f.development::float8
         FROM students s
         JOIN term_fees f ON f.grade = s.grade
         WHERE s.id::text = $1",
    )
    .bind(&student_id)
    .fetch_one(&mut *tx)
    .await?;

    let (penalties,): (f64,) = sqlx::query_as(
        "SELECT coalesce(sum(amount), 0)::float8 FROM fee_penalties WHERE student_id::text = $1 AND year = $2 AND term = $3",
    )
    .bind(&student_id)
    .bind(year)
    .bind(&term)
    .fetch_one(&mut *tx)
    .await?;

    let priorities: Vec<(String,)> = sqlx::query_as("SELECT votehead FROM votehead_priorities ORDER BY priority ASC")
        .fetch_all(&mut *tx)
        .await?;

    let existing_rows: Vec<(String, f64)> = sqlx::query_as(
        "SELECT votehead, coalesce(sum(amount), 0)::float8
         FROM payment_allocations
         WHERE student_id::text = $1 AND year = $2 AND term = $3
         GROUP BY votehead",
    )
    .bind(&student_id)
    .bind(year)
    .bind(&term)
    .fetch_all(&mut *tx)
    .await?;
    let existing: HashMap<String, i64> = existing_rows.into_iter().map(|(k, v)| (k, to_cents(v))).collect();

    let (bf, transport, tuition, meals, activity, books, exam, development) = charges;
    let mut opening_credit = to_cents((-bf).max(0.0));
    let mut remaining = to_cents(amount);

    for (votehead,) in priorities {
        let charge = match votehead.as_str() {
            "Brought Forward" => to_cents(bf.max(0.0)),
            "Penalty" => to_cents(penalties),
            "Lunch/Kitchen" => to_cents(meals),
            "Transport" => to_cents(transport),
            "Tuition" => to_cents(tuition),
            "Exam" => to_cents(exam),
            "Activity" => to_cents(activity),
            "Books" => to_cents(books),
            "Development" => to_cents(development),
            _ => 0,
        };
        let credit_used = charge.min(opening_credit);
        opening_credit -= credit_used;
        let prior = existing.get(&votehead).copied().unwrap_or(0);
        let due = (charge - credit_used - prior).max(0);
        let alloc = due.min(remaining);
        if alloc > 0 {
            sqlx::query(
                "INSERT INTO payment_allocations (payment_id, student_id, votehead, amount, year, term)
                 VALUES ($1::uuid, $2::uuid, $3, $4::float8::numeric(12,2), $5, $6)",
            )
            .bind(payment)
            .bind(&student_id)
            .bind(&votehead)
            .bind((alloc as f64) / 100.0)
            .bind(year)
            .bind(&term)
            .execute(&mut *tx)
            .await?;
            remaining -= alloc;
        }
    }

    if remaining > 0 {
        sqlx::query(
            "INSERT INTO payment_allocations (payment_id, student_id, votehead, amount, year, term)
             VALUES ($1::uuid, $2::uuid, 'Credit', $3::float8::numeric(12,2), $4, $5)",
        )
        .bind(payment)
        .bind(&student_id)
        .bind((remaining as f64) / 100.0)
        .bind(year)
        .bind(&term)
        .execute(&mut *tx)
        .await?;
    }

    Ok(())
}

/// Gives an unmatched payment its student.
pub async fn assign(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &CASHIERS)?;
    let mut tx = state.db.begin().await?;
    // Only a payment with no student, so it can never be counted twice.
    let row: Option<(String, String)> = sqlx::query_as(
        "UPDATE payments p SET student_id = s.id, account_number = s.admission_number
         FROM students s WHERE p.id::text = $1 AND p.student_id IS NULL AND s.admission_number = $2
         RETURNING p.receipt_code, s.admission_number",
    )
    .bind(&id)
    .bind(required(&body, "admissionNumber", 40)?)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((receipt, admission)) = row else {
        return reject(StatusCode::CONFLICT, "This payment is already matched, or there is no such student.");
    };
    credit(&mut tx, &id).await?;
    tx.commit().await?;
    record(&state, &user, "Finance", "Unmatched Payment Matched", &format!("{receipt} to {admission}")).await?;
    Ok(StatusCode::NO_CONTENT)
}
