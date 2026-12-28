//! Notes from a parent to the class teacher, who is the only other person to see them.

use super::{allow, own_records, record, required};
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

pub async fn send_note(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &["Parent"])?;
    let text = required(&body, "body", 1000)?;
    let own = own_records(&state.db, "guardians", &user).await?;
    let found: Option<(String, String, String)> = sqlx::query_as(
        "SELECT g.guardian_id::text, s.admission_number, coalesce(c.class_teacher_id::text, '')
         FROM students s JOIN student_guardians g ON g.student_id = s.id
         JOIN streams c ON c.grade = s.grade AND c.stream = s.stream
         WHERE s.id::text = $1 AND g.guardian_id::text = ANY($2)
         ORDER BY array_position($2, g.guardian_id::text) LIMIT 1",
    )
    .bind(required(&body, "studentId", 40)?)
    .bind(own)
    .fetch_optional(&state.db)
    .await?;
    let Some((guardian, admission, teacher)) = found else {
        return reject(StatusCode::FORBIDDEN, "This child is not linked to your account.");
    };
    if teacher.is_empty() {
        return reject(StatusCode::CONFLICT, "This class has no class teacher yet. Please contact the school office.");
    }
    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO parent_notes (student_id, guardian_id, teacher_id, body)
         SELECT id, $2::uuid, $3::uuid, $4 FROM students WHERE admission_number = $1 RETURNING id::text",
    )
    .bind(&admission)
    .bind(guardian)
    .bind(teacher)
    .bind(text)
    .fetch_one(&state.db)
    .await?;
    // The audit log is read by Admins, so it never holds what the note says.
    record(&state, &user, "Parents", "Note Sent To Class Teacher", &admission).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

pub async fn read_note(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &["Teacher"])?;
    let done = sqlx::query(
        "UPDATE parent_notes SET read_at = coalesce(read_at, now()) WHERE id::text = $1 AND teacher_id::text = ANY($2)",
    )
    .bind(&id)
    .bind(own_records(&state.db, "teachers", &user).await?)
    .execute(&state.db)
    .await?;
    if done.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "No such note.");
    }
    Ok(StatusCode::NO_CONTENT)
}
