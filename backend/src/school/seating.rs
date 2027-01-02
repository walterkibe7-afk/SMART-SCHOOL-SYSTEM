//! Exam rooms and stream-separated exam seating planner.
//! Assigns candidates to rooms and desks without mixing streams in the same room.

use super::{allow, record, refused, required};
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
use std::collections::BTreeMap;

const OFFICE: [&str; 2] = ["Admin", "Exams officer"];

pub async fn add_room(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &OFFICE)?;
    let name = required(&body, "name", 60)?;
    let rows_count = body["rowsCount"].as_i64().unwrap_or(5).clamp(1, 30) as i32;
    let cols_count = body["colsCount"].as_i64().unwrap_or(6).clamp(1, 30) as i32;
    let capacity = body["capacity"]
        .as_i64()
        .map(|c| c.clamp(1, 500) as i32)
        .unwrap_or(rows_count * cols_count);

    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO exam_rooms (name, capacity, rows_count, cols_count)
         VALUES ($1, $2, $3, $4) RETURNING id::text",
    )
    .bind(&name)
    .bind(capacity)
    .bind(rows_count)
    .bind(cols_count)
    .fetch_one(&state.db)
    .await
    .map_err(|e| refused(e, "An exam room with that name already exists."))?;

    record(&state, &user, "Exams", "Exam Room Added", &format!("{name} ({capacity} seats)")).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

pub async fn remove_room(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &OFFICE)?;
    let res = sqlx::query("DELETE FROM exam_rooms WHERE id::text = $1")
        .bind(&id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "Exam room not found.");
    }
    record(&state, &user, "Exams", "Exam Room Removed", &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(sqlx::FromRow)]
struct Room {
    id: String,
    name: String,
    capacity: i32,
    cols_count: i32,
}

#[derive(sqlx::FromRow)]
struct Candidate {
    id: String,
    grade: i32,
    stream: String,
}

/// Generates a seating plan for `examName` across `grades` using `roomIds`.
/// Streams are never mixed within the same room: each (grade, stream) cohort is assigned
/// to dedicated room(s) so two streams never share a room.
pub async fn generate(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &OFFICE)?;
    let exam_name = required(&body, "examName", 80)?;
    let grades: Vec<i32> = body["grades"]
        .as_array()
        .map(|arr| arr.iter().filter_map(|v| v.as_i64()).map(|g| g as i32).filter(|g| (1..=6).contains(g)).collect())
        .unwrap_or_default();
    if grades.is_empty() {
        return reject(StatusCode::BAD_REQUEST, "Select at least one grade.");
    }
    let room_ids: Vec<String> = body["roomIds"]
        .as_array()
        .map(|arr| arr.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect())
        .unwrap_or_default();

    let mut tx = state.db.begin().await?;

    let rooms: Vec<Room> = if room_ids.is_empty() {
        sqlx::query_as("SELECT id::text, name, capacity, cols_count FROM exam_rooms ORDER BY capacity DESC, name")
            .fetch_all(&mut *tx)
            .await?
    } else {
        sqlx::query_as("SELECT id::text, name, capacity, cols_count FROM exam_rooms WHERE id::text = ANY($1) ORDER BY capacity DESC, name")
            .bind(&room_ids)
            .fetch_all(&mut *tx)
            .await?
    };

    if rooms.is_empty() {
        return reject(StatusCode::BAD_REQUEST, "Add or select at least one exam room.");
    }

    let candidates: Vec<Candidate> = sqlx::query_as(
        "SELECT id::text, grade, stream FROM students
         WHERE status = 'Active' AND grade = ANY($1)
         ORDER BY grade, stream, admission_number",
    )
    .bind(&grades)
    .fetch_all(&mut *tx)
    .await?;

    if candidates.is_empty() {
        return reject(StatusCode::BAD_REQUEST, "No active students found in the selected grades.");
    }

    // Group by (grade, stream) so streams are never mixed in the same room.
    let mut cohorts: BTreeMap<(i32, String), Vec<Candidate>> = BTreeMap::new();
    for c in candidates {
        cohorts.entry((c.grade, c.stream.clone())).or_default().push(c);
    }

    sqlx::query("DELETE FROM exam_seating_plans WHERE exam_name = $1")
        .bind(&exam_name)
        .execute(&mut *tx)
        .await?;

    let mut room_idx = 0usize;
    let mut assigned = 0usize;

    for ((grade, stream), cohort) in cohorts {
        let mut pos = 0usize;
        while pos < cohort.len() {
            if room_idx >= rooms.len() {
                return reject(
                    StatusCode::CONFLICT,
                    "Not enough dedicated rooms to seat all streams without mixing streams.",
                );
            }
            let room = &rooms[room_idx];
            room_idx += 1; // Always move to a fresh room for the next chunk/stream so streams never mix.
            let cap = room.capacity as usize;
            let cols = room.cols_count.max(1) as usize;
            let take = (cohort.len() - pos).min(cap);
            for seat_offset in 0..take {
                let candidate = &cohort[pos + seat_offset];
                let seat_number = (seat_offset + 1) as i32;
                let row_letter = (b'A' + ((seat_offset / cols) % 26) as u8) as char;
                let col_num = (seat_offset % cols) + 1;
                let seat_label = format!("{row_letter}{col_num}");
                sqlx::query(
                    "INSERT INTO exam_seating_plans (exam_name, room_id, student_id, seat_number, seat_label, grade, stream)
                     VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7)",
                )
                .bind(&exam_name)
                .bind(&room.id)
                .bind(&candidate.id)
                .bind(seat_number)
                .bind(&seat_label)
                .bind(candidate.grade)
                .bind(&candidate.stream)
                .execute(&mut *tx)
                .await?;
                assigned += 1;
            }
            pos += take;
        }
    }

    tx.commit().await?;
    record(&state, &user, "Exams", "Seating Plan Generated", &format!("{exam_name}: {assigned} candidates seated across {room_idx} room(s)")).await?;
    Ok((StatusCode::CREATED, Json(json!({ "examName": exam_name, "assigned": assigned, "roomsUsed": room_idx }))))
}

pub async fn clear(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(exam_name): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &OFFICE)?;
    sqlx::query("DELETE FROM exam_seating_plans WHERE exam_name = $1")
        .bind(&exam_name)
        .execute(&state.db)
        .await?;
    record(&state, &user, "Exams", "Seating Plan Cleared", &exam_name).await?;
    Ok(StatusCode::NO_CONTENT)
}
