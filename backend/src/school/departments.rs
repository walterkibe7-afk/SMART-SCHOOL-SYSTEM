//! Departments: groups of subjects, used to pick exam supervisors. See `docs/exams.md`.

use super::{allow, record, refused, required, strings};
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

pub async fn add(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &["Admin"])?;
    let name = required(&body, "name", 60)?;
    let subjects: Vec<String> =
        strings(&body["subjects"]).iter().map(|s| s.trim().to_owned()).filter(|s| !s.is_empty()).collect();
    if subjects.is_empty() || subjects.iter().any(|s| s.chars().count() > 60) {
        return reject(StatusCode::BAD_REQUEST, "Choose the department's subjects.");
    }
    let mut tx = state.db.begin().await?;
    let (id,): (String,) = sqlx::query_as("INSERT INTO departments (name) VALUES ($1) RETURNING id::text")
        .bind(&name)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| refused(e, "There is already a department with that name."))?;
    for subject in &subjects {
        sqlx::query("INSERT INTO department_subjects (subject, department_id) VALUES ($1, $2::text::uuid)")
            .bind(subject)
            .bind(&id)
            .execute(&mut *tx)
            .await
            .map_err(|e| refused(e, "A subject is already in another department."))?;
    }
    tx.commit().await?;
    record(&state, &user, "Teachers", "Department Added", &format!("{name}: {}", subjects.join(", "))).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

pub async fn remove(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &["Admin"])?;
    let gone: Option<(String,)> = sqlx::query_as("DELETE FROM departments WHERE id::text = $1 RETURNING name")
        .bind(&id)
        .fetch_optional(&state.db)
        .await?;
    let Some((name,)) = gone else {
        return reject(StatusCode::NOT_FOUND, "There is no such department.");
    };
    record(&state, &user, "Teachers", "Department Removed", &name).await?;
    Ok(StatusCode::NO_CONTENT)
}
