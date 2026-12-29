//! Stops, and parents' requests for the school bus. A pupil's route and its charge are always saved together.

use super::{allow, one_of, optional, own_records, record, records, refused, required, strings};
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

const CREW: [&str; 2] = ["Admin", "Transport officer"];
const SAME_NAME: &str = "This route already has a stop with that name.";

/// A point on the map. Anywhere outside Kenya is a slip.
pub fn on_map(value: &Value) -> Result<(f64, f64)> {
    let within = |name: &str, low: f64, high: f64| value[name].as_f64().filter(|n| (low..=high).contains(n));
    let (Some(lat), Some(lng)) = (within("lat", -5.0, 5.6), within("lng", 33.5, 42.0)) else {
        return reject(StatusCode::BAD_REQUEST, "Put the pin on the map, inside Kenya.");
    };
    Ok((lat, lng))
}

pub async fn set_home(tx: &mut sqlx::PgConnection, student: &str, home: &Value) -> Result<()> {
    let (lat, lng) = on_map(home)?;
    sqlx::query("UPDATE students SET home_lat = $2, home_lng = $3, home_landmark = $4 WHERE id::text = $1")
        .bind(student)
        .bind(lat)
        .bind(lng)
        .bind(required(home, "landmark", 200)?)
        .execute(tx)
        .await?;
    Ok(())
}

/// A family's pick-up point is its children's home. While one of them rides with a point, it stands and the
/// others get a copy. Until then the parent's pin becomes the point for all of them.
async fn pin_home(tx: &mut sqlx::PgConnection, guardians: &[String], pin: &Value) -> Result<()> {
    let children: Vec<(String, bool, Option<f64>, Option<f64>, String)> = sqlx::query_as(
        "SELECT s.id::text, s.transport_route_id IS NOT NULL, s.home_lat, s.home_lng, s.home_landmark
         FROM students s WHERE s.status = 'Active'
             AND EXISTS (SELECT 1 FROM student_guardians g WHERE g.student_id = s.id AND g.guardian_id::text = ANY($1))",
    )
    .bind(guardians)
    .fetch_all(&mut *tx)
    .await?;
    let settled = children.iter().filter(|c| c.1).find_map(|(_, _, lat, lng, landmark)| {
        Some(json!({ "lat": (*lat)?, "lng": (*lng)?, "landmark": landmark }))
    });
    if settled.is_none() && pin.is_null() {
        return reject(StatusCode::BAD_REQUEST, "Pin the pick-up point on the map.");
    }
    let home = settled.as_ref().unwrap_or(pin);
    for (id, _, lat, ..) in &children {
        if settled.is_none() || lat.is_none() {
            set_home(&mut *tx, id, home).await?;
        }
    }
    Ok(())
}

/// A parent whose child already rides without a pick-up point pins it, once.
pub async fn pin_pickup(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &["Parent"])?;
    let own = own_records(&state.db, "guardians", &user).await?;
    let mut tx = state.db.begin().await?;
    // Locked, so two pins cannot both be first.
    let riders: Vec<(bool,)> = sqlx::query_as(
        "SELECT home_lat IS NOT NULL FROM students s WHERE status = 'Active' AND transport_route_id IS NOT NULL
             AND EXISTS (SELECT 1 FROM student_guardians g WHERE g.student_id = s.id AND g.guardian_id::text = ANY($1))
         ORDER BY id FOR UPDATE",
    )
    .bind(&own)
    .fetch_all(&mut *tx)
    .await?;
    if riders.is_empty() {
        return reject(StatusCode::CONFLICT, "Request school transport first.");
    }
    if riders.iter().any(|r| r.0) {
        return reject(StatusCode::CONFLICT, "Only the school can change the pick-up point.");
    }
    pin_home(&mut tx, &own, &body["home"]).await?;
    tx.commit().await?;
    // Who, not where.
    record(&state, &user, "Transport", "Pick-up Point Pinned", &user.name).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// A stop's name, whether it is private, and its pin if it has one.
fn stop_fields(body: &Value) -> Result<(String, bool, Option<(f64, f64)>)> {
    let pin = if body["lat"].is_null() && body["lng"].is_null() { None } else { Some(on_map(body)?) };
    Ok((required(body, "name", 100)?, body["private"] == true, pin))
}

/// Adds a stop at the end of its route.
pub async fn insert_stop(tx: &mut sqlx::PgConnection, route: &str, body: &Value) -> Result<String> {
    let (name, private, pin) = stop_fields(body)?;
    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO route_stops (route_id, name, private, lat, lng, position)
         VALUES ($1, $2, $3, $4, $5, (SELECT coalesce(max(position), 0) + 1 FROM route_stops WHERE route_id = $1))
         RETURNING id::text",
    )
    .bind(route)
    .bind(name)
    .bind(private)
    .bind(pin.map(|p| p.0))
    .bind(pin.map(|p| p.1))
    .fetch_one(tx)
    .await
    .map_err(|e| refused(e, SAME_NAME))?;
    Ok(id)
}

pub async fn add_stop(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(route): Path<String>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &CREW)?;
    let mut tx = state.db.begin().await?;
    let name = records::locked(&mut tx, "routes", &route).await?["name"].as_str().unwrap_or("").to_owned();
    let id = insert_stop(&mut tx, &route, &body).await?;
    tx.commit().await?;
    // Only the route is named: a private stop is somebody's home.
    record(&state, &user, "Transport", "Stop Added", &name).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

pub async fn change_stop(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &CREW)?;
    let (name, private, pin) = stop_fields(&body)?;
    let route: Option<(String,)> = sqlx::query_as(
        "UPDATE route_stops p SET name = $2, private = $3, lat = $4, lng = $5 WHERE id::text = $1
         RETURNING (SELECT data->>'name' FROM records r WHERE r.id::text = p.route_id)",
    )
    .bind(&id)
    .bind(name)
    .bind(private)
    .bind(pin.map(|p| p.0))
    .bind(pin.map(|p| p.1))
    .fetch_optional(&state.db)
    .await
    .map_err(|e| refused(e, SAME_NAME))?;
    let Some((route,)) = route else { return reject(StatusCode::NOT_FOUND, "No such stop.") };
    record(&state, &user, "Transport", "Stop Changed", &route).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove_stop(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &CREW)?;
    let used = "Pupils use this stop, or a parent has asked for it. Move them first.";
    let mut tx = state.db.begin().await?;
    // Locked, so nobody can ask for it meanwhile.
    let found: Option<(String, bool)> = sqlx::query_as(
        "SELECT (SELECT data->>'name' FROM records r WHERE r.id::text = p.route_id),
             EXISTS (SELECT 1 FROM students s WHERE p.id IN (s.stop_id, s.evening_stop_id))
             OR EXISTS (SELECT 1 FROM transport_requests q WHERE q.status = 'Pending' AND p.id IN (q.stop_id, q.evening_stop_id))
         FROM route_stops p WHERE p.id::text = $1 FOR UPDATE",
    )
    .bind(&id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((route, busy)) = found else { return reject(StatusCode::NOT_FOUND, "No such stop.") };
    if busy {
        return reject(StatusCode::CONFLICT, used);
    }
    sqlx::query("DELETE FROM route_stops WHERE id::text = $1").bind(&id).execute(&mut *tx).await?;
    tx.commit().await?;
    record(&state, &user, "Transport", "Stop Removed", &route).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// A morning stop and, if it differs, the evening one. Both are on the route returned with them.
pub struct Stops {
    pub route: String,
    morning: String,
    evening: Option<String>,
}

/// Reads `stopId` and `eveningStopId`, holding both stops in place until the transaction ends.
pub async fn stops_in(tx: &mut sqlx::PgConnection, body: &Value) -> Result<Stops> {
    let morning = required(body, "stopId", 40)?;
    let evening = Some(optional(body, "eveningStopId", 40)?).filter(|e| !e.is_empty() && *e != morning);
    let wanted: Vec<String> = [Some(morning.clone()), evening.clone()].into_iter().flatten().collect();
    let routes: Vec<(String,)> =
        sqlx::query_as("SELECT route_id FROM route_stops WHERE id::text = ANY($1) ORDER BY id FOR SHARE")
            .bind(&wanted)
            .fetch_all(tx)
            .await?;
    if routes.len() != wanted.len() {
        return reject(StatusCode::BAD_REQUEST, "Choose a stop from the list.");
    }
    if routes.iter().any(|r| r != &routes[0]) {
        return reject(StatusCode::BAD_REQUEST, "The morning and evening stops must be on the same route.");
    }
    Ok(Stops { route: routes[0].0.clone(), morning, evening })
}

/// Brothers and sisters who ride the bus ride the same route: a family pays for one, never two.
pub async fn same_route(tx: &mut sqlx::PgConnection, students: &[String]) -> Result<()> {
    let (split,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM students me JOIN student_guardians a ON a.student_id = me.id
         JOIN student_guardians b ON b.guardian_id = a.guardian_id JOIN students s ON s.id = b.student_id
         WHERE me.id::text = ANY($1) AND me.status = 'Active' AND s.status = 'Active'
             AND me.transport_route_id <> s.transport_route_id)",
    )
    .bind(students)
    .fetch_one(tx)
    .await?;
    if split {
        return reject(StatusCode::CONFLICT, "Brothers and sisters ride the same route. Move all of them together.");
    }
    Ok(())
}

/// The pupil and every brother and sister who already rides a bus.
pub async fn riding_family(tx: &mut sqlx::PgConnection, student: &str) -> Result<Vec<String>> {
    let mut family: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT s.id::text FROM students me JOIN student_guardians a ON a.student_id = me.id
         JOIN student_guardians b ON b.guardian_id = a.guardian_id JOIN students s ON s.id = b.student_id
         WHERE me.id::text = $1 AND s.status = 'Active' AND s.transport_route_id IS NOT NULL",
    )
    .bind(student)
    .fetch_all(tx)
    .await?;
    if !family.iter().any(|id| id == student) {
        family.push(student.to_owned());
    }
    Ok(family)
}

/// Takes pupils who are leaving a route off its open trips. Nobody is taken off while marked as aboard.
pub async fn leave_trips(tx: &mut sqlx::PgConnection, students: &[String], route: &str) -> Result<()> {
    let (aboard,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM bus_trip_pupils p JOIN bus_trips t ON t.id = p.trip_id
         WHERE t.ended_at IS NULL AND t.route_id <> $2 AND p.status = 'On bus' AND p.student_id::text = ANY($1))",
    )
    .bind(students)
    .bind(route)
    .fetch_one(&mut *tx)
    .await?;
    if aboard {
        return reject(StatusCode::CONFLICT, "This pupil is on a bus now. Change the route after the trip.");
    }
    sqlx::query(
        "DELETE FROM bus_trip_pupils p USING bus_trips t WHERE t.id = p.trip_id AND t.ended_at IS NULL
             AND t.route_id <> $2 AND p.student_id::text = ANY($1)",
    )
    .bind(students)
    .bind(route)
    .execute(tx)
    .await?;
    Ok(())
}

/// Puts pupils on a route together, or none of them, and charges its fee for this term to those who are new
/// to it. Someone new to it has no stop until one is given.
pub async fn join(tx: &mut sqlx::PgConnection, students: &[String], route: &str, stops: Option<&Stops>) -> Result<()> {
    let newcomers: Vec<String> = sqlx::query_as::<_, (String, Option<String>)>(
        "SELECT id::text, transport_route_id FROM students WHERE id::text = ANY($1) ORDER BY id FOR UPDATE",
    )
    .bind(students)
    .fetch_all(&mut *tx)
    .await?
    .into_iter()
    .filter(|(_, current)| current.as_deref() != Some(route))
    .map(|(id, _)| id)
    .collect();
    if !newcomers.is_empty() {
        // Locked, so two people cannot both give away the last seat.
        let fee = records::locked(&mut *tx, "routes", route).await?["termFeeKES"].as_f64().unwrap_or(0.0);
        let (free,): (Option<f64>,) = sqlx::query_as(
            "SELECT (SELECT (data->>'capacity')::float8 FROM records WHERE kind = 'buses' AND data->>'routeId' = $1 LIMIT 1)
                 - (SELECT count(*) FROM students WHERE transport_route_id = $1 AND status = 'Active')",
        )
        .bind(route)
        .fetch_one(&mut *tx)
        .await?;
        if free.is_some_and(|free| free < newcomers.len() as f64) {
            return reject(StatusCode::CONFLICT, "The bus on this route does not have enough free seats.");
        }
        leave_trips(&mut *tx, &newcomers, route).await?;
        sqlx::query(
            "UPDATE students SET transport_route_id = $2, transport_fee = $3::float8::numeric(12,2),
                 stop_id = NULL, evening_stop_id = NULL WHERE id::text = ANY($1)",
        )
        .bind(&newcomers)
        .bind(route)
        .bind(fee)
        .execute(&mut *tx)
        .await?;
        // A trip already open on this route picks them up too, as not yet aboard.
        sqlx::query(
            "INSERT INTO bus_trip_pupils (trip_id, student_id) SELECT t.id, s.id FROM bus_trips t, students s
                 WHERE t.ended_at IS NULL AND t.route_id = $2 AND s.id::text = ANY($1) AND s.status = 'Active'
                 ON CONFLICT DO NOTHING",
        )
        .bind(&newcomers)
        .bind(route)
        .execute(&mut *tx)
        .await?;
    }
    if let Some(stops) = stops {
        sqlx::query("UPDATE students SET stop_id = $2::text::uuid, evening_stop_id = $3::text::uuid WHERE id::text = ANY($1)")
            .bind(students)
            .bind(&stops.morning)
            .bind(&stops.evening)
            .execute(&mut *tx)
            .await?;
    }
    same_route(tx, students).await
}

/// A parent asks for a stop, for one or more of their children who do not ride yet. Changing it afterwards is
/// the office's job. The first request also pins the family's home, which the parent cannot change either.
pub async fn request(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    allow(&user, &["Parent"])?;
    let mut students = strings(&body["studentIds"]);
    students.sort();
    students.dedup();
    if students.is_empty() {
        return reject(StatusCode::BAD_REQUEST, "Choose at least one child.");
    }
    let own = own_records(&state.db, "guardians", &user).await?;
    let mut tx = state.db.begin().await?;
    // Locked, so two requests for a child cannot both be waiting.
    let found: Vec<(String,)> = sqlx::query_as(
        "SELECT admission_number FROM students s WHERE id::text = ANY($1) AND status = 'Active' AND EXISTS
             (SELECT 1 FROM student_guardians g WHERE g.student_id = s.id AND g.guardian_id::text = ANY($2))
         ORDER BY id FOR UPDATE",
    )
    .bind(&students)
    .bind(&own)
    .fetch_all(&mut *tx)
    .await?;
    if found.len() != students.len() {
        return reject(StatusCode::FORBIDDEN, "This child is not linked to your account.");
    }
    let (riding,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM students WHERE id::text = ANY($1) AND transport_route_id IS NOT NULL)",
    )
    .bind(&students)
    .fetch_one(&mut *tx)
    .await?;
    if riding {
        return reject(StatusCode::CONFLICT, "Only the transport office can change a bus stop.");
    }
    let (waiting,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM transport_requests r JOIN transport_request_pupils p ON p.request_id = r.id
             WHERE r.status = 'Pending' AND p.student_id::text = ANY($1))",
    )
    .bind(&students)
    .fetch_one(&mut *tx)
    .await?;
    if waiting {
        return reject(StatusCode::CONFLICT, "A request is already waiting for one of these children. Cancel it to send another.");
    }
    let stops = stops_in(&mut tx, &body).await?;
    let (left_behind,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM students me JOIN student_guardians a ON a.student_id = me.id
         JOIN student_guardians b ON b.guardian_id = a.guardian_id JOIN students s ON s.id = b.student_id
         WHERE me.id::text = ANY($1) AND s.status = 'Active' AND s.transport_route_id <> $2
             AND NOT s.id::text = ANY($1))",
    )
    .bind(&students)
    .bind(&stops.route)
    .fetch_one(&mut *tx)
    .await?;
    if left_behind {
        return reject(StatusCode::CONFLICT, "Brothers and sisters ride the same route. Choose a stop on your other child's route.");
    }
    // Another family's gate gets the same answer as a stop that does not exist.
    let (hidden,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM route_stops p WHERE p.private AND p.id::text = ANY($1) AND NOT EXISTS
             (SELECT 1 FROM students s JOIN student_guardians g ON g.student_id = s.id
              WHERE g.guardian_id::text = ANY($2) AND p.id IN (s.stop_id, s.evening_stop_id)))",
    )
    .bind([Some(stops.morning.clone()), stops.evening.clone()].into_iter().flatten().collect::<Vec<_>>())
    .bind(&own)
    .fetch_one(&mut *tx)
    .await?;
    if hidden {
        return reject(StatusCode::BAD_REQUEST, "Choose a stop from the list.");
    }
    pin_home(&mut tx, &own, &body["home"]).await?;
    let (id,): (String,) = sqlx::query_as(
        "INSERT INTO transport_requests (route_id, stop_id, evening_stop_id, requested_by)
         VALUES ($1, $2::text::uuid, $3::text::uuid, $4) RETURNING id::text",
    )
    .bind(&stops.route)
    .bind(&stops.morning)
    .bind(&stops.evening)
    .bind(&user.name)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO transport_request_pupils (request_id, student_id) SELECT $1::text::uuid, id FROM students WHERE id::text = ANY($2)")
        .bind(&id)
        .bind(&students)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    let numbers: Vec<String> = found.into_iter().map(|f| f.0).collect();
    record(&state, &user, "Transport", "Transport Requested", &numbers.join(", ")).await?;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

pub async fn cancel(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    allow(&user, &["Parent"])?;
    let done = sqlx::query(
        "UPDATE transport_requests r SET status = 'Cancelled', decided_at = now()
         WHERE r.id::text = $1 AND r.status = 'Pending' AND EXISTS
             (SELECT 1 FROM transport_request_pupils p JOIN student_guardians g ON g.student_id = p.student_id
              WHERE p.request_id = r.id AND g.guardian_id::text = ANY($2))",
    )
    .bind(&id)
    .bind(own_records(&state.db, "guardians", &user).await?)
    .execute(&state.db)
    .await?;
    if done.rows_affected() == 0 {
        return reject(StatusCode::NOT_FOUND, "This request is no longer waiting.");
    }
    record(&state, &user, "Transport", "Transport Request Cancelled", &user.name).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Approving puts the children on the route together and charges it. Declining tells the parent why.
pub async fn decide(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &CREW)?;
    let decision = one_of(&body, "decision", &["Approved", "Declined"])?;
    let reason = if decision == "Declined" { required(&body, "reason", 300)? } else { optional(&body, "reason", 300)? };
    let mut tx = state.db.begin().await?;
    let row: Option<(Option<String>, Option<String>)> = sqlx::query_as(
        "UPDATE transport_requests SET status = $2, reason = $3, decided_at = now()
         WHERE id::text = $1 AND status = 'Pending' RETURNING stop_id::text, evening_stop_id::text",
    )
    .bind(&id)
    .bind(&decision)
    .bind(reason)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((stop, evening)) = row else {
        return reject(StatusCode::CONFLICT, "This request is no longer waiting.");
    };
    // A child who has left the school since is passed over.
    let pupils: Vec<(String, String)> = sqlx::query_as(
        "SELECT s.id::text, s.admission_number FROM transport_request_pupils p JOIN students s ON s.id = p.student_id
         WHERE p.request_id::text = $1 AND s.status = 'Active' ORDER BY s.id",
    )
    .bind(&id)
    .fetch_all(&mut *tx)
    .await?;
    let (students, numbers): (Vec<String>, Vec<String>) = pupils.into_iter().unzip();
    if decision == "Approved" {
        if students.is_empty() {
            return reject(StatusCode::CONFLICT, "These pupils have left the school.");
        }
        let stops = stops_in(&mut tx, &json!({ "stopId": stop, "eveningStopId": evening })).await?;
        let (bus,): (bool,) =
            sqlx::query_as("SELECT EXISTS (SELECT 1 FROM records WHERE kind = 'buses' AND data->>'routeId' = $1)")
                .bind(&stops.route)
                .fetch_one(&mut *tx)
                .await?;
        if !bus {
            return reject(StatusCode::CONFLICT, "Give this route a bus first.");
        }
        join(&mut tx, &students, &stops.route, Some(&stops)).await?;
    }
    tx.commit().await?;
    record(&state, &user, "Transport", &format!("Transport Request {decision}"), &numbers.join(", ")).await?;
    Ok(StatusCode::NO_CONTENT)
}
