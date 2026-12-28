//! Who sees and changes school records, against real PostgreSQL and Redis.

use axum::{
    body::Body,
    http::{header, Request},
    Router,
};
use chrono::{NaiveDate, NaiveTime, TimeDelta};
use school_api::{app, logger::Logger, users, AppState, Check, Ping};
use serde_json::{json, Value};
use sqlx::PgPool;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use tower::ServiceExt;

const PASSWORD: &str = "correct horse battery";
const MONDAY: &str = "2026-12-28";
const TUESDAY: &str = "2026-12-29";
/// Held by tests that set the class teacher of Grade 5 Blue, so they take turns.
static CLASS_TEACHER: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn unique() -> u64 {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let millis = std::time::UNIX_EPOCH.elapsed().unwrap().as_millis() as u64;
    millis * 100 + u64::from(NEXT.fetch_add(1, Ordering::Relaxed) % 100)
}

async fn router(date: &str) -> (Router, PgPool) {
    router_at(date, "12:00").await
}

async fn router_at(date: &str, time: &str) -> (Router, PgPool) {
    let db = PgPool::connect_lazy(&std::env::var("TEST_DATABASE_URL").expect("TEST_DATABASE_URL")).unwrap();
    for attempt in 0.. {
        match sqlx::migrate!().run(&db).await {
            Ok(()) => break,
            Err(error) if attempt == 30 => panic!("{error}"),
            Err(_) => tokio::time::sleep(std::time::Duration::from_secs(1)).await,
        }
    }
    let redis = redis::Client::open(std::env::var("TEST_REDIS_URL").expect("TEST_REDIS_URL")).unwrap();
    let ping: Ping = Arc::new(|| -> Check { Box::pin(async { Ok(()) }) });
    let logger = Arc::new(Logger::new(std::env::temp_dir().join("school-api-school-tests")).unwrap());
    let state = AppState {
        database: ping.clone(),
        cache: ping,
        logger,
        db: db.clone(),
        redis,
        secure_cookie: false,
        school_date: Some(NaiveDate::parse_from_str(date, "%Y-%m-%d").unwrap()),
        school_time: Some(NaiveTime::parse_from_str(time, "%H:%M").unwrap()),
    };
    (app(state), db)
}

async fn send(app: &Router, method: &str, uri: &str, cookie: &str, body: Value) -> (u16, Value, String) {
    let request = Request::builder()
        .method(method)
        .uri(uri)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::COOKIE, cookie)
        .body(Body::from(body.to_string()))
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status().as_u16();
    let set = response
        .headers()
        .get(header::SET_COOKIE)
        .map(|c| c.to_str().unwrap().split(';').next().unwrap().to_owned())
        .unwrap_or_default();
    let bytes = axum::body::to_bytes(response.into_body(), 1 << 24).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null), set)
}

/// A new account's session cookie.
async fn sign_in(app: &Router, db: &PgPool, username: &str, role: &str) -> String {
    users::create(db, username, "Test", role, PASSWORD.into(), false).await.unwrap();
    let body = json!({ "username": username, "password": PASSWORD });
    send(app, "POST", "/api/auth/login", "", body).await.2
}

struct School {
    app: Router,
    db: PgPool,
    admin: String,
    teacher: String,
    teacher_id: String,
    subject: String,
    lesson: String,
}

/// A teacher with one Monday lesson. Each call uses its own names and lesson time.
async fn school(date: &str) -> School {
    let (app, db) = router(date).await;
    let n = unique();
    let admin = sign_in(&app, &db, &format!("admin{n}@test.local"), "Admin").await;
    let email = format!("teacher{n}@test.local");
    let teacher = json!({ "name": "Science Teacher", "roleTitle": "Teacher", "staffNumber": format!("S{n}"),
        "email": email });
    let (status, body, _) = send(&app, "POST", "/api/teachers", &admin, teacher).await;
    assert_eq!(status, 201);
    let teacher_id = body["id"].as_str().unwrap().to_owned();

    let subject = format!("Science {n}");
    let body = json!({ "subject": subject, "teacherId": teacher_id });
    assert_eq!(send(&app, "PUT", "/api/streams/g5-blue/subjects", &admin, body).await.0, 204);

    // Tests share one database, so look for a free time for the class.
    let mut lesson = String::new();
    let mut period = String::new();
    for minute in 0..1440 {
        let at = (n + minute) % 1440;
        period = format!("{:02}:{:02}", at / 60, at % 60);
        let body = json!({ "day": "Monday", "period": period,
            "subject": subject, "grade": 5, "stream": "Blue" });
        let (status, body, _) = send(&app, "POST", "/api/timetable", &admin, body).await;
        if status == 201 {
            lesson = body["id"].as_str().unwrap().to_owned();
            break;
        }
    }
    let teacher = sign_in(&app, &db, &email, "Teacher").await;
    // From here the school's clock reads the lesson's start, so its register is open.
    let (app, _) = router_at(date, &period).await;
    School { app, db, admin, teacher, teacher_id, subject, lesson }
}

impl School {
    async fn get(&self, cookie: &str) -> Value {
        let (status, body, _) = send(&self.app, "GET", "/api/school", cookie, Value::Null).await;
        assert_eq!(status, 200);
        body
    }

    async fn admit(&self, grade: i32) -> String {
        // Raise the limit first: earlier tests may have filled the class.
        sqlx::query("UPDATE streams SET capacity = 100000 WHERE grade = $1").bind(grade).execute(&self.db).await.unwrap();
        let body = json!({ "name": "Pupil", "gender": "F", "grade": grade, "passedInterview": true });
        let (status, body, _) = send(&self.app, "POST", "/api/students", &self.admin, body).await;
        assert_eq!(status, 201, "{body}");
        body["id"].as_str().unwrap().to_owned()
    }

    /// A pupil who is in the teacher's class (Grade 5 Blue).
    async fn pupil(&self) -> String {
        loop {
            let id = self.admit(5).await;
            let (stream,): (String,) =
                sqlx::query_as("SELECT stream FROM students WHERE id::text = $1").bind(&id).fetch_one(&self.db).await.unwrap();
            if stream == "Blue" {
                return id;
            }
        }
    }

    async fn register(&self, cookie: &str, present: &[&str]) -> (u16, Value) {
        let body = json!({ "lessonId": self.lesson, "present": present, "late": [] });
        let (status, body, _) = send(&self.app, "POST", "/api/registers", cookie, body).await;
        (status, body)
    }
}

fn find<'a>(list: &'a Value, key: &str, value: &str) -> Option<&'a Value> {
    list.as_array().unwrap().iter().find(|x| x[key] == value)
}

#[tokio::test]
async fn a_teacher_sees_their_class_without_fees_or_other_classes() {
    let s = school(MONDAY).await;
    let mine = s.pupil().await;
    let other = s.admit(2).await;
    let seen = s.get(&s.teacher).await;
    let pupil = find(&seen["students"], "id", &mine).unwrap();
    assert_eq!(pupil["feeBalanceKES"], 0);
    assert!(find(&seen["students"], "id", &other).is_none());
    // Teaching a class is not being in charge of it.
    assert_eq!(pupil["disciplineNote"], "");
    assert_ne!(pupil["healthNote"], "");
    assert_eq!(seen["guardians"], json!([]));
    assert_eq!(seen["teachers"].as_array().unwrap().len(), 1);
    assert_eq!(seen["timetable"].as_array().unwrap().len(), 1);
    assert_eq!(seen["auditLogs"], json!([]));
    assert_eq!(seen["teacherId"], s.teacher_id.as_str());
}

#[tokio::test]
async fn unticked_pupils_are_absent_and_a_lesson_is_registered_once() {
    let s = school(MONDAY).await;
    let here = s.pupil().await;
    let away = s.pupil().await;
    let (status, body) = s.register(&s.teacher, &[&here]).await;
    assert_eq!(status, 201, "{body}");
    let seen = s.get(&s.teacher).await;
    let register = find(&seen["registerSubmissions"], "id", body["id"].as_str().unwrap()).unwrap();
    assert_eq!(register["subject"], s.subject.as_str());
    assert_eq!(find(&register["entries"], "studentId", &here).unwrap()["status"], "Present");
    assert_eq!(find(&register["entries"], "studentId", &away).unwrap()["status"], "Absent");
    assert_eq!(s.register(&s.teacher, &[&here]).await.0, 409);
}

#[tokio::test]
async fn a_register_needs_the_right_teacher_and_the_right_day() {
    let s = school(TUESDAY).await;
    s.pupil().await;
    assert_eq!(s.register(&s.teacher, &[]).await.0, 400);

    let s = school(MONDAY).await;
    s.pupil().await;
    let stranger = sign_in(&s.app, &s.db, &format!("other{}@test.local", unique()), "Teacher").await;
    assert_eq!(s.register(&stranger, &[]).await.0, 403);
}

#[tokio::test]
async fn a_parent_gets_only_their_own_child_and_no_classmates() {
    let s = school(MONDAY).await;
    let child = s.pupil().await;
    let classmate = s.pupil().await;
    let n = unique();
    let phone = format!("+2547{:08}", n % 100_000_000);
    let body = json!({ "name": "A Parent", "relationship": "Mother", "phone": phone, "studentIds": [child] });
    assert_eq!(send(&s.app, "POST", "/api/guardians", &s.admin, body).await.0, 201);
    assert_eq!(s.register(&s.teacher, &[&child, &classmate]).await.0, 201);

    let parent = sign_in(&s.app, &s.db, &phone, "Parent").await;
    let seen = s.get(&parent).await;
    assert_eq!(seen["students"].as_array().unwrap().len(), 1);
    assert_eq!(seen["students"][0]["id"], child.as_str());
    assert_eq!(seen["students"][0]["kemis"]["upi"], "");
    assert_eq!(seen["guardians"].as_array().unwrap().len(), 1);
    for register in seen["registerSubmissions"].as_array().unwrap() {
        assert_eq!(register["entries"].as_array().unwrap().len(), 1);
    }
    assert!(!seen.to_string().contains(&classmate));
    assert_eq!(seen["teachers"], json!([]));
}

#[tokio::test]
async fn only_the_right_roles_change_records() {
    let s = school(MONDAY).await;
    let pupil = s.pupil().await;
    let admit = json!({ "name": "X", "gender": "M", "grade": 1, "passedInterview": true });
    let pay = json!({ "amount": 500 });
    let parent = sign_in(&s.app, &s.db, &format!("p{}@test.local", unique()), "Parent").await;
    for cookie in [&s.teacher, &parent] {
        for (method, uri, body) in [
            ("POST", "/api/students".to_owned(), admit.clone()),
            ("PATCH", format!("/api/students/{pupil}"), json!({ "status": "Withdrawn" })),
            ("POST", format!("/api/students/{pupil}/payments"), pay.clone()),
            ("POST", "/api/guardians".to_owned(), json!({})),
            ("POST", "/api/teachers".to_owned(), json!({})),
            ("POST", "/api/timetable".to_owned(), json!({})),
            ("PUT", "/api/streams/g5-blue/class-teacher".to_owned(), json!({})),
            ("PUT", "/api/streams/g5-blue/subjects".to_owned(), json!({})),
        ] {
            assert_eq!(send(&s.app, method, &uri, cookie, body).await.0, 403, "{method} {uri}");
        }
    }
    assert_eq!(send(&s.app, "GET", "/api/school", "", Value::Null).await.0, 401);
    let librarian = sign_in(&s.app, &s.db, &format!("l{}@test.local", unique()), "Librarian").await;
    let seen = s.get(&librarian).await;
    assert_eq!(seen["guardians"], json!([]));
    assert_eq!(find(&seen["students"], "id", &pupil).unwrap()["healthNote"], "");
}

#[tokio::test]
async fn a_full_grade_needs_a_decision() {
    let s = school(MONDAY).await;
    sqlx::query("UPDATE streams SET capacity = 1 WHERE grade = 3").execute(&s.db).await.unwrap();
    let body = json!({ "name": "A", "gender": "M", "grade": 3, "passedInterview": true });
    for _ in 0..2 {
        send(&s.app, "POST", "/api/students", &s.admin, body.clone()).await;
    }
    assert_eq!(send(&s.app, "POST", "/api/students", &s.admin, body.clone()).await.0, 409);
    let mut forced = body;
    forced["forcedStream"] = json!("Yellow");
    let (status, placed, _) = send(&s.app, "POST", "/api/students", &s.admin, forced).await;
    assert_eq!((status, placed["stream"].as_str()), (201, Some("Yellow")));
}

#[tokio::test]
async fn a_class_teacher_follows_the_whole_class_and_leads_only_one() {
    let _turn = CLASS_TEACHER.lock().await;
    let s = school(MONDAY).await;
    // A teacher with no lessons at all, put in charge of the class.
    let n = unique();
    let email = format!("head{n}@test.local");
    let body = json!({ "name": "Class Head", "roleTitle": "Teacher", "staffNumber": format!("H{n}"), "email": email });
    let head = send(&s.app, "POST", "/api/teachers", &s.admin, body).await.1["id"].as_str().unwrap().to_owned();
    let cookie = sign_in(&s.app, &s.db, &email, "Teacher").await;
    let pupil = s.pupil().await;
    assert_eq!(s.get(&cookie).await["students"], json!([]));

    let lead = json!({ "teacherId": head });
    assert_eq!(send(&s.app, "PUT", "/api/streams/g5-blue/class-teacher", &s.admin, lead.clone()).await.0, 204);
    let seen = s.get(&cookie).await;
    assert_eq!(find(&seen["students"], "id", &pupil).unwrap()["disciplineNote"], "Good standing");
    let lesson = find(&seen["timetable"], "id", &s.lesson).unwrap();
    assert_eq!(lesson["teacherName"], "Science Teacher");
    assert!(find(&seen["classSubjects"], "subject", &s.subject).is_some());
    // Being in charge does not make another teacher's lesson theirs to register.
    assert_eq!(s.register(&cookie, &[&pupil]).await.0, 403);
    assert_eq!(send(&s.app, "PUT", "/api/streams/g5-yellow/class-teacher", &s.admin, lead).await.0, 409);
    let nobody = json!({ "teacherId": "" });
    assert_eq!(send(&s.app, "PUT", "/api/streams/g5-blue/class-teacher", &s.admin, nobody).await.0, 204);
    assert_eq!(s.get(&cookie).await["students"], json!([]));
}

#[tokio::test]
async fn a_lesson_follows_the_subject_teacher() {
    let s = school(MONDAY).await;
    let n = unique();
    let body = json!({ "name": "New Science", "roleTitle": "Teacher", "staffNumber": format!("N{n}") });
    let other = send(&s.app, "POST", "/api/teachers", &s.admin, body).await.1["id"].as_str().unwrap().to_owned();
    let subjects = "/api/streams/g5-blue/subjects";

    // Not removable while it has lessons, and matched whatever the capitals.
    let remove = json!({ "subject": s.subject, "teacherId": "" });
    assert_eq!(send(&s.app, "PUT", subjects, &s.admin, remove).await.0, 409);
    let swap = json!({ "subject": s.subject.to_uppercase(), "teacherId": other });
    assert_eq!(send(&s.app, "PUT", subjects, &s.admin, swap).await.0, 204);
    let seen = s.get(&s.admin).await;
    assert_eq!(find(&seen["timetable"], "id", &s.lesson).unwrap()["teacherId"], other.as_str());
    assert_eq!(find(&seen["classSubjects"], "subject", &s.subject).unwrap()["teacherId"], other.as_str());

    let unknown = json!({ "day": "Friday", "period": "08:00", "subject": format!("None {n}"), "grade": 5, "stream": "Blue" });
    assert_eq!(send(&s.app, "POST", "/api/timetable", &s.admin, unknown).await.0, 400);
}

#[tokio::test]
async fn register_notes_reach_the_class_teacher_and_nobody_outside_the_staff() {
    let _turn = CLASS_TEACHER.lock().await;
    let s = school(MONDAY).await;
    let n = unique();
    let email = format!("form{n}@test.local");
    let body = json!({ "name": "Form Teacher", "roleTitle": "Teacher", "staffNumber": format!("F{n}"), "email": email });
    let head = send(&s.app, "POST", "/api/teachers", &s.admin, body).await.1["id"].as_str().unwrap().to_owned();
    // Tests share the classes, so free this one before and after.
    let lead = "/api/streams/g5-blue/class-teacher";
    sqlx::query("UPDATE streams SET class_teacher_id = NULL WHERE id = 'g5-blue'").execute(&s.db).await.unwrap();
    assert_eq!(send(&s.app, "PUT", lead, &s.admin, json!({ "teacherId": head })).await.0, 204);
    let pupil = s.pupil().await;
    let phone = format!("+2547{:08}", n % 100_000_000);
    let parent = json!({ "name": "A Parent", "relationship": "Father", "phone": phone, "studentIds": [pupil] });
    assert_eq!(send(&s.app, "POST", "/api/guardians", &s.admin, parent).await.0, 201);

    let body = json!({ "lessonId": s.lesson, "present": [pupil], "late": [], "note": "Forgot homework." });
    let (status, made, _) = send(&s.app, "POST", "/api/registers", &s.teacher, body).await;
    assert_eq!(status, 201, "{made}");
    let id = made["id"].as_str().unwrap();

    let cookie = sign_in(&s.app, &s.db, &email, "Teacher").await;
    let seen = s.get(&cookie).await;
    assert_eq!(find(&seen["registerSubmissions"], "id", id).unwrap()["note"], "Forgot homework.");
    assert!(find(&seen["guardians"], "phone", &phone).is_some());
    let parent = sign_in(&s.app, &s.db, &phone, "Parent").await;
    assert!(!s.get(&parent).await.to_string().contains("Forgot homework."));

    // Once no longer in charge, another teacher's register is not theirs to see.
    assert_eq!(send(&s.app, "PUT", lead, &s.admin, json!({ "teacherId": "" })).await.0, 204);
    assert!(find(&s.get(&cookie).await["registerSubmissions"], "id", id).is_none());
}

#[tokio::test]
async fn a_teacher_marks_a_register_only_during_the_lesson() {
    let s = school(MONDAY).await;
    s.pupil().await;
    let (period,): (String,) =
        sqlx::query_as("SELECT period FROM timetable WHERE id::text = $1").bind(&s.lesson).fetch_one(&s.db).await.unwrap();
    let start = NaiveTime::parse_from_str(&period, "%H:%M").unwrap();
    let body = json!({ "lessonId": s.lesson, "present": [], "late": [] });
    // The same sessions, with the school's clock set elsewhere. Nothing is earlier than midnight.
    if period != "00:00" {
        let before = (start - TimeDelta::minutes(1)).format("%H:%M").to_string();
        let (early, _) = router_at(MONDAY, &before).await;
        assert_eq!(send(&early, "POST", "/api/registers", &s.teacher, body.clone()).await.0, 403);
    }
    // A lesson starting late at night ends after midnight, which this clock cannot show.
    let after = (start + TimeDelta::minutes(40) > start).then(|| (start + TimeDelta::minutes(40)).format("%H:%M").to_string());
    if let Some(after) = &after {
        let (ended, _) = router_at(MONDAY, after).await;
        assert_eq!(send(&ended, "POST", "/api/registers", &s.teacher, body.clone()).await.0, 403);
    }
    let (status, made, _) = send(&s.app, "POST", "/api/registers", &s.teacher, body).await;
    assert_eq!(status, 201);
    let uri = format!("/api/registers/{}", made["id"].as_str().unwrap());
    let edit = json!({ "marks": {}, "note": "Changed." });
    assert_eq!(send(&s.app, "PUT", &uri, &s.teacher, edit.clone()).await.0, 204);
    if let Some(after) = &after {
        let (ended, _) = router_at(MONDAY, after).await;
        assert_eq!(send(&ended, "PUT", &uri, &s.teacher, edit.clone()).await.0, 403);
        assert_eq!(send(&ended, "PUT", &uri, &s.admin, edit).await.0, 204);
    }
}
