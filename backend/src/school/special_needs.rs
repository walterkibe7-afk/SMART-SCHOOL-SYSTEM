//! Special Needs & Individualized Education Plan (IEP) compliance.
//! Visible to class/subject teachers, Exams Officer, Registrar, and Admin.

use super::{allow, classes_of, date, one_of, optional, own_records, record, required};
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

const ALLOWED: [&str; 4] = ["Admin", "Registrar", "Exams officer", "Teacher"];

pub async fn upsert(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(student_id): Path<String>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &ALLOWED)?;

    if user.role == "Teacher" {
        let teacher_ids = own_records(&state.db, "teachers", &user).await?;
        let classes = classes_of(&state.db, &teacher_ids).await?;
        let cls: Option<(String,)> =
            sqlx::query_as("SELECT grade || '-' || stream FROM students WHERE id::text = $1")
                .bind(&student_id)
                .fetch_optional(&state.db)
                .await?;
        let Some((cls,)) = cls else {
            return reject(StatusCode::NOT_FOUND, "No such student.");
        };
        if !classes.contains(&cls) {
            return reject(StatusCode::FORBIDDEN, "You can only update IEP records for classes you teach.");
        }
    }

    let category = required(&body, "category", 100)?;
    let extra_time_minutes = body["extraTimeMinutes"].as_i64().unwrap_or(0).clamp(0, 180) as i32;
    let iep_goals = optional(&body, "iepGoals", 1200)?;
    let support_strategies = optional(&body, "supportStrategies", 1200)?;
    let status = one_of(&body, "status", &["Active", "Monitoring", "Exited"])?;
    let review_raw = optional(&body, "reviewDate", 10)?;
    let review_date = if review_raw.is_empty() {
        None
    } else {
        Some(date(&review_raw)?.to_string())
    };
    let accommodations: Vec<String> = body["accommodations"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.trim().to_owned()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let updated: Option<(String,)> = sqlx::query_as(
        "INSERT INTO student_special_needs
            (student_id, category, accommodations, extra_time_minutes, iep_goals, support_strategies, review_date, status, updated_by, updated_at)
         SELECT id, $2, $3::jsonb, $4, $5, $6, NULLIF($7, '')::date, $8, $9, now()
         FROM students WHERE id::text = $1
         ON CONFLICT (student_id) DO UPDATE SET
            category = EXCLUDED.category,
            accommodations = EXCLUDED.accommodations,
            extra_time_minutes = EXCLUDED.extra_time_minutes,
            iep_goals = EXCLUDED.iep_goals,
            support_strategies = EXCLUDED.support_strategies,
            review_date = EXCLUDED.review_date,
            status = EXCLUDED.status,
            updated_by = EXCLUDED.updated_by,
            updated_at = now()
         RETURNING student_id::text",
    )
    .bind(&student_id)
    .bind(&category)
    .bind(json!(accommodations))
    .bind(extra_time_minutes)
    .bind(&iep_goals)
    .bind(&support_strategies)
    .bind(review_date.unwrap_or_default())
    .bind(&status)
    .bind(&user.name)
    .fetch_optional(&state.db)
    .await?;

    if updated.is_none() {
        return reject(StatusCode::NOT_FOUND, "No such student.");
    }

    record(&state, &user, "Compliance", "Special Needs & IEP Updated", &format!("{category} ({status})")).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(student_id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &["Admin", "Registrar"])?;
    let res = sqlx::query("DELETE FROM student_special_needs WHERE student_id::text = $1")
        .bind(&student_id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "Special needs record not found.");
    }
    record(&state, &user, "Compliance", "Special Needs Record Removed", &student_id).await?;
    Ok(StatusCode::NO_CONTENT)
}
