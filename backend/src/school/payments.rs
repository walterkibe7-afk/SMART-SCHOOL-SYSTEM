//! Fees received. A payment and the balance it changes are always saved together.

use super::{allow, one_of, optional, record, refused, required};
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

/// Adds the payment to its student's fees. Does nothing while it has no student.
async fn credit(tx: &mut sqlx::PgConnection, payment: &str) -> Result<()> {
    sqlx::query("UPDATE students s SET fee_paid = s.fee_paid + p.amount FROM payments p WHERE p.id::text = $1 AND s.id = p.student_id")
        .bind(payment)
        .execute(tx)
        .await?;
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
