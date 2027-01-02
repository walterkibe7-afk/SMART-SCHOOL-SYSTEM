//! Bus trips. Each pupil on the route is marked as they board and leave, which their parent follows.

use super::{allow, expected_timestamp, one_of, optional, own_buses, record, refused, required, today};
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

const CREW: [&str; 3] = ["Admin", "Transport officer", "Driver"];

/// A driver runs their own bus and no other.
async fn own_bus(state: &AppState, user: &User, bus: &str) -> Result<()> {
    if user.role == "Driver" && !own_buses(&state.db, user).await?.iter().any(|own| own == bus) {
        return reject(StatusCode::FORBIDDEN, "This is not your bus.");
    }
    Ok(())
}

/// Starts today's morning or evening trip with every pupil on the bus's route.
pub async fn start(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &CREW)?;
    let shift = one_of(&body, "shift", &["Morning", "Evening"])?;
    let bus_id = required(&body, "busId", 40)?;
    own_bus(&state, &user, &bus_id).await?;
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM bus_positions WHERE at < now() - interval '30 days'").execute(&mut *tx).await?;
    let trip: Option<(String, String, String, String)> = sqlx::query_as(
        "INSERT INTO bus_trips (date, shift, bus_id, route_id, reg_number, route_name, driver_name)
         SELECT $2::text::date, $3, b.id::text, r.id::text, b.data->>'regNumber', r.data->>'name', b.data->>'driverName'
         FROM records b JOIN records r ON r.kind = 'routes' AND r.id::text = b.data->>'routeId'
         WHERE b.kind = 'buses' AND b.id::text = $1 RETURNING id::text, route_id, reg_number, route_name",
    )
    .bind(&bus_id)
    .bind(today(&state).to_string())
    .bind(&shift)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| refused(e, "This trip has already been started today."))?;
    let Some((id, route, bus, name)) = trip else {
        return reject(StatusCode::BAD_REQUEST, "Choose a bus that has a route.");
    };
    let pupils = sqlx::query(
        "INSERT INTO bus_trip_pupils (trip_id, student_id)
         SELECT $1::text::uuid, id FROM students WHERE transport_route_id = $2 AND status = 'Active'",
    )
    .bind(&id)
    .bind(route)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if pupils == 0 {
        return reject(StatusCode::BAD_REQUEST, "No pupils are on this route yet. Set their bus route on Students & Parents.");
    }
    tx.commit().await?;
    record(&state, &user, "Transport", "Trip Started", &format!("{bus} · {name} ({shift}), {pupils} pupils")).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

/// Refuses a driver anyone else's trip. A trip that does not exist is answered by `running`.
pub(super) async fn own_trip(state: &AppState, user: &User, id: &str) -> Result<()> {
    let bus: Option<String> = sqlx::query_scalar("SELECT bus_id FROM bus_trips WHERE id::text = $1")
        .bind(id)
        .fetch_optional(&state.db)
        .await?;
    match bus {
        Some(bus) => own_bus(state, user, &bus).await,
        None => Ok(()),
    }
}

/// The trip's shift, locked, if it is still running.
async fn running(tx: &mut sqlx::PgConnection, id: &str) -> Result<String> {
    let trip: Option<(String, bool)> =
        sqlx::query_as("SELECT shift, ended_at IS NOT NULL FROM bus_trips WHERE id::text = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(tx)
            .await?;
    match trip {
        Some((shift, false)) => Ok(shift),
        Some(_) => reject(StatusCode::CONFLICT, "This trip has ended."),
        None => reject(StatusCode::NOT_FOUND, "No such trip."),
    }
}

pub async fn mark(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path((id, student)): Path<(String, String)>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &CREW)?;
    let status = one_of(&body, "status", &["Waiting", "On bus", "Dropped off", "Not riding"])?;
    let expected = expected_timestamp(&body)?;
    own_trip(&state, &user, &id).await?;
    let mut tx = state.db.begin().await?;
    running(&mut tx, &id).await?;
    let current: Option<(String, String, bool)> = sqlx::query_as(
        "SELECT p.status, s.admission_number,
             CASE WHEN $3::text IS NULL THEN false ELSE p.updated_at > $3::timestamptz END
         FROM bus_trip_pupils p JOIN students s ON s.id = p.student_id
         WHERE p.trip_id::text = $1 AND p.student_id::text = $2 FOR UPDATE OF p",
    )
    .bind(&id)
    .bind(&student)
    .bind(&expected)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((current_status, admission, stale)) = current else {
        return reject(StatusCode::NOT_FOUND, "Pupil is not on this trip.");
    };
    if stale {
        return reject(
            StatusCode::CONFLICT,
            "This pupil's boarding status was updated on the server after your offline copy was cached. Refresh to see the latest status.",
        );
    }
    // Nobody can be dropped off who never got on.
    if status == "Dropped off" && current_status != "On bus" {
        return reject(StatusCode::CONFLICT, "Mark this pupil as on the bus first.");
    }
    sqlx::query(
        "UPDATE bus_trip_pupils SET status = $3,
             boarded_at = CASE $3 WHEN 'On bus' THEN coalesce(boarded_at, now()) WHEN 'Dropped off' THEN boarded_at END,
             dropped_at = CASE $3 WHEN 'Dropped off' THEN now() END,
             updated_at = now()
         WHERE trip_id::text = $1 AND student_id::text = $2",
    )
    .bind(&id)
    .bind(&student)
    .bind(&status)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    record(&state, &user, "Transport", "Pupil Marked", &format!("{admission}: {status}")).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// In the morning everyone on the bus has reached school. In the evening nobody may still be on it.
pub async fn end(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &CREW)?;
    let note = optional(&body, "note", 500)?;
    own_trip(&state, &user, &id).await?;
    let mut tx = state.db.begin().await?;
    let shift = running(&mut tx, &id).await?;
    if shift == "Evening" {
        let (aboard,): (i64,) =
            sqlx::query_as("SELECT count(*) FROM bus_trip_pupils WHERE trip_id::text = $1 AND status = 'On bus'")
                .bind(&id)
                .fetch_one(&mut *tx)
                .await?;
        if aboard > 0 {
            return reject(StatusCode::CONFLICT, "Some pupils are still marked as on the bus. Check the bus, then mark each one dropped off.");
        }
    }
    sqlx::query(
        "UPDATE bus_trip_pupils SET dropped_at = CASE status WHEN 'On bus' THEN now() ELSE dropped_at END,
             status = CASE status WHEN 'On bus' THEN 'Dropped off' WHEN 'Waiting' THEN 'Not riding' ELSE status END
         WHERE trip_id::text = $1",
    )
    .bind(&id)
    .execute(&mut *tx)
    .await?;
    let (label,): (String,) = sqlx::query_as(
        "UPDATE bus_trips SET ended_at = now(), note = $2 WHERE id::text = $1 RETURNING reg_number || ' · ' || route_name",
    )
    .bind(&id)
    .bind(note)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    record(&state, &user, "Transport", "Trip Ended", &format!("{label} ({shift})")).await?;
    Ok(StatusCode::NO_CONTENT)
}
