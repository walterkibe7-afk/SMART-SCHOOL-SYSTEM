//! Where the buses are. The newest position of a trip replaces the last one in Redis, and a thin trail is
//! kept in the database.

use super::{allow, own_records, today, transport::on_map, trips::own_trip};
use crate::{
    auth::{redis_connection, User},
    error::{reject, Error, Result},
    AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use chrono::Utc;
use redis::AsyncCommands;
use serde_json::{json, Value};
use std::time::Duration;

/// After this long without news, a position says nothing about where the bus is.
const KEPT_SECONDS: u64 = 30 * 60;

fn key(trip: &str) -> String {
    format!("bus:{trip}")
}

async fn save(state: &AppState, trip: &str, lat: f64, lng: f64) -> Result<()> {
    let running: Option<(bool,)> = sqlx::query_as("SELECT ended_at IS NULL FROM bus_trips WHERE id::text = $1")
        .bind(trip)
        .fetch_optional(&state.db)
        .await?;
    match running {
        Some((true,)) => {}
        Some(_) => return reject(StatusCode::CONFLICT, "This trip has ended."),
        None => return reject(StatusCode::NOT_FOUND, "No such trip."),
    }
    let mut redis = redis_connection(state).await?;
    redis.set_ex::<_, _, ()>(key(trip), format!("{lat} {lng} {}", Utc::now().timestamp()), KEPT_SECONDS).await?;
    sqlx::query(
        "INSERT INTO bus_positions (trip_id, lat, lng) SELECT $1::text::uuid, $2, $3 WHERE NOT EXISTS
             (SELECT 1 FROM bus_positions WHERE trip_id = $1::text::uuid AND at > now() - interval '30 seconds')
         ON CONFLICT DO NOTHING",
    )
    .bind(trip)
    .bind(lat)
    .bind(lng)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Takes a bus's position from its driver's phone, or from the transport office.
pub async fn report(
    State(state): State<AppState>,
    Extension(user): Extension<User>,
    Path(trip): Path<String>,
    Json(body): Json<Value>,
) -> Result<StatusCode> {
    allow(&user, &["Admin", "Transport officer", "Driver"])?;
    own_trip(&state, &user, &trip).await?;
    let (lat, lng) = on_map(&body)?;
    save(&state, &trip, lat, lng).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The buses this person may follow. A parent follows one only while their own child waits for it or is on it.
pub async fn positions(State(state): State<AppState>, Extension(user): Extension<User>) -> Result<Json<Value>> {
    allow(&user, &["Admin", "Transport officer", "Parent"])?;
    let trips: Vec<String> = if user.role == "Parent" {
        sqlx::query_scalar(
            "SELECT t.id::text FROM bus_trips t WHERE t.ended_at IS NULL AND t.date = $2::text::date AND EXISTS
                 (SELECT 1 FROM bus_trip_pupils p JOIN student_guardians g ON g.student_id = p.student_id
                  WHERE p.trip_id = t.id AND p.status IN ('Waiting', 'On bus') AND g.guardian_id::text = ANY($1))",
        )
        .bind(own_records(&state.db, "guardians", &user).await?)
        .bind(today(&state).to_string())
        .fetch_all(&state.db)
        .await?
    } else {
        sqlx::query_scalar("SELECT id::text FROM bus_trips WHERE ended_at IS NULL").fetch_all(&state.db).await?
    };
    let mut found = Vec::new();
    if !trips.is_empty() {
        let keys: Vec<String> = trips.iter().map(|t| key(t)).collect();
        let values: Vec<Option<String>> = redis_connection(&state).await?.mget(keys).await?;
        for (trip, value) in trips.iter().zip(values) {
            let parts: Vec<f64> = value.iter().flat_map(|v| v.split(' ')).filter_map(|n| n.parse().ok()).collect();
            if let [lat, lng, at] = parts[..] {
                // An age, not a time: a phone's clock can be wrong.
                let age = (Utc::now().timestamp() - at as i64).max(0);
                found.push(json!({ "tripId": trip, "lat": lat, "lng": lng, "secondsAgo": age }));
            }
        }
    }
    Ok(Json(Value::Array(found)))
}

type Point = (f64, f64);

/// Kilometres between two points. Kenya is on the equator, where a degree is about 111 km both ways.
fn apart(a: Point, b: Point) -> f64 {
    (a.0 - b.0).hypot(a.1 - b.1) * 111.0
}

/// A loop through every stop, nearest first, in steps of about 100 metres. Straight lines, not streets.
fn drive(mut stops: Vec<Point>) -> Vec<Point> {
    let (lat, lng) = stops[0];
    let start = (lat - 0.01, lng - 0.01);
    let mut path = vec![start];
    let mut at = start;
    while !stops.is_empty() {
        let next = (0..stops.len()).min_by(|a, b| apart(at, stops[*a]).total_cmp(&apart(at, stops[*b]))).unwrap_or(0);
        leg(&mut path, &mut at, stops.swap_remove(next));
    }
    leg(&mut path, &mut at, start);
    path
}

fn leg(path: &mut Vec<Point>, at: &mut Point, to: Point) {
    let steps = (apart(*at, to) / 0.1).ceil().max(1.0) as i32;
    for step in 1..=steps {
        let part = f64::from(step) / f64::from(steps);
        path.push((at.0 + (to.0 - at.0) * part, at.1 + (to.1 - at.1) * part));
    }
    *at = to;
}

/// Pretends to drive every bus on the road today, to try out the map. Ends with the trips, or after 10 minutes.
pub async fn simulate(state: AppState) -> std::result::Result<(), String> {
    let explain = |e: sqlx::Error| e.to_string();
    let trips: Vec<(String, String, bool)> = sqlx::query_as(
        "SELECT id::text, reg_number || ' · ' || route_name, shift = 'Evening' FROM bus_trips
         WHERE ended_at IS NULL AND date = $1::text::date",
    )
    .bind(today(&state).to_string())
    .fetch_all(&state.db)
    .await
    .map_err(explain)?;
    if trips.is_empty() {
        return Err("No bus is on the road. Start a trip under Transport first.".into());
    }
    let mut buses = Vec::new();
    for (trip, label, evening) in trips {
        let mut stops: Vec<Point> = sqlx::query_as(
            "SELECT DISTINCT r.lat, r.lng FROM bus_trip_pupils p JOIN students s ON s.id = p.student_id
             JOIN route_stops r ON r.id = CASE WHEN $2 THEN coalesce(s.evening_stop_id, s.stop_id) ELSE s.stop_id END
             WHERE p.trip_id::text = $1 AND r.lat IS NOT NULL",
        )
        .bind(&trip)
        .bind(evening)
        .fetch_all(&state.db)
        .await
        .map_err(explain)?;
        if stops.is_empty() {
            println!("{label}: none of its pupils' stops has a pin yet, so it drives around central Nairobi.");
            stops = vec![(-1.2921, 36.8219), (-1.2833, 36.8172), (-1.2790, 36.8300)];
        } else {
            println!("{label}: {} stops", stops.len());
        }
        buses.push((trip, drive(stops)));
    }
    println!("Driving. It stops when the trips end, or after 10 minutes.");
    for tick in 0..200 {
        let mut moving = false;
        for (trip, path) in &buses {
            let (lat, lng) = path[tick % path.len()];
            match save(&state, trip, lat, lng).await {
                Ok(()) => moving = true,
                Err(Error::Rejected(..)) => {}
                Err(Error::Internal(message)) => return Err(message),
            }
        }
        if !moving {
            println!("Every trip has ended.");
            return Ok(());
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
    }
    println!("Stopped after 10 minutes. The map now shows when each bus was last seen.");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_drive_visits_every_stop_in_small_steps_and_returns() {
        let stops = vec![(-1.27, 36.81), (-1.29, 36.82), (-1.28, 36.80)];
        let path = drive(stops.clone());
        for stop in stops {
            assert!(path.iter().any(|p| apart(*p, stop) < 0.001));
        }
        assert!(path.windows(2).all(|w| apart(w[0], w[1]) <= 0.101));
        assert!(apart(path[0], path[path.len() - 1]) < 0.001);
    }
}
