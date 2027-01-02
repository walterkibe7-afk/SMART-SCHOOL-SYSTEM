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
    (router_with_db(date, time, db.clone()), db)
}

fn router_with_db(date: &str, time: &str, db: PgPool) -> Router {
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
    app(state)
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

/// Gives a class a subject, taught by nobody in particular.
async fn takes(db: &PgPool, grade: i32, stream: &str, subject: &str) {
    let (teacher,): (String,) = sqlx::query_as(
        "INSERT INTO teachers (staff_number, name, role_title) VALUES (gen_random_uuid()::text, 'Any', 'Teacher')
         RETURNING id::text",
    )
    .fetch_one(db)
    .await
    .unwrap();
    sqlx::query("INSERT INTO class_subjects (grade, stream, subject, teacher_id) VALUES ($1, $2, $3, $4::uuid)")
        .bind(grade)
        .bind(stream)
        .bind(subject)
        .bind(teacher)
        .execute(db)
        .await
        .unwrap();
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
    school_with_db(date, app, db).await
}

async fn isolated_school(date: &str) -> School {
    let url = std::env::var("TEST_DATABASE_URL").unwrap();
    let (_, shared) = router(date).await;
    let name = format!("school_{}", unique());
    sqlx::query(&format!("CREATE DATABASE {name}")).execute(&shared).await.unwrap();
    let db = PgPool::connect(&format!("{}/{name}", url.rsplit_once('/').unwrap().0)).await.unwrap();
    sqlx::migrate!().run(&db).await.unwrap();
    let app = router_with_db(date, "12:00", db.clone());
    school_with_db(date, app, db).await
}

async fn school_with_db(date: &str, app: Router, db: PgPool) -> School {
    let n = unique();
    let admin = sign_in(&app, &db, &format!("admin{n}@test.local"), "Admin").await;
    let email = format!("teacher{n}@test.local");
    let teacher = json!({ "name": "Science Teacher", "roleTitle": "Teacher", "staffNumber": format!("S{n}"),
        "email": email });
    let (status, body, _) = send(&app, "POST", "/api/teachers", &admin, teacher).await;
    assert_eq!(status, 201);
    let teacher_id = body["id"].as_str().unwrap().to_owned();

    let subject = format!("Science {n}");
    // A made-up subject keeps tests apart. It goes in directly, as the API only takes KICD's.
    sqlx::query("INSERT INTO class_subjects (grade, stream, subject, teacher_id) VALUES (5, 'Blue', $1, $2::uuid)")
        .bind(&subject)
        .bind(&teacher_id)
        .execute(&db)
        .await
        .unwrap();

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
    let app = router_with_db(date, &period, db.clone());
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
            ("POST", "/api/payments".to_owned(), pay.clone()),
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

/// A phone number nobody else has, as it is stored.
fn phone() -> String {
    format!("+254{:09}", unique() % 1_000_000_000)
}

async fn admission(s: &School, pupil: &str) -> String {
    sqlx::query_as::<_, (String,)>("SELECT admission_number FROM students WHERE id::text = $1")
        .bind(pupil).fetch_one(&s.db).await.unwrap().0
}

/// A signed-in parent of one child.
async fn parent_of(s: &School, child: &str) -> String {
    let phone = phone();
    let body = json!({ "name": "A Parent", "relationship": "Mother", "phone": phone, "studentIds": [child] });
    assert_eq!(send(&s.app, "POST", "/api/guardians", &s.admin, body).await.0, 201);
    sign_in(&s.app, &s.db, &phone, "Parent").await
}

#[tokio::test]
async fn a_parent_signs_up_and_sees_only_the_children_an_admin_confirms() {
    let s = school(MONDAY).await;
    let (mine, not_mine, unnamed) = (s.pupil().await, s.pupil().await, s.pupil().await);
    let phone = phone();
    let mut body = json!({ "role": "Parent", "username": phone, "name": "Jane", "password": PASSWORD,
        "relationship": "Mother", "admissionNumbers": [admission(&s, &mine).await.to_lowercase(), admission(&s, &not_mine).await, "MR-NOBODY"] });
    assert_eq!(send(&s.app, "POST", "/api/auth/signup", "", body.clone()).await.0, 202);
    // The answer is the same for a number that does not exist.
    let login = json!({ "username": phone, "password": PASSWORD });
    assert_eq!(send(&s.app, "POST", "/api/auth/login", "", login.clone()).await.0, 403);

    let users = send(&s.app, "GET", "/api/users", &s.admin, Value::Null).await.1;
    let row = find(&users["users"], "username", &phone).unwrap().clone();
    assert_eq!(row["role"], "Parent");
    let children = row["parentRequest"]["children"].as_array().unwrap();
    assert_eq!(children.len(), 3);
    assert!(children.iter().any(|c| c["admissionNumber"] == "MR-NOBODY" && c["id"].is_null()));

    let uri = format!("/api/users/{}", row["id"].as_str().unwrap());
    // Nobody confirmed, or only a child the parent never named: still waiting.
    for ids in [json!([]), json!([unnamed])] {
        let body = json!({ "approve": true, "studentIds": ids });
        assert_eq!(send(&s.app, "PATCH", &uri, &s.admin, body).await.0, 400);
    }
    assert_eq!(send(&s.app, "POST", "/api/auth/login", "", login.clone()).await.0, 403);
    let approve = json!({ "approve": true, "studentIds": [mine, unnamed] });
    assert_eq!(send(&s.app, "PATCH", &uri, &s.admin, approve).await.0, 200);

    let parent = send(&s.app, "POST", "/api/auth/login", "", login).await.2;
    let seen = s.get(&parent).await;
    assert_eq!(seen["students"].as_array().unwrap().len(), 1);
    assert_eq!(seen["students"][0]["id"], mine.as_str());

    body["admissionNumbers"] = json!([]);
    assert_eq!(send(&s.app, "POST", "/api/auth/signup", "", body.clone()).await.0, 400);
    body["admissionNumbers"] = json!(["MR-1"]);
    body["username"] = json!("jane@test.local");
    assert_eq!(send(&s.app, "POST", "/api/auth/signup", "", body).await.0, 400);
}

#[tokio::test]
async fn both_parents_share_one_account_and_a_child_never_has_two() {
    let _turn = CLASS_TEACHER.lock().await;
    let s = school(MONDAY).await;
    let (child, other) = (s.pupil().await, s.pupil().await);
    let (mother, father) = (phone(), phone());
    let request = |username: &str, second: Value, child: String| {
        json!({ "role": "Parent", "username": username, "name": "Jane", "password": PASSWORD,
            "relationship": "Mother", "admissionNumbers": [child], "secondParent": second })
    };
    let dad = |phone: &str| json!({ "name": "John", "phone": phone, "relationship": "Father" });
    let number = admission(&s, &child).await;
    let same = request(&mother, dad(&mother), number.clone());
    assert_eq!(send(&s.app, "POST", "/api/auth/signup", "", same).await.0, 400);
    let body = request(&mother, dad(&father), number.clone());
    assert_eq!(send(&s.app, "POST", "/api/auth/signup", "", body).await.0, 202);

    let account = |users: Value, username: &str| find(&users["users"], "username", username).cloned();
    let row = account(send(&s.app, "GET", "/api/users", &s.admin, Value::Null).await.1, &mother).unwrap();
    assert_eq!(row["secondParent"]["phone"], father.as_str());
    let family = format!("/api/users/{}", row["id"].as_str().unwrap());
    let approve = json!({ "approve": true, "studentIds": [child] });
    assert_eq!(send(&s.app, "PATCH", &family, &s.admin, approve.clone()).await.0, 200);

    // Either number, same password, same child.
    let login = |username: &str| json!({ "username": username, "password": PASSWORD });
    let (_, _, mum) = send(&s.app, "POST", "/api/auth/login", "", login(&mother)).await;
    let (status, me, dads) = send(&s.app, "POST", "/api/auth/login", "", login(&father)).await;
    assert_eq!((status, me["name"].as_str()), (200, Some("John")));
    for cookie in [&mum, &dads] {
        let seen = s.get(cookie).await;
        assert_eq!(seen["students"].as_array().unwrap().len(), 1);
        assert_eq!(seen["students"][0]["id"], child.as_str());
    }

    // A note says which parent wrote it, and both see it.
    let lead = json!({ "teacherId": s.teacher_id });
    assert_eq!(send(&s.app, "PUT", "/api/streams/g5-blue/class-teacher", &s.admin, lead).await.0, 204);
    let note = json!({ "studentId": child, "body": "From dad" });
    let (status, sent, _) = send(&s.app, "POST", "/api/parent-notes", &dads, note).await;
    assert_eq!(status, 201);
    let notes = s.get(&mum).await["parentNotes"].clone();
    assert_eq!(find(&notes, "id", sent["id"].as_str().unwrap()).unwrap()["guardianName"], "John");

    // The father's number cannot start another account.
    let again = request(&father, Value::Null, number.clone());
    assert_eq!(send(&s.app, "POST", "/api/auth/signup", "", again).await.0, 202);
    assert!(account(send(&s.app, "GET", "/api/users", &s.admin, Value::Null).await.1, &father).is_none());

    // Nor can another number get its own account for this child.
    let aunt = phone();
    assert_eq!(send(&s.app, "POST", "/api/auth/signup", "", request(&aunt, Value::Null, number)).await.0, 202);
    let row = account(send(&s.app, "GET", "/api/users", &s.admin, Value::Null).await.1, &aunt).unwrap();
    assert_eq!(row["parentRequest"]["children"][0]["hasFamilyAccount"], true);
    let uri = format!("/api/users/{}", row["id"].as_str().unwrap());
    assert_eq!(send(&s.app, "PATCH", &uri, &s.admin, approve).await.0, 409);
    assert_eq!(send(&s.app, "POST", "/api/auth/login", "", login(&aunt)).await.0, 403);
    let stranger = parent_of(&s, &other).await;
    let mine = s.get(&stranger).await["guardians"][0]["id"].clone();
    let link = json!({ "guardianIds": [mine] });
    let ids = s.get(&s.admin).await;
    let mut all = find(&ids["students"], "id", &child).unwrap()["guardianIds"].as_array().unwrap().clone();
    all.push(mine);
    let uri = format!("/api/students/{child}");
    assert_eq!(send(&s.app, "PATCH", &uri, &s.admin, json!({ "guardianIds": all })).await.0, 409);
    assert_eq!(send(&s.app, "PATCH", &uri, &stranger, link).await.0, 403);

    // Taking the father off ends his session at once and leaves the mother's alone.
    assert_eq!(send(&s.app, "PATCH", &family, &s.admin, json!({ "secondParent": null })).await.0, 200);
    assert_eq!(send(&s.app, "GET", "/api/school", &dads, Value::Null).await.0, 401);
    assert_eq!(send(&s.app, "POST", "/api/auth/login", "", login(&father)).await.0, 401);
    assert_eq!(s.get(&mum).await["students"].as_array().unwrap().len(), 1);
    // And back on, by an Admin.
    assert_eq!(send(&s.app, "PATCH", &family, &s.admin, json!({ "secondParent": dad(&father) })).await.0, 200);
    let dads = send(&s.app, "POST", "/api/auth/login", "", login(&father)).await.2;
    assert_eq!(s.get(&dads).await["students"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn a_parents_note_reaches_only_the_class_teacher() {
    let _turn = CLASS_TEACHER.lock().await;
    let s = school(MONDAY).await;
    let (child, other) = (s.pupil().await, s.pupil().await);
    let (parent, stranger) = (parent_of(&s, &child).await, parent_of(&s, &other).await);
    let note = json!({ "studentId": child, "body": "She has a clinic visit." });
    let lead = |id: &str| json!({ "teacherId": id });
    let uri = "/api/streams/g5-blue/class-teacher";
    assert_eq!(send(&s.app, "PUT", uri, &s.admin, lead("")).await.0, 204);
    assert_eq!(send(&s.app, "POST", "/api/parent-notes", &parent, note.clone()).await.0, 409);
    assert_eq!(send(&s.app, "PUT", uri, &s.admin, lead(&s.teacher_id)).await.0, 204);

    assert_eq!(send(&s.app, "POST", "/api/parent-notes", &stranger, note.clone()).await.0, 403);
    assert_eq!(send(&s.app, "POST", "/api/parent-notes", &s.teacher, note.clone()).await.0, 403);
    let (status, sent, _) = send(&s.app, "POST", "/api/parent-notes", &parent, note).await;
    assert_eq!(status, 201);
    let id = sent["id"].as_str().unwrap();

    let elsewhere = school(MONDAY).await;
    for cookie in [&s.admin, &stranger, &elsewhere.teacher] {
        assert!(!s.get(cookie).await.to_string().contains("clinic visit"));
    }
    assert!(find(&s.get(&s.teacher).await["parentNotes"], "id", id).unwrap()["readAt"].is_null());
    let read = format!("/api/parent-notes/{id}/read");
    assert_eq!(send(&s.app, "POST", &read, &elsewhere.teacher, Value::Null).await.0, 404);
    assert_eq!(send(&s.app, "POST", &read, &s.teacher, Value::Null).await.0, 204);
    assert!(!find(&s.get(&parent).await["parentNotes"], "id", id).unwrap()["readAt"].is_null());
    assert_eq!(send(&s.app, "PUT", uri, &s.admin, lead("")).await.0, 204);
}

#[tokio::test]
async fn a_parent_follows_only_their_own_child_on_the_bus() {
    let s = school(MONDAY).await;
    let (child, other) = (s.pupil().await, s.pupil().await);
    let parent = parent_of(&s, &child).await;
    let crew = sign_in(&s.app, &s.db, &format!("bus{}@test.local", unique()), "Transport officer").await;
    let route = json!({ "name": "Ridge", "stopNames": ["Gate"], "morningDeparture": "06:30", "eveningDeparture": "16:10", "termFeeKES": 100 });
    let route = send(&s.app, "POST", "/api/records/routes", &crew, route).await.1["id"].as_str().unwrap().to_owned();
    let bus = json!({ "regNumber": "KDA 1A", "model": "Isuzu", "capacity": 30, "driverName": "D", "driverPhone": "07",
        "insuranceExpiry": "2027-01-01", "inspectionExpiry": "2027-01-01", "routeId": route });
    let (status, bus, _) = send(&s.app, "POST", "/api/records/buses", &crew, bus).await;
    assert_eq!(status, 201);
    let bus = bus["id"].as_str().unwrap();
    assert_eq!(find(&s.get(&crew).await["routes"], "id", &route).unwrap()["assignedBusId"], bus);

    let evening = json!({ "busId": bus, "shift": "Evening" });
    assert_eq!(send(&s.app, "POST", "/api/trips", &crew, evening.clone()).await.0, 400);
    for pupil in [&child, &other] {
        let body = json!({ "transportRouteId": route });
        assert_eq!(send(&s.app, "PATCH", &format!("/api/students/{pupil}"), &s.admin, body).await.0, 204);
    }
    assert_eq!(send(&s.app, "POST", "/api/trips", &parent, evening.clone()).await.0, 403);
    let (status, trip, _) = send(&s.app, "POST", "/api/trips", &crew, evening.clone()).await;
    assert_eq!(status, 201);
    assert_eq!(send(&s.app, "POST", "/api/trips", &crew, evening).await.0, 409);
    let trip = format!("/api/trips/{}", trip["id"].as_str().unwrap());

    let mark = |status: &str| json!({ "status": status });
    let own = format!("{trip}/pupils/{child}");
    assert_eq!(send(&s.app, "PUT", &own, &parent, mark("On bus")).await.0, 403);
    assert_eq!(send(&s.app, "PUT", &own, &crew, mark("Dropped off")).await.0, 409);
    assert_eq!(send(&s.app, "PUT", &own, &crew, mark("On bus")).await.0, 204);
    let seen = s.get(&parent).await;
    assert_eq!(seen["trips"][0]["pupils"].as_array().unwrap().len(), 1);
    assert_eq!(seen["trips"][0]["pupils"][0]["status"], "On bus");
    assert_eq!(seen["buses"][0]["insuranceExpiry"], "");
    assert!(!seen.to_string().contains(&other));

    // A child cannot be left on the bus.
    assert_eq!(send(&s.app, "POST", &format!("{trip}/end"), &crew, json!({})).await.0, 409);
    assert_eq!(send(&s.app, "PUT", &own, &crew, mark("Dropped off")).await.0, 204);
    assert_eq!(send(&s.app, "POST", &format!("{trip}/end"), &crew, json!({})).await.0, 204);
    assert_eq!(send(&s.app, "PUT", &own, &crew, mark("On bus")).await.0, 409);
    let pupil = s.get(&parent).await["trips"][0]["pupils"][0].clone();
    assert!(!pupil["boardedAt"].is_null() && !pupil["droppedAt"].is_null());
}

#[tokio::test]
async fn a_driver_sees_and_runs_only_their_own_bus() {
    let s = school(MONDAY).await;
    let (child, other) = (s.pupil().await, s.pupil().await);
    let crew = sign_in(&s.app, &s.db, &format!("crew{}@test.local", unique()), "Transport officer").await;
    let mine = route_with_bus(&s, &crew, 5).await;
    let theirs = route_with_bus(&s, &crew, 5).await;
    for (pupil, route) in [(&child, &mine), (&other, &theirs)] {
        let body = json!({ "transportRouteId": route });
        assert_eq!(send(&s.app, "PATCH", &format!("/api/students/{pupil}"), &s.admin, body).await.0, 204);
    }
    let seen = s.get(&crew).await;
    let bus_of = |route: &str| find(&seen["routes"], "id", route).unwrap()["assignedBusId"].as_str().unwrap().to_owned();
    let (own, foreign) = (bus_of(&mine), bus_of(&theirs));
    let number = phone();
    // Written on the bus the way people type it.
    sqlx::query("UPDATE records SET data = data || jsonb_build_object('driverPhone', $2::text) WHERE id::text = $1")
        .bind(&own)
        .bind(format!("0{}", &number[4..]))
        .execute(&s.db)
        .await
        .unwrap();
    let driver = sign_in(&s.app, &s.db, &number, "Driver").await;

    let seen = s.get(&driver).await;
    assert_eq!(seen["buses"].as_array().unwrap().len(), 1);
    assert_eq!(seen["routes"].as_array().unwrap().len(), 1);
    assert_eq!(seen["students"].as_array().unwrap().len(), 1);
    assert_eq!(seen["students"][0]["id"], child.as_str());
    assert_eq!(seen["students"][0]["feeBalanceKES"], 0);
    assert_eq!(seen["guardians"], json!([]));

    let start = |bus: &str| json!({ "busId": bus, "shift": "Evening" });
    assert_eq!(send(&s.app, "POST", "/api/trips", &driver, start(&foreign)).await.0, 403);
    let other_trip = send(&s.app, "POST", "/api/trips", &crew, start(&foreign)).await.1;
    let other_trip = format!("/api/trips/{}", other_trip["id"].as_str().unwrap());
    let on = json!({ "status": "On bus" });
    assert_eq!(send(&s.app, "PUT", &format!("{other_trip}/pupils/{other}"), &driver, on.clone()).await.0, 403);
    assert_eq!(send(&s.app, "POST", &format!("{other_trip}/end"), &driver, json!({})).await.0, 403);
    let here = json!({ "lat": -1.29, "lng": 36.82 });
    assert_eq!(send(&s.app, "POST", &format!("{other_trip}/position"), &driver, here.clone()).await.0, 403);

    let (status, trip, _) = send(&s.app, "POST", "/api/trips", &driver, start(&own)).await;
    assert_eq!(status, 201);
    let trip = format!("/api/trips/{}", trip["id"].as_str().unwrap());
    assert_eq!(s.get(&driver).await["trips"].as_array().unwrap().len(), 1);
    assert_eq!(send(&s.app, "POST", &format!("{trip}/position"), &driver, here.clone()).await.0, 204);
    let stale = json!({ "status": "On bus", "expectedUpdatedAt": "2000-01-01T00:00:00Z" });
    assert_eq!(send(&s.app, "PUT", &format!("{trip}/pupils/{child}"), &driver, stale).await.0, 409);
    assert_eq!(send(&s.app, "PUT", &format!("{trip}/pupils/{child}"), &driver, on).await.0, 204);
    let off = json!({ "status": "Dropped off" });
    assert_eq!(send(&s.app, "PUT", &format!("{trip}/pupils/{child}"), &driver, off).await.0, 204);
    assert_eq!(send(&s.app, "POST", &format!("{trip}/end"), &driver, json!({})).await.0, 204);
    assert_eq!(send(&s.app, "POST", &format!("{trip}/position"), &driver, here).await.0, 409);
}

/// A route costing 9,000 a term, with a bus of so many seats.
async fn route_with_bus(s: &School, crew: &str, seats: i32) -> String {
    let route = json!({ "name": "Valley", "stopNames": ["Gate", "Clinic"], "morningDeparture": "06:30", "eveningDeparture": "16:10", "termFeeKES": 9000 });
    let route = send(&s.app, "POST", "/api/records/routes", crew, route).await.1["id"].as_str().unwrap().to_owned();
    let bus = json!({ "regNumber": "KDB 1B", "model": "Isuzu", "capacity": seats, "driverName": "D", "driverPhone": "07",
        "insuranceExpiry": "2027-01-01", "inspectionExpiry": "2027-01-01", "routeId": route });
    assert_eq!(send(&s.app, "POST", "/api/records/buses", crew, bus).await.0, 201);
    route
}

/// The route's stops, by name.
async fn stop_named(s: &School, cookie: &str, route: &str, name: &str) -> String {
    let all = s.get(cookie).await;
    let stops = find(&all["routes"], "id", route).unwrap()["stops"].clone();
    find(&stops, "name", name).unwrap()["id"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn a_family_asks_for_a_stop_together_and_is_charged_once() {
    let s = school(MONDAY).await;
    let (one, two, other) = (s.pupil().await, s.pupil().await, s.pupil().await);
    let phone = phone();
    let body = json!({ "name": "A Parent", "relationship": "Mother", "phone": phone, "studentIds": [one, two] });
    assert_eq!(send(&s.app, "POST", "/api/guardians", &s.admin, body).await.0, 201);
    let parent = sign_in(&s.app, &s.db, &phone, "Parent").await;
    let stranger = parent_of(&s, &other).await;
    let crew = sign_in(&s.app, &s.db, &format!("crew{}@test.local", unique()), "Transport officer").await;
    let small = route_with_bus(&s, &crew, 1).await;
    let route = route_with_bus(&s, &crew, 2).await;
    let (gate, clinic) = (stop_named(&s, &parent, &route, "Gate").await, stop_named(&s, &parent, &route, "Clinic").await);
    let elsewhere = stop_named(&s, &parent, &small, "Gate").await;
    let uri = "/api/transport-requests";
    let ask = async |cookie: &str, ids: Value, stop: &str, evening: Value| {
        let home = json!({ "lat": -1.29, "lng": 36.82, "landmark": "Green gate" });
        let body = json!({ "studentIds": ids, "stopId": stop, "eveningStopId": evening, "home": home });
        let (status, body, _) = send(&s.app, "POST", uri, cookie, body).await;
        (status, body["id"].as_str().unwrap_or("").to_owned())
    };
    let decide = async |id: &str, body: Value| send(&s.app, "POST", &format!("{uri}/{id}/decide"), &crew, body).await.0;
    let yes = json!({ "decision": "Approved" });
    let child = async |id: &str| find(&s.get(&s.admin).await["students"], "id", id).unwrap().clone();
    let before = child(&one).await["feeBalanceKES"].as_f64().unwrap();

    assert_eq!(ask(&stranger, json!([one]), &gate, Value::Null).await.0, 403);
    assert_eq!(ask(&parent, json!([one, other]), &gate, Value::Null).await.0, 403);
    assert_eq!(ask(&crew, json!([one]), &gate, Value::Null).await.0, 403);
    assert_eq!(ask(&parent, json!([]), &gate, Value::Null).await.0, 400);
    assert_eq!(ask(&parent, json!([one]), "nowhere", Value::Null).await.0, 400);
    assert_eq!(ask(&parent, json!([one]), &gate, json!(elsewhere)).await.0, 400);

    // The first request has to pin the home.
    let unpinned = json!({ "studentIds": [one], "stopId": gate });
    assert_eq!(send(&s.app, "POST", uri, &parent, unpinned).await.0, 400);

    // One seat is not enough for two, and neither child is left on the bus alone.
    let (status, id) = ask(&parent, json!([one, two]), &elsewhere, Value::Null).await;
    assert_eq!(status, 201);
    assert_eq!(ask(&parent, json!([two]), &gate, Value::Null).await.0, 409);
    assert_eq!(decide(&id, yes.clone()).await, 409);
    assert!(child(&one).await["transportRouteId"].is_null());
    for id in [&one, &two] {
        assert_eq!(child(id).await["home"]["landmark"], "Green gate");
    }
    let waiting = s.get(&crew).await["transportRequests"].clone();
    assert_eq!(find(&waiting, "id", &id).unwrap()["pickup"]["landmark"], "Green gate");
    let cancel = format!("{uri}/{id}/cancel");
    assert_eq!(send(&s.app, "POST", &cancel, &stranger, json!({})).await.0, 404);
    assert_eq!(send(&s.app, "POST", &cancel, &parent, json!({})).await.0, 204);

    let (_, id) = ask(&parent, json!([one, two]), &gate, json!(clinic)).await;
    assert_eq!(child(&one).await["feeBalanceKES"].as_f64(), Some(before));
    assert_eq!(s.get(&stranger).await["transportRequests"], json!([]));
    assert_eq!(decide(&id, json!({ "decision": "Declined" })).await, 400);
    assert_eq!(send(&s.app, "POST", &format!("{uri}/{id}/decide"), &parent, yes.clone()).await.0, 403);
    assert_eq!(decide(&id, yes.clone()).await, 204);
    assert_eq!(decide(&id, yes.clone()).await, 409);
    for id in [&one, &two] {
        let pupil = child(id).await;
        assert_eq!((&pupil["stopId"], &pupil["eveningStopId"]), (&json!(gate), &json!(clinic)));
        assert_eq!(pupil["transportFeeKES"].as_f64(), Some(9000.0));
    }

    // A rider's pick-up point is the school's to change.
    let again = json!({ "home": { "lat": -1.3, "lng": 36.7, "landmark": "Red gate" } });
    assert_eq!(send(&s.app, "POST", "/api/pickup-point", &parent, again.clone()).await.0, 409);
    assert_eq!(send(&s.app, "POST", "/api/pickup-point", &stranger, again.clone()).await.0, 409);
    // One put on the bus by the office, with no point yet, is pinned by their parent once.
    let moved = json!({ "transportRouteId": small });
    assert_eq!(send(&s.app, "PATCH", &format!("/api/students/{other}"), &s.admin, moved).await.0, 204);
    assert_eq!(send(&s.app, "POST", "/api/pickup-point", &crew, again.clone()).await.0, 403);
    assert_eq!(send(&s.app, "POST", "/api/pickup-point", &stranger, again.clone()).await.0, 204);
    assert_eq!(send(&s.app, "POST", "/api/pickup-point", &stranger, again).await.0, 409);
    assert_eq!(child(&other).await["home"]["landmark"], "Red gate");
    let off = json!({ "transportRouteId": null });
    assert_eq!(send(&s.app, "PATCH", &format!("/api/students/{other}"), &s.admin, off).await.0, 204);

    // Brothers and sisters cannot be split across routes, by the parent or by the office.
    assert_eq!(ask(&parent, json!([one]), &elsewhere, Value::Null).await.0, 409);
    let patch = async |body: Value| send(&s.app, "PATCH", &format!("/api/students/{one}"), &s.admin, body).await.0;
    let third = route_with_bus(&s, &crew, 5).await;
    assert_eq!(patch(json!({ "transportRouteId": third })).await, 409);
    assert_eq!(patch(json!({ "transportRouteId": third, "moveFamily": true })).await, 204);
    for id in [&one, &two] {
        assert_eq!(child(id).await["transportRouteId"], third.as_str());
    }
    assert_eq!(patch(json!({ "stopId": gate, "moveFamily": true })).await, 204);
    assert_eq!(child(&two).await["transportRouteId"], route.as_str());

    // An open trip follows a change of route, but nobody is taken off it while aboard.
    let bus = find(&s.get(&crew).await["routes"], "id", &route).unwrap()["assignedBusId"].clone();
    let body = json!({ "busId": bus, "shift": "Morning" });
    let trip = send(&s.app, "POST", "/api/trips", &crew, body).await.1["id"].as_str().unwrap().to_owned();
    let mark = format!("/api/trips/{trip}/pupils/{one}");
    assert_eq!(send(&s.app, "PUT", &mark, &crew, json!({ "status": "On bus" })).await.0, 204);
    let away = json!({ "transportRouteId": third, "moveFamily": true });
    assert_eq!(patch(away.clone()).await, 409);
    assert_eq!(send(&s.app, "PUT", &mark, &crew, json!({ "status": "Waiting" })).await.0, 204);
    assert_eq!(patch(away).await, 204);
    let trips = s.get(&crew).await["trips"].clone();
    assert_eq!(find(&trips, "id", &trip).unwrap()["pupils"], json!([]));
    // Coming back, they are on the open trip again, waiting to be picked up.
    assert_eq!(patch(json!({ "stopId": gate, "moveFamily": true })).await, 204);
    let trips = s.get(&crew).await["trips"].clone();
    let aboard = find(&trips, "id", &trip).unwrap()["pupils"].as_array().unwrap().clone();
    assert_eq!(aboard.len(), 2);
    assert!(aboard.iter().all(|p| p["status"] == "Waiting"));

    // Only the office moves a rider to another stop, which takes no seat and adds no charge.
    assert_eq!(ask(&parent, json!([one]), &clinic, Value::Null).await.0, 409);
    assert_eq!(send(&s.app, "PATCH", &format!("/api/students/{one}"), &s.admin, json!({ "stopId": clinic })).await.0, 204);
    let pupil = child(&one).await;
    assert_eq!((&pupil["stopId"], &pupil["eveningStopId"]), (&json!(clinic), &Value::Null));
    assert_eq!(pupil["feeBalanceKES"].as_f64(), Some(before + 9000.0));
    // The office is held to the seats too.
    let uri = format!("/api/students/{other}");
    assert_eq!(send(&s.app, "PATCH", &uri, &s.admin, json!({ "stopId": gate })).await.0, 409);
}

#[tokio::test]
async fn stops_are_kept_by_the_crew_and_a_private_one_reaches_only_its_family() {
    let s = school(MONDAY).await;
    let (child, other) = (s.pupil().await, s.pupil().await);
    let (parent, stranger) = (parent_of(&s, &child).await, parent_of(&s, &other).await);
    let crew = sign_in(&s.app, &s.db, &format!("crew{}@test.local", unique()), "Transport officer").await;
    let route = route_with_bus(&s, &crew, 5).await;
    let add = format!("/api/routes/{route}/stops");
    let gate = json!({ "name": "Purple gate", "lat": -1.25, "lng": 36.75, "private": true });
    assert_eq!(send(&s.app, "POST", &add, &parent, gate.clone()).await.0, 403);
    assert_eq!(send(&s.app, "POST", "/api/routes/nowhere/stops", &crew, gate.clone()).await.0, 404);
    assert_eq!(send(&s.app, "POST", &add, &crew, json!({ "name": "gate" })).await.0, 409);
    assert_eq!(send(&s.app, "POST", &add, &crew, json!({ "name": "London", "lat": 51.5, "lng": 0 })).await.0, 400);
    let (status, stop, _) = send(&s.app, "POST", &add, &crew, gate).await;
    assert_eq!(status, 201);
    let stop = stop["id"].as_str().unwrap().to_owned();
    let uri = format!("/api/stops/{stop}");

    // Nobody can ask for it, and once the office has put a child there only their parent learns of it.
    let ask = json!({ "studentIds": [other], "stopId": stop });
    assert_eq!(send(&s.app, "POST", "/api/transport-requests", &stranger, ask).await.0, 400);
    let body = json!({ "stopId": stop });
    assert_eq!(send(&s.app, "PATCH", &format!("/api/students/{child}"), &s.admin, body).await.0, 204);
    assert!(s.get(&parent).await.to_string().contains("Purple gate"));
    assert!(s.get(&crew).await.to_string().contains("Purple gate"));
    assert!(!s.get(&s.admin).await["auditLogs"].to_string().contains("Purple gate"));
    for cookie in [&stranger, &s.teacher] {
        let seen = s.get(cookie).await.to_string();
        assert!(!seen.contains("Purple gate") && !seen.contains(&stop));
    }

    // A stop in use stays. Leaving the route gives it up.
    assert_eq!(send(&s.app, "DELETE", &uri, &crew, Value::Null).await.0, 409);
    let moved = json!({ "name": "Blue gate", "lat": -1.26, "lng": 36.75, "private": true });
    assert_eq!(send(&s.app, "PUT", &uri, &crew, moved).await.0, 204);
    assert!(s.get(&parent).await.to_string().contains("Blue gate"));
    let off = json!({ "transportRouteId": null });
    assert_eq!(send(&s.app, "PATCH", &format!("/api/students/{child}"), &s.admin, off).await.0, 204);
    assert_eq!(send(&s.app, "DELETE", &uri, &parent, Value::Null).await.0, 403);
    assert_eq!(send(&s.app, "DELETE", &uri, &crew, Value::Null).await.0, 204);
    assert_eq!(send(&s.app, "DELETE", &uri, &crew, Value::Null).await.0, 404);
}

#[tokio::test]
async fn a_bus_is_followed_only_while_the_child_waits_or_rides() {
    let s = school(MONDAY).await;
    let (child, other) = (s.pupil().await, s.pupil().await);
    let (parent, stranger) = (parent_of(&s, &child).await, parent_of(&s, &other).await);
    let crew = sign_in(&s.app, &s.db, &format!("crew{}@test.local", unique()), "Transport officer").await;
    let route = route_with_bus(&s, &crew, 5).await;
    let body = json!({ "transportRouteId": route });
    assert_eq!(send(&s.app, "PATCH", &format!("/api/students/{child}"), &s.admin, body).await.0, 204);
    let bus = find(&s.get(&crew).await["routes"], "id", &route).unwrap()["assignedBusId"].clone();
    let trip = send(&s.app, "POST", "/api/trips", &crew, json!({ "busId": bus, "shift": "Evening" })).await.1;
    let id = trip["id"].as_str().unwrap().to_owned();
    let trip = format!("/api/trips/{id}");
    let follow = async |cookie: &str| {
        let (status, all, _) = send(&s.app, "GET", "/api/bus-positions", cookie, Value::Null).await;
        (status, all.as_array().and_then(|a| a.iter().find(|p| p["tripId"] == id.as_str()).cloned()))
    };
    let report = async |cookie: &str, lat: f64| {
        send(&s.app, "POST", &format!("{trip}/position"), cookie, json!({ "lat": lat, "lng": 36.8 })).await.0
    };

    assert_eq!(follow(&parent).await, (200, None));
    assert_eq!(report(&parent, -1.25).await, 403);
    assert_eq!(report(&crew, 51.0).await, 400);
    assert_eq!(report(&crew, -1.25).await, 204);
    assert_eq!(report(&crew, -1.26).await, 204);
    // The newest replaces the last, and the trail keeps one point in 30 seconds.
    let seen = follow(&parent).await.1.unwrap();
    assert_eq!(seen["lat"], -1.26);
    assert!(seen["secondsAgo"].as_i64().unwrap() < 30);
    let (trail,): (i64,) = sqlx::query_as("SELECT count(*) FROM bus_positions WHERE trip_id::text = $1")
        .bind(&id).fetch_one(&s.db).await.unwrap();
    assert_eq!(trail, 1);
    assert!(follow(&crew).await.1.is_some());
    assert_eq!(follow(&stranger).await, (200, None));
    assert_eq!(follow(&s.teacher).await.0, 403);

    // Once the child is home, their parent stops seeing the bus. The crew still does, until the trip ends.
    let own = format!("{trip}/pupils/{child}");
    assert_eq!(send(&s.app, "PUT", &own, &crew, json!({ "status": "On bus" })).await.0, 204);
    assert!(follow(&parent).await.1.is_some());
    assert_eq!(send(&s.app, "PUT", &own, &crew, json!({ "status": "Dropped off" })).await.0, 204);
    assert_eq!(follow(&parent).await, (200, None));
    assert!(follow(&crew).await.1.is_some());
    assert_eq!(send(&s.app, "POST", &format!("{trip}/end"), &crew, json!({})).await.0, 204);
    assert_eq!(follow(&crew).await.1, None);
    assert_eq!(report(&crew, -1.27).await, 409);
}

#[tokio::test]
async fn the_office_records_a_home_and_leaving_the_bus_keeps_the_charge() {
    let s = school(MONDAY).await;
    let n = unique();
    let registrar = sign_in(&s.app, &s.db, &format!("reg{n}@test.local"), "Registrar").await;
    let crew = sign_in(&s.app, &s.db, &format!("crew{n}@test.local"), "Transport officer").await;
    let bursar = sign_in(&s.app, &s.db, &format!("bur{n}@test.local"), "Bursar").await;
    let child = s.pupil().await;
    let uri = format!("/api/students/{child}");
    let patch = async |cookie: &str, body: Value| send(&s.app, "PATCH", &uri, cookie, body).await.0;
    let seen = async |cookie: &str| find(&s.get(cookie).await["students"], "id", &child).unwrap().clone();

    assert_eq!(patch(&registrar, json!({ "home": { "lat": -1.2, "lng": 36.7, "landmark": "" } })).await, 400);
    assert_eq!(patch(&registrar, json!({ "home": { "lat": -1.2, "lng": 36.7, "landmark": "Blue shop" } })).await, 204);
    assert_eq!(seen(&registrar).await["home"]["landmark"], "Blue shop");
    // The child does not ride, so the bus crew has no need of it.
    for cookie in [&crew, &bursar, &s.teacher] {
        assert!(seen(cookie).await["home"].is_null());
    }
    let route = route_with_bus(&s, &crew, 5).await;
    assert_eq!(patch(&registrar, json!({ "transportRouteId": "nowhere" })).await, 404);
    assert_eq!(patch(&registrar, json!({ "transportRouteId": route })).await, 204);
    // Now it is where the bus picks them up.
    assert_eq!(seen(&crew).await["home"]["landmark"], "Blue shop");
    assert!(seen(&bursar).await["home"].is_null());
    assert_eq!(seen(&crew).await["transportFeeKES"], 0);
    assert_eq!(seen(&bursar).await["transportFeeKES"].as_f64(), Some(9000.0));

    let undo = json!({ "removeTransportCharge": true });
    assert_eq!(patch(&s.admin, undo.clone()).await, 409);
    assert_eq!(patch(&registrar, json!({ "transportRouteId": null })).await, 204);
    assert_eq!(seen(&bursar).await["transportFeeKES"].as_f64(), Some(9000.0));
    assert_eq!(patch(&registrar, undo.clone()).await, 403);
    assert_eq!(patch(&s.admin, undo).await, 204);
    assert_eq!(seen(&bursar).await["transportFeeKES"].as_f64(), Some(0.0));
}

#[tokio::test]
async fn marks_come_from_the_subject_teacher_and_reach_the_childs_parent() {
    let s = school(MONDAY).await;
    let (child, other) = (s.pupil().await, s.pupil().await);
    let (parent, stranger) = (parent_of(&s, &child).await, parent_of(&s, &other).await);
    let cat = json!({ "name": "CAT 1", "kind": "CAT", "subject": s.subject, "grade": 5, "stream": "Blue",
        "date": MONDAY, "time": "00:00" });
    let elsewhere = school(MONDAY).await;
    assert_eq!(send(&s.app, "POST", "/api/exams", &elsewhere.teacher, cat.clone()).await.0, 403);
    assert_eq!(send(&s.app, "POST", "/api/exams", &parent, cat.clone()).await.0, 403);
    let (status, exam, _) = send(&s.app, "POST", "/api/exams", &s.teacher, cat.clone()).await;
    assert_eq!(status, 201);
    let marks = format!("/api/exams/{}/marks", exam["id"].as_str().unwrap());
    let score = |n: Value| json!({ "studentId": child, "score": n });
    assert_eq!(send(&s.app, "PUT", &marks, &elsewhere.teacher, score(json!(90))).await.0, 403);
    assert_eq!(send(&s.app, "PUT", &marks, &s.teacher, score(json!(101))).await.0, 400);
    assert_eq!(send(&s.app, "PUT", &marks, &s.teacher, score(json!(72.5))).await.0, 204);
    // Parents see nothing until the results are published.
    assert_eq!(s.get(&parent).await["examMarks"], json!([]));
    assert_eq!(s.get(&stranger).await["examMarks"], json!([]));
    // Once saved, a teacher can neither change nor clear it.
    assert_eq!(send(&s.app, "PUT", &marks, &s.teacher, score(json!(80))).await.0, 409);
    assert_eq!(send(&s.app, "PUT", &marks, &s.teacher, score(Value::Null)).await.0, 403);
    assert_eq!(send(&s.app, "PUT", &marks, &s.admin, score(json!(80))).await.0, 204);
    assert_eq!(send(&s.app, "PUT", &marks, &s.admin, score(Value::Null)).await.0, 204);
    assert_eq!(s.get(&parent).await["examMarks"], json!([]));

    // Absences are the supervisor's on the day. Afterwards the subject teacher may record them too.
    let absence = format!("/api/exams/{}/absences/{child}", exam["id"].as_str().unwrap());
    let away = json!({ "absent": true });
    assert_eq!(send(&s.app, "PUT", &absence, &s.teacher, away.clone()).await.0, 403);
    let (next_day, _) = router_at(TUESDAY, "12:00").await;
    assert_eq!(send(&next_day, "PUT", &absence, &elsewhere.teacher, away.clone()).await.0, 403);
    assert_eq!(send(&next_day, "PUT", &absence, &s.teacher, away).await.0, 204);

    let mut later = cat;
    later["date"] = json!(TUESDAY);
    let exam = send(&s.app, "POST", "/api/exams", &s.teacher, later).await.1;
    let marks = format!("/api/exams/{}/marks", exam["id"].as_str().unwrap());
    assert_eq!(send(&s.app, "PUT", &marks, &s.teacher, score(json!(50))).await.0, 400);
}

#[tokio::test]
async fn a_paper_is_supervised_marked_and_submitted() {
    let s = school(MONDAY).await;
    let child = s.pupil().await;
    let n = unique();
    // A second teacher, who supervises the paper but does not teach it.
    let email = format!("invigilator{n}@test.local");
    let body = json!({ "name": "Invigilator", "roleTitle": "Teacher", "staffNumber": format!("I{n}"), "email": email });
    let invigilator_id = send(&s.app, "POST", "/api/teachers", &s.admin, body).await.1["id"].as_str().unwrap().to_owned();
    let invigilator = sign_in(&s.app, &s.db, &email, "Teacher").await;
    let officer = sign_in(&s.app, &s.db, &format!("officer{n}@test.local"), "Exams officer").await;

    let exam = json!({ "name": format!("End of term {n}"), "kind": "Exam", "subject": s.subject, "grade": 5,
        "stream": "Blue", "date": "2026-12-21", "time": "00:00" });
    let id = send(&s.app, "POST", "/api/exams", &officer, exam.clone()).await.1["id"].as_str().unwrap().to_owned();
    // A class cannot sit two papers at once, whether one stream is chosen or the whole grade.
    assert_eq!(send(&s.app, "POST", "/api/exams", &officer, exam.clone()).await.0, 409);
    let mut whole = exam;
    whole["stream"] = json!("");
    assert_eq!(send(&s.app, "POST", "/api/exams", &officer, whole).await.0, 409);
    let paper = format!("/api/exams/{id}");
    let supervise = json!({ "teacherId": invigilator_id });
    assert_eq!(send(&s.app, "PUT", &format!("{paper}/supervisor"), &s.teacher, supervise.clone()).await.0, 403);
    assert_eq!(send(&s.app, "PUT", &format!("{paper}/supervisor"), &officer, supervise).await.0, 204);

    let absence = format!("{paper}/absences/{child}");
    let away = json!({ "absent": true });
    // The paper was days ago, so its subject teacher may record this as well as the supervisor.
    assert_eq!(send(&s.app, "PUT", &absence, &s.teacher, away.clone()).await.0, 204);
    assert_eq!(send(&s.app, "PUT", &absence, &invigilator, away).await.0, 204);
    let score = json!({ "studentId": child, "score": 60 });
    let marks = format!("{paper}/marks");
    assert_eq!(send(&s.app, "PUT", &marks, &invigilator, score.clone()).await.0, 403);
    assert_eq!(send(&s.app, "PUT", &marks, &s.teacher, score.clone()).await.0, 409);
    assert_eq!(send(&s.app, "PUT", &absence, &invigilator, json!({ "absent": false })).await.0, 403);
    assert_eq!(send(&s.app, "PUT", &absence, &officer, json!({ "absent": false })).await.0, 204);

    // Nothing is submitted while a pupil of the class has neither a mark nor an absence.
    let submit = format!("{paper}/submit");
    assert_eq!(send(&s.app, "POST", &submit, &s.teacher, json!({})).await.0, 409);
    let class: Vec<String> =
        sqlx::query_scalar("SELECT id::text FROM students WHERE grade = 5 AND stream = 'Blue' AND status = 'Active'")
            .fetch_all(&s.db)
            .await
            .unwrap();
    for pupil in &class {
        // Other tests may admit pupils meanwhile; the officer settles whoever is left below.
        let body = json!({ "studentId": pupil, "score": 60 });
        assert_eq!(send(&s.app, "PUT", &marks, &s.teacher, body).await.0, 204);
    }
    sqlx::query(
        "INSERT INTO exam_absences (exam_id, student_id, recorded_by) SELECT $1::text::uuid, s.id, 'test' FROM students s
         WHERE s.grade = 5 AND s.stream = 'Blue' AND NOT EXISTS (SELECT 1 FROM exam_marks m
             WHERE m.exam_id::text = $1 AND m.student_id = s.id)",
    )
    .bind(&id)
    .execute(&s.db)
    .await
    .unwrap();
    let (status, body, _) = send(&s.app, "POST", &submit, &s.teacher, json!({})).await;
    // A pupil admitted by another test in this instant would leave it incomplete.
    if status == 204 {
        assert_eq!(send(&s.app, "PUT", &marks, &s.teacher, score.clone()).await.0, 409);
        let reopen = format!("{paper}/reopen");
        assert_eq!(send(&s.app, "POST", &reopen, &s.teacher, json!({})).await.0, 403);
        assert_eq!(send(&s.app, "POST", &reopen, &officer, json!({})).await.0, 204);
        // Reopened or not, a saved mark is the exams office's to change.
        assert_eq!(send(&s.app, "PUT", &marks, &s.teacher, score.clone()).await.0, 409);
        assert_eq!(send(&s.app, "PUT", &marks, &officer, score).await.0, 204);
    } else {
        assert_eq!(status, 409, "{body}");
    }
}

/// Who is picked depends on every teacher, so this has a database of its own.
#[tokio::test]
async fn supervisors_come_from_the_department_and_never_from_leave() {
    let url = std::env::var("TEST_DATABASE_URL").unwrap();
    let (_, shared) = router(MONDAY).await;
    let name = format!("depts{}", unique());
    sqlx::query(&format!("CREATE DATABASE {name}")).execute(&shared).await.unwrap();
    let db = PgPool::connect(&format!("{}/{name}", url.rsplit_once('/').unwrap().0)).await.unwrap();
    sqlx::migrate!().run(&db).await.unwrap();
    let ping: Ping = Arc::new(|| -> Check { Box::pin(async { Ok(()) }) });
    let app = app(AppState {
        database: ping.clone(),
        cache: ping,
        logger: Arc::new(Logger::new(std::env::temp_dir().join("school-api-school-tests")).unwrap()),
        db: db.clone(),
        redis: redis::Client::open(std::env::var("TEST_REDIS_URL").unwrap()).unwrap(),
        secure_cookie: false,
        school_date: Some(NaiveDate::parse_from_str(MONDAY, "%Y-%m-%d").unwrap()),
        school_time: Some(NaiveTime::parse_from_str("09:00", "%H:%M").unwrap()),
    });
    let admin = sign_in(&app, &db, &format!("admin{}@test.local", unique()), "Admin").await;
    // The migrations may seed teachers; only the ones made here should be picked from.
    sqlx::query("DELETE FROM teachers").execute(&db).await.unwrap();

    // Amina has no department, Brian and Carol are in Languages; Brian teaches the class being examined.
    let mut ids = Vec::new();
    for (who, stream, subject) in [("Amina", "g4-blue", "Mathematics"), ("Brian", "g4-blue", "English"), ("Carol", "g4-yellow", "Kiswahili")] {
        let body = json!({ "name": who, "roleTitle": "Teacher", "staffNumber": who, "email": format!("{who}@test.local") });
        let (status, teacher, _) = send(&app, "POST", "/api/teachers", &admin, body).await;
        assert_eq!(status, 201, "{teacher}");
        let id = teacher["id"].as_str().unwrap().to_owned();
        let body = json!({ "subject": subject, "teacherId": id });
        assert_eq!(send(&app, "PUT", &format!("/api/streams/{stream}/subjects"), &admin, body).await.0, 204);
        ids.push(id);
    }
    // Departments made themselves as the subjects got teachers. One teacher can be in several.
    let placed: Vec<(String, String)> = sqlx::query_as(
        "SELECT s.subject, d.name FROM department_subjects s JOIN departments d ON d.id = s.department_id
         WHERE s.subject IN ('English', 'Kiswahili', 'Mathematics')",
    )
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(placed.len(), 3);
    for (subject, department) in placed {
        let expected = if subject == "Mathematics" { "Mathematics and Sciences" } else { "Languages" };
        assert_eq!(department, expected, "{subject}");
    }
    // A subject stays in one department, and a new one is placed by itself.
    let other = json!({ "name": "Other", "subjects": ["english"] });
    assert_eq!(send(&app, "POST", "/api/departments", &admin, other).await.0, 409);
    let music = json!({ "subject": "Music", "teacherId": ids[0] });
    assert_eq!(send(&app, "PUT", "/api/streams/g5-blue/subjects", &admin, music).await.0, 400);
    let music = json!({ "subject": "creative arts", "teacherId": ids[0] });
    assert_eq!(send(&app, "PUT", "/api/streams/g5-blue/subjects", &admin, music).await.0, 204);
    let (department,): (String,) = sqlx::query_as(
        "SELECT d.name FROM department_subjects s JOIN departments d ON d.id = s.department_id WHERE s.subject = 'Creative Arts'",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(department, "Humanities and Arts");

    let add = |date: &str| {
        let body = json!({ "name": format!("CAT {date}"), "kind": "CAT", "grades": [4],
            "papers": [{ "date": date, "time": "10:00", "subject": "English" }] });
        send(&app, "POST", "/api/exam-timetable", &admin, body)
    };
    let supervisor = |date: &str| {
        let db = db.clone();
        let date = date.to_owned();
        async move {
            let (name,): (String,) = sqlx::query_as(
                "SELECT t.name FROM exams e JOIN teachers t ON t.id = e.supervisor_id
                 WHERE e.stream = 'Blue' AND e.date = $1::text::date",
            )
            .bind(date)
            .fetch_one(&db)
            .await
            .unwrap();
            name
        }
    };
    // Carol is in the department. Brian is too, but teaches this class its English.
    assert_eq!(add(TUESDAY).await.0, 201);
    assert_eq!(supervisor(TUESDAY).await, "Carol");

    // Approving leave hands her paper to someone else, and she is not picked for those days.
    let leave = json!({ "teacherId": ids[2], "type": "Sick", "startDate": TUESDAY, "endDate": "2026-12-30", "reason": "Flu" });
    let request = send(&app, "POST", "/api/leave", &admin, leave).await.1["id"].as_str().unwrap().to_owned();
    let approve = json!({ "status": "Approved" });
    assert_eq!(send(&app, "PATCH", &format!("/api/leave/{request}"), &admin, approve).await.0, 204);
    assert_ne!(supervisor(TUESDAY).await, "Carol");
    assert_eq!(add("2026-12-30").await.0, 201);
    assert_ne!(supervisor("2026-12-30").await, "Carol");
    let (paper,): (String,) = sqlx::query_as("SELECT id::text FROM exams WHERE stream = 'Blue' AND date = '2026-12-30'")
        .fetch_one(&db)
        .await
        .unwrap();
    let choose = json!({ "teacherId": ids[2] });
    assert_eq!(send(&app, "PUT", &format!("/api/exams/{paper}/supervisor"), &admin, choose).await.0, 409);
}

/// Holidays and terms would stop other tests' exams, so this has a database of its own.
#[tokio::test]
async fn exams_keep_to_the_school_calendar() {
    let url = std::env::var("TEST_DATABASE_URL").unwrap();
    let (_, shared) = router(MONDAY).await;
    let name = format!("calendar{}", unique());
    sqlx::query(&format!("CREATE DATABASE {name}")).execute(&shared).await.unwrap();
    let db = PgPool::connect(&format!("{}/{name}", url.rsplit_once('/').unwrap().0)).await.unwrap();
    sqlx::migrate!().run(&db).await.unwrap();
    let ping: Ping = Arc::new(|| -> Check { Box::pin(async { Ok(()) }) });
    let app = app(AppState {
        database: ping.clone(),
        cache: ping,
        logger: Arc::new(Logger::new(std::env::temp_dir().join("school-api-school-tests")).unwrap()),
        db: db.clone(),
        redis: redis::Client::open(std::env::var("TEST_REDIS_URL").unwrap()).unwrap(),
        secure_cookie: false,
        school_date: Some(NaiveDate::parse_from_str(MONDAY, "%Y-%m-%d").unwrap()),
        school_time: Some(NaiveTime::parse_from_str("09:00", "%H:%M").unwrap()),
    });
    let admin = sign_in(&app, &db, &format!("admin{}@test.local", unique()), "Admin").await;
    let officer = sign_in(&app, &db, &format!("officer{}@test.local", unique()), "Exams officer").await;
    let entry = |kind: &str, title: &str, starts: &str, ends: &str| json!({ "kind": kind, "title": title, "starts": starts, "ends": ends });
    let add = |cookie: &str, body: Value| {
        let (app, cookie) = (app.clone(), cookie.to_owned());
        async move { send(&app, "POST", "/api/calendar", &cookie, body).await }
    };
    takes(&db, 4, "Blue", "English").await;
    let term = entry("Term", "Term 3", "2026-09-01", "2026-12-30");
    assert_eq!(add(&officer, term.clone()).await.0, 403);
    assert_eq!(add(&admin, term.clone()).await.0, 201);
    assert_eq!(add(&admin, term).await.0, 409);
    let (status, holiday, _) = add(&admin, entry("Holiday", "Mid-term break", TUESDAY, "")).await;
    assert_eq!(status, 201);

    let exam = |date: &str| json!({ "name": "CAT", "kind": "CAT", "subject": "English", "grade": 4, "stream": "Blue",
        "date": date, "time": "08:00" });
    assert_eq!(send(&app, "POST", "/api/exams", &officer, exam(TUESDAY)).await.0, 400);
    assert_eq!(send(&app, "POST", "/api/exams", &officer, exam("2026-12-31")).await.0, 400);
    let timetable = json!({ "name": "End of term", "kind": "Exam", "grades": [4],
        "papers": [{ "date": TUESDAY, "time": "10:00", "subject": "English" }] });
    assert_eq!(send(&app, "POST", "/api/exam-timetable", &officer, timetable).await.0, 400);
    // A year without term dates is not restricted.
    assert_eq!(send(&app, "POST", "/api/exams", &officer, exam("2027-03-01")).await.0, 201);

    let path = format!("/api/calendar/{}", holiday["id"].as_str().unwrap());
    assert_eq!(send(&app, "DELETE", &path, &officer, json!({})).await.0, 403);
    assert_eq!(send(&app, "DELETE", &path, &admin, json!({})).await.0, 204);
    assert_eq!(send(&app, "POST", "/api/exams", &officer, exam(TUESDAY)).await.0, 201);
}

/// A database of its own, so that pupils and timetables of other tests do not get in the way.
#[tokio::test]
async fn an_exam_timetable_covers_every_class_or_adds_nothing() {
    let url = std::env::var("TEST_DATABASE_URL").unwrap();
    let (_, shared) = router(MONDAY).await;
    let name = format!("exams{}", unique());
    sqlx::query(&format!("CREATE DATABASE {name}")).execute(&shared).await.unwrap();
    let db = PgPool::connect(&format!("{}/{name}", url.rsplit_once('/').unwrap().0)).await.unwrap();
    sqlx::migrate!().run(&db).await.unwrap();
    let ping: Ping = Arc::new(|| -> Check { Box::pin(async { Ok(()) }) });
    let state = AppState {
        database: ping.clone(),
        cache: ping,
        logger: Arc::new(Logger::new(std::env::temp_dir().join("school-api-school-tests")).unwrap()),
        db: db.clone(),
        redis: redis::Client::open(std::env::var("TEST_REDIS_URL").unwrap()).unwrap(),
        secure_cookie: false,
        school_date: Some(NaiveDate::parse_from_str(MONDAY, "%Y-%m-%d").unwrap()),
        school_time: Some(NaiveTime::parse_from_str("09:00", "%H:%M").unwrap()),
    };
    let app = app(state);
    let admin = sign_in(&app, &db, &format!("admin{}@test.local", unique()), "Admin").await;
    let body = |papers: Value| json!({ "name": "End of term", "kind": "Exam", "grades": [4, 5], "papers": papers });
    let paper = |date: &str, time: &str, subject: &str| json!({ "date": date, "time": time, "subject": subject });
    let add = |papers: Value| send(&app, "POST", "/api/exam-timetable", &admin, body(papers));
    for (grade, stream) in [(4, "Blue"), (4, "Yellow"), (5, "Blue"), (5, "Yellow")] {
        takes(&db, grade, stream, "English").await;
        takes(&db, grade, stream, "Kiswahili").await;
        takes(&db, grade, stream, "Pastoral Programme").await;
    }
    takes(&db, 4, "Blue", "Agriculture").await;
    // Nobody is examined in the Pastoral Programme, and a subject no class takes has no paper.
    for subject in ["Pastoral Programme", "French"] {
        assert_eq!(add(json!([paper(TUESDAY, "14:00", subject)])).await.0, 400, "{subject}");
    }

    let clash = json!([paper(TUESDAY, "08:00", "English"), paper(TUESDAY, "08:00", "Kiswahili")]);
    assert_eq!(add(clash).await.0, 409);
    assert_eq!(add(json!([paper("2026-12-21", "08:00", "English")])).await.0, 400);
    let (count,): (i64,) = sqlx::query_as("SELECT count(*) FROM exams").fetch_one(&db).await.unwrap();
    assert_eq!(count, 0);

    let good = json!([paper(TUESDAY, "08:00", "English"), paper(TUESDAY, "10:30", "Kiswahili")]);
    let (status, added, _) = add(good.clone()).await;
    assert_eq!((status, &added["added"]), (201, &json!(8)));
    assert_eq!(add(good).await.0, 409);
    // Only the classes that take a subject sit it.
    let (status, added, _) = add(json!([paper(TUESDAY, "14:00", "Agriculture")])).await;
    assert_eq!((status, &added["added"]), (201, &json!(1)));
    sqlx::query("DELETE FROM exams WHERE subject = 'Agriculture'").execute(&db).await.unwrap();

    // Results reach a parent only once submitted and published, with the class teacher's remark.
    let pupil = json!({ "name": "Pupil", "gender": "F", "grade": 4, "passedInterview": true });
    let child = send(&app, "POST", "/api/students", &admin, pupil).await.1["id"].as_str().unwrap().to_owned();
    let (stream,): (String,) =
        sqlx::query_as("SELECT stream FROM students WHERE id::text = $1").bind(&child).fetch_one(&db).await.unwrap();
    let number = phone();
    let guardian = json!({ "name": "A Parent", "relationship": "Mother", "phone": number, "studentIds": [child] });
    assert_eq!(send(&app, "POST", "/api/guardians", &admin, guardian).await.0, 201);
    let parent = sign_in(&app, &db, &number, "Parent").await;

    let paper = json!({ "name": "Mid term", "kind": "Exam", "subject": "English", "grade": 4, "stream": stream,
        "date": MONDAY, "time": "08:00" });
    let id = send(&app, "POST", "/api/exams", &admin, paper).await.1["id"].as_str().unwrap().to_owned();
    let get = || send(&app, "GET", "/api/school", &parent, Value::Null);
    let (year, term): (i32, String) = sqlx::query_as("SELECT year, term FROM current_term").fetch_one(&db).await.unwrap();
    let sitting = json!({ "name": "Mid term", "year": year, "term": term, "grade": 4, "stream": stream });
    let publish = || send(&app, "POST", "/api/results/publish", &admin, sitting.clone());

    let mark = json!({ "studentId": child, "score": 81 });
    assert_eq!(send(&app, "PUT", &format!("/api/exams/{id}/marks"), &admin, mark).await.0, 204);
    assert_eq!(publish().await.0, 409);
    assert_eq!(send(&app, "POST", &format!("/api/exams/{id}/submit"), &admin, json!({})).await.0, 204);
    // Submitted, but an exam also needs a remark, and nothing shows before publishing.
    assert_eq!(publish().await.0, 409);
    assert_eq!(get().await.1["examMarks"], json!([]));
    let remark = json!({ "year": year, "term": term, "body": "Good work." });
    let remarks = format!("/api/results/remarks/{child}");
    assert_eq!(send(&app, "PUT", &remarks, &parent, remark.clone()).await.0, 403);
    assert_eq!(send(&app, "PUT", &remarks, &admin, remark.clone()).await.0, 204);
    assert_eq!(publish().await.0, 204);
    let seen = get().await.1;
    assert_eq!(seen["examMarks"][0]["score"], json!(81.0));
    assert_eq!(seen["reportRemarks"][0]["body"], json!("Good work."));
    assert_eq!(send(&app, "PUT", &remarks, &admin, remark).await.0, 409);

    // Reopening a paper takes the results back.
    assert_eq!(send(&app, "POST", &format!("/api/exams/{id}/reopen"), &admin, json!({})).await.0, 204);
    let seen = get().await.1;
    assert_eq!((&seen["examMarks"], &seen["reportRemarks"]), (&json!([]), &json!([])));
}

/// Starting a term changes every pupil, so this test has a database of its own.
#[tokio::test]
async fn fees_and_the_term_are_changed_by_an_admin_and_debts_carry_over() {
    let url = std::env::var("TEST_DATABASE_URL").unwrap();
    let (_, shared) = router(MONDAY).await;
    let name = format!("term_{}", unique());
    sqlx::query(&format!("CREATE DATABASE {name}")).execute(&shared).await.unwrap();
    let db = PgPool::connect(&format!("{}/{name}", url.rsplit_once('/').unwrap().0)).await.unwrap();
    sqlx::migrate!().run(&db).await.unwrap();
    let state = AppState {
        database: Arc::new(|| -> Check { Box::pin(async { Ok(()) }) }),
        cache: Arc::new(|| -> Check { Box::pin(async { Ok(()) }) }),
        logger: Arc::new(Logger::new(std::env::temp_dir().join("school-api-term-test")).unwrap()),
        db: db.clone(),
        redis: redis::Client::open(std::env::var("TEST_REDIS_URL").unwrap()).unwrap(),
        secure_cookie: false,
        school_date: Some(NaiveDate::parse_from_str(MONDAY, "%Y-%m-%d").unwrap()),
        school_time: None,
    };
    let app = app(state);
    let n = unique();
    let admin = sign_in(&app, &db, &format!("a{n}@test.local"), "Admin").await;
    let bursar = sign_in(&app, &db, &format!("b{n}@test.local"), "Bursar").await;
    let admit = |name: &str| json!({ "name": name, "gender": "F", "grade": 1, "passedInterview": true });
    let mut pupils = Vec::new();
    for name in ["Owes", "Overpaid"] {
        pupils.push(send(&app, "POST", "/api/students", &admin, admit(name)).await.1);
    }
    for (pupil, amount) in pupils.iter().zip([30_000, 40_000]) {
        let pay = json!({ "receiptCode": format!("T{amount}"), "accountNumber": pupil["admissionNumber"], "amountKES": amount, "method": "Cash" });
        assert_eq!(send(&app, "POST", "/api/payments", &bursar, pay).await.0, 201);
    }
    let row = |all: &Value, i: usize| find(&all["students"], "id", pupils[i]["id"].as_str().unwrap()).unwrap().clone();
    let read = async || send(&app, "GET", "/api/school", &admin, Value::Null).await.1;
    let all = read().await;
    assert_eq!((all["year"].as_i64(), all["term"].as_str()), (Some(2026), Some("Term 3")));
    // The same amounts as before they moved to the database.
    let totals: Vec<f64> = all["feeStructures"].as_array().unwrap().iter()
        .map(|f| ["tuitionKES", "mealsKES", "activityKES", "booksLevyKES"].iter().map(|k| f[k].as_f64().unwrap()).sum())
        .collect();
    assert_eq!(totals, [36_000.0, 36_000.0, 39_000.0, 42_000.0, 45_000.0, 48_000.0]);
    assert_eq!(row(&all, 0)["feeBalanceKES"].as_f64(), Some(6_000.0));

    // A new fee leaves pupils already charged alone, unless told otherwise.
    let mut fee = json!({ "tuitionKES": 27_000, "mealsKES": 6_500, "activityKES": 2_500, "booksLevyKES": 2_000 });
    assert_eq!(send(&app, "PUT", "/api/fees/1", &bursar, fee.clone()).await.0, 403);
    assert_eq!(send(&app, "PUT", "/api/fees/9", &admin, fee.clone()).await.0, 404);
    assert_eq!(send(&app, "PUT", "/api/fees/1", &admin, fee.clone()).await.0, 204);
    assert_eq!(row(&read().await, 0)["termFeeKES"].as_f64(), Some(36_000.0));
    let newer = send(&app, "POST", "/api/students", &admin, admit("Newer")).await.1;
    assert_eq!(find(&read().await["students"], "id", newer["id"].as_str().unwrap()).unwrap()["termFeeKES"].as_f64(), Some(38_000.0));
    fee["applyNow"] = json!(true);
    assert_eq!(send(&app, "PUT", "/api/fees/1", &admin, fee.clone()).await.0, 204);
    assert_eq!(row(&read().await, 0)["feeBalanceKES"].as_f64(), Some(8_000.0));
    fee["mealsKES"] = json!(-1);
    assert_eq!(send(&app, "PUT", "/api/fees/1", &admin, fee).await.0, 400);

    // Transport is carried over with the rest. A rider is charged again, and a pupil who left is not.
    let route = json!({ "name": "R", "stopNames": [], "morningDeparture": "06:30", "eveningDeparture": "16:10", "termFeeKES": 5000 });
    let route = send(&app, "POST", "/api/records/routes", &admin, route).await.1["id"].as_str().unwrap().to_owned();
    for pupil in &pupils {
        let uri = format!("/api/students/{}", pupil["id"].as_str().unwrap());
        assert_eq!(send(&app, "PATCH", &uri, &admin, json!({ "transportRouteId": route })).await.0, 204);
    }
    let left = format!("/api/students/{}", pupils[1]["id"].as_str().unwrap());
    assert_eq!(send(&app, "PATCH", &left, &admin, json!({ "transportRouteId": null })).await.0, 204);

    let next = json!({ "year": 2027, "term": "Term 1" });
    assert_eq!(send(&app, "POST", "/api/term", &bursar, next.clone()).await.0, 403);
    assert_eq!(send(&app, "POST", "/api/term", &admin, next.clone()).await.0, 204);
    assert_eq!(send(&app, "POST", "/api/term", &admin, next).await.0, 409);
    let all = read().await;
    assert_eq!((all["year"].as_i64(), all["term"].as_str()), (Some(2027), Some("Term 1")));
    let numbers = |i: usize| ["broughtForwardKES", "feePaidKES", "feeBalanceKES"].map(|k| row(&all, i)[k].as_f64().unwrap());
    assert_eq!(numbers(0), [13_000.0, 0.0, 56_000.0]);
    assert_eq!(numbers(1), [3_000.0, 0.0, 41_000.0]);
}

#[tokio::test]
async fn a_payment_counts_once_and_shows_to_the_parent() {
    let s = school(MONDAY).await;
    let child = s.pupil().await;
    let number = admission(&s, &child).await;
    let parent = parent_of(&s, &child).await;
    let bursar = sign_in(&s.app, &s.db, &format!("b{}@test.local", unique()), "Bursar").await;
    let pay = |receipt: &str, account: &str| json!({ "receiptCode": receipt, "accountNumber": account,
        "amountKES": 5000, "payerName": "Uncle", "method": "M-Pesa Paybill" });
    let (one, two) = (format!("R{}", unique()), format!("R{}", unique()));
    assert_eq!(send(&s.app, "POST", "/api/payments", &bursar, pay(&one, &number)).await.0, 201);
    assert_eq!(send(&s.app, "POST", "/api/payments", &bursar, pay(&one, &number)).await.0, 409);
    let (_, unmatched, _) = send(&s.app, "POST", "/api/payments", &bursar, pay(&two, "WRONG")).await;
    assert_eq!(unmatched["matched"], false);
    let seen = s.get(&parent).await;
    assert_eq!((&seen["students"][0]["feePaidKES"], seen["payments"].as_array().unwrap().len()), (&json!(5000.0), 1));
    assert_eq!(seen["payments"][0]["payerName"], "");

    let uri = format!("/api/payments/{}", unmatched["id"].as_str().unwrap());
    let to = json!({ "admissionNumber": number });
    assert_eq!(send(&s.app, "PATCH", &uri, &bursar, to.clone()).await.0, 204);
    assert_eq!(send(&s.app, "PATCH", &uri, &bursar, to).await.0, 409);
    assert_eq!(s.get(&parent).await["students"][0]["feePaidKES"], json!(10000.0));
}

#[tokio::test]
async fn lists_are_kept_by_their_own_staff_and_stock_never_goes_below_zero() {
    let s = school(MONDAY).await;
    let child = s.pupil().await;
    let number = admission(&s, &child).await;
    let store = sign_in(&s.app, &s.db, &format!("st{}@test.local", unique()), "Store keeper").await;
    let librarian = sign_in(&s.app, &s.db, &format!("li{}@test.local", unique()), "Librarian").await;
    let bursar = sign_in(&s.app, &s.db, &format!("bu{}@test.local", unique()), "Bursar").await;
    let title = format!("Book {}", unique());
    let book = json!({ "title": title, "subject": "English", "grade": 5, "totalCopies": 1, "secret": "x" });
    assert_eq!(send(&s.app, "POST", "/api/records/textbooks", &librarian, book.clone()).await.0, 403);
    assert_eq!(send(&s.app, "POST", "/api/records/nothing", &s.admin, book.clone()).await.0, 404);
    let (status, body, _) = send(&s.app, "POST", "/api/records/textbooks", &store, book).await;
    assert_eq!(status, 201);
    let id = body["id"].as_str().unwrap().to_owned();
    let to = json!({ "admissionNumber": number });
    let issue = format!("/api/records/textbooks/{id}/issue");
    let (status, issued, _) = send(&s.app, "POST", &issue, &store, to.clone()).await;
    assert_eq!(status, 201);
    assert_eq!(send(&s.app, "POST", &issue, &store, to).await.0, 409);
    let back = format!("/api/records/textbookIssues/{}", issued["id"].as_str().unwrap());
    assert_eq!(send(&s.app, "PATCH", &back, &store, json!({})).await.0, 204);
    assert_eq!(send(&s.app, "PATCH", &back, &store, json!({})).await.0, 409);
    let seen = s.get(&store).await;
    let book = find(&seen["textbooks"], "id", &id).unwrap();
    assert_eq!(book["issuedCopies"].as_f64(), Some(0.0));
    assert!(book.get("secret").is_none());
    assert_eq!(s.get(&librarian).await["textbooks"], json!([]));

    // Spending over the limit waits for an Admin, whoever asks for it.
    let spend = json!({ "title": title, "vendor": "V", "amountKES": 60000, "category": "Kitchen", "status": "Approved" });
    let id = send(&s.app, "POST", "/api/records/expenses", &bursar, spend).await.1["id"].as_str().unwrap().to_owned();
    assert_eq!(find(&s.get(&bursar).await["expenses"], "id", &id).unwrap()["status"], "Pending approval");
    let uri = format!("/api/records/expenses/{id}");
    let decide = json!({ "decision": "Approved" });
    assert_eq!(send(&s.app, "PATCH", &uri, &bursar, decide.clone()).await.0, 403);
    assert_eq!(send(&s.app, "PATCH", &uri, &s.admin, decide).await.0, 204);

    let kitchen = sign_in(&s.app, &s.db, &format!("ki{}@test.local", unique()), "Kitchen manager").await;
    for tea in ["Tea", "Porridge"] {
        let menu = json!({ "day": "Friday", "breakTea": tea, "lunchMain": "Rice" });
        assert_eq!(send(&s.app, "POST", "/api/records/weeklyMenu", &kitchen, menu).await.0, 201);
    }
    let menu = s.get(&kitchen).await["weeklyMenu"].clone();
    assert_eq!((menu.as_array().unwrap().len(), &menu[0]["breakTea"]), (1, &json!("Porridge")));
}

#[tokio::test]
async fn register_update_rejects_stale_server_timestamp_and_allows_force() {
    let s = school(MONDAY).await;
    let pupil = s.pupil().await;
    let (status, made) = s.register(&s.teacher, &[&pupil]).await;
    assert_eq!(status, 201);
    let reg_id = made["id"].as_str().unwrap();
    let uri = format!("/api/registers/{reg_id}");

    let initial_ts = find(&s.get(&s.teacher).await["registerSubmissions"], "id", reg_id).unwrap()["updatedAt"]
        .as_str()
        .unwrap()
        .to_owned();

    // Admin updates the register first, advancing updatedAt on the server.
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    let admin_edit = json!({ "marks": { &pupil: "Late" }, "note": "Admin note", "expectedUpdatedAt": initial_ts });
    assert_eq!(send(&s.app, "PUT", &uri, &s.admin, admin_edit).await.0, 204);

    // Offline teacher syncs with stale expectedUpdatedAt -> 409 Conflict.
    let stale_edit = json!({ "marks": { &pupil: "Absent" }, "note": "Offline note", "expectedUpdatedAt": initial_ts });
    assert_eq!(send(&s.app, "PUT", &uri, &s.teacher, stale_edit).await.0, 409);

    // Force overwrite (omitting expectedUpdatedAt) succeeds -> 204 No Content.
    let force_edit = json!({ "marks": { &pupil: "Present" }, "note": "Resolved note" });
    assert_eq!(send(&s.app, "PUT", &uri, &s.teacher, force_edit).await.0, 204);
}

#[tokio::test]
async fn trip_boarding_mark_rejects_stale_server_timestamp_and_allows_force() {
    let s = school(MONDAY).await;
    let crew = sign_in(&s.app, &s.db, &format!("tr{}@test.local", unique()), "Transport officer").await;
    let route = route_with_bus(&s, &crew, 20).await;
    let stop = stop_named(&s, &crew, &route, "Gate").await;
    let child = s.pupil().await;
    assert_eq!(
        send(&s.app, "PATCH", &format!("/api/students/{child}"), &s.admin, json!({ "stopId": stop })).await.0,
        204
    );

    let bus = find(&s.get(&crew).await["buses"], "routeId", &route).unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let (status, trip, _) = send(&s.app, "POST", "/api/trips", &crew, json!({ "busId": bus, "shift": "Morning" })).await;
    assert_eq!(status, 201);
    let trip_id = trip["id"].as_str().unwrap();

    let ts0 = find(&s.get(&crew).await["trips"], "id", trip_id).unwrap()["pupils"][0]["updatedAt"]
        .as_str()
        .unwrap()
        .to_owned();

    let mark_uri = format!("/api/trips/{trip_id}/pupils/{child}");
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    assert_eq!(
        send(&s.app, "PUT", &mark_uri, &crew, json!({ "status": "On bus", "expectedUpdatedAt": ts0 })).await.0,
        204
    );

    // Stale offline mark with ts0 -> 409 Conflict.
    assert_eq!(
        send(&s.app, "PUT", &mark_uri, &crew, json!({ "status": "Not riding", "expectedUpdatedAt": ts0 })).await.0,
        409
    );

    // Force overwrite without expectedUpdatedAt succeeds -> 204 No Content.
    assert_eq!(
        send(&s.app, "PUT", &mark_uri, &crew, json!({ "status": "Dropped off" })).await.0,
        204
    );
}

#[tokio::test]
async fn votehead_allocation_penalties_and_bf_credit_flow() {
    // Collection totals include every pupil's payments.
    let s = isolated_school(MONDAY).await;
    let child = s.pupil().await;
    let adm = admission(&s, &child).await;
    let bursar = sign_in(&s.app, &s.db, &format!("bu{}@test.local", unique()), "Bursar").await;
    let kitchen = sign_in(&s.app, &s.db, &format!("ki{}@test.local", unique()), "Kitchen manager").await;
    let teacher = sign_in(&s.app, &s.db, &format!("te{}@test.local", unique()), "Teacher").await;

    // Set Grade 1 voteheads including Exam & Development, applied immediately.
    assert_eq!(
        send(
            &s.app,
            "PUT",
            "/api/fees/1",
            &s.admin,
            json!({
                "tuitionKES": 25000, "mealsKES": 6500, "activityKES": 2500,
                "booksLevyKES": 2000, "examKES": 1000, "developmentKES": 1500,
                "applyNow": true
            })
        )
        .await
        .0,
        204
    );

    // Apply reasoned penalty (requires Bursar/Admin and non-empty reason).
    assert_eq!(
        send(&s.app, "POST", "/api/penalties", &teacher, json!({ "studentId": child, "category": "Late Fee", "amountKES": 500, "reason": "Late" })).await.0,
        403
    );
    assert_eq!(
        send(&s.app, "POST", "/api/penalties", &bursar, json!({ "studentId": child, "category": "Lost Library Book", "amountKES": 500, "reason": "" })).await.0,
        400
    );
    assert_eq!(
        send(&s.app, "POST", "/api/penalties", &bursar, json!({ "studentId": child, "category": "Lost Library Book", "amountKES": 500, "reason": "Lost Oxford Atlas" })).await.0,
        201
    );

    // Set explicit Brought-Forward balance (KES 1,000).
    assert_eq!(
        send(&s.app, "POST", "/api/fees/brought-forward", &bursar, json!({ "studentId": child, "mode": "set", "amountKES": 1000, "reason": "Opening B/F" })).await.0,
        204
    );

    // Record KES 8,000 payment: priority order is Brought Forward (1000) -> Penalty (500) -> Lunch/Kitchen (6500).
    let (status, pay_res, _) = send(
        &s.app,
        "POST",
        "/api/payments",
        &bursar,
        json!({ "receiptCode": format!("VH{}", unique()), "accountNumber": adm, "amountKES": 8000, "method": "M-Pesa Paybill" }),
    )
    .await;
    assert_eq!(status, 201);
    let pay_id = pay_res["id"].as_str().unwrap().to_owned();

    let bursar_view = s.get(&bursar).await;
    let payment = find(&bursar_view["payments"], "id", &pay_id).unwrap();
    let allocs = payment["allocations"].as_array().unwrap();
    let alloc_for = |vh: &str| {
        allocs.iter().find(|a| a["votehead"] == vh).and_then(|a| a["amountKES"].as_f64()).unwrap_or(0.0)
    };
    assert_eq!(alloc_for("Brought Forward"), 1000.0);
    assert_eq!(alloc_for("Penalty"), 500.0);
    assert_eq!(alloc_for("Lunch/Kitchen"), 6500.0);
    assert_eq!(alloc_for("Tuition"), 0.0);

    // Kitchen manager sees Lunch/Kitchen votehead collection without seeing individual student balances.
    let kitchen_view = s.get(&kitchen).await;
    let lunch = find(&kitchen_view["voteheadCollections"], "votehead", "Lunch/Kitchen").unwrap();
    assert_eq!(lunch["collectedKES"].as_f64(), Some(6500.0));
    assert_eq!(kitchen_view["students"][0]["feeBalanceKES"], 0);

    // Audit trail records the penalty and B/F adjustment.
    let admin_view = s.get(&s.admin).await;
    assert!(admin_view["auditLogs"].as_array().unwrap().iter().any(|l| l["action"] == "Fee Penalty Applied"));
    assert!(admin_view["auditLogs"].as_array().unwrap().iter().any(|l| l["action"] == "Brought Forward Updated"));
}

#[tokio::test]
async fn bulk_class_promotion_and_graduation_preserve_historical_ledgers() {
    // Term rollover and bulk promotion affect every pupil, so use a separate database.
    let s = isolated_school(MONDAY).await;
    let (_, g1_res, _) = send(
        &s.app,
        "POST",
        "/api/students",
        &s.admin,
        json!({ "name": "Grade One Pupil", "gender": "M", "grade": 1, "passedInterview": true }),
    )
    .await;
    let g1 = g1_res["id"].as_str().unwrap().to_owned();
    let (_, g6_res, _) = send(
        &s.app,
        "POST",
        "/api/students",
        &s.admin,
        json!({ "name": "Grade Six Pupil", "gender": "F", "grade": 6, "passedInterview": true }),
    )
    .await;
    let g6 = g6_res["id"].as_str().unwrap().to_owned();

    // Start next term so historical ledger snapshot is recorded for the closing term.
    assert_eq!(send(&s.app, "POST", "/api/term", &s.admin, json!({ "year": 2027, "term": "Term 1" })).await.0, 204);

    // Promote Grade 1 -> Grade 2 keeping stream.
    let (status, res1, _) = send(
        &s.app,
        "POST",
        "/api/students/promote",
        &s.admin,
        json!({ "fromGrade": 1, "toGrade": 2 }),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(res1["promoted"], 1);
    assert_eq!(res1["graduated"], false);

    // Graduate Grade 6 -> Graduated/Alumni.
    let (status, res6, _) = send(
        &s.app,
        "POST",
        "/api/students/promote",
        &s.admin,
        json!({ "fromGrade": 6, "graduate": true }),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(res6["promoted"], 1);
    assert_eq!(res6["graduated"], true);

    let view = s.get(&s.admin).await;
    assert_eq!(find(&view["students"], "id", &g1).unwrap()["grade"], 2);
    assert_eq!(find(&view["students"], "id", &g6).unwrap()["status"], "Graduated");
    // Historical ledger snapshots are preserved for both students.
    assert!(view["feeLedgerSnapshots"].as_array().unwrap().iter().any(|l| l["studentId"] == g1));
    assert!(view["feeLedgerSnapshots"].as_array().unwrap().iter().any(|l| l["studentId"] == g6));
}

#[tokio::test]
async fn student_enrichment_health_discipline_cocurricular_kemis_boarding() {
    let s = school(MONDAY).await;
    let registrar = sign_in(&s.app, &s.db, &format!("reg-{}@test", unique()), "Registrar").await;
    let student = s.admit(4).await;
    let (status, guardian, _) = send(
        &s.app,
        "POST",
        "/api/guardians",
        &s.admin,
        json!({
            "name": "Wanjiku Parent",
            "relationship": "Mother",
            "phone": "+254711000999",
            "studentIds": [&student]
        }),
    )
    .await;
    assert_eq!(status, 201);
    let _guardian_id = guardian["id"].as_str().unwrap();
    let parent_cookie = sign_in(&s.app, &s.db, "+254711000999", "Parent").await;
    let bursar_cookie = sign_in(&s.app, &s.db, &format!("bursar-{}@test", unique()), "Bursar").await;

    // 1. Health & Medical Record
    let (st, _, _) = send(
        &s.app,
        "PUT",
        &format!("/api/students/{student}/health"),
        &registrar,
        json!({
            "bloodGroup": "O+",
            "allergies": "Peanuts",
            "chronicConditions": "Asthma",
            "medicalNotes": "Carry inhaler during exams",
            "lastCheckupDate": "2026-12-01",
            "nhifNumber": "SHIF-889900"
        }),
    )
    .await;
    assert_eq!(st, 204);

    // Bursar should not see healthRecord; Admin & Parent should.
    let bursar_view = s.get(&bursar_cookie).await;
    let b_stu = find(&bursar_view["students"], "id", &student).unwrap();
    assert_eq!(b_stu["healthRecord"]["bloodGroup"], "");
    assert_eq!(b_stu["healthRecord"]["nhifNumber"], "");

    let admin_view = s.get(&s.admin).await;
    let a_stu = find(&admin_view["students"], "id", &student).unwrap();
    assert_eq!(a_stu["healthRecord"]["bloodGroup"], "O+");
    assert_eq!(a_stu["healthRecord"]["nhifNumber"], "SHIF-889900");
    assert!(a_stu["healthNote"].as_str().unwrap().contains("Peanuts"));

    // 2. Discipline Incident Log + parent_visible control
    let (st, disc, _) = send(
        &s.app,
        "POST",
        &format!("/api/students/{student}/discipline"),
        &s.admin,
        json!({
            "incidentType": "Behavioral",
            "description": "Disrupted afternoon prep",
            "actionTaken": "Counselled",
            "suspensionDays": 0,
            "incidentDate": "2026-12-28",
            "parentVisible": false
        }),
    )
    .await;
    assert_eq!(st, 201);
    let disc_id = disc["id"].as_str().unwrap();

    // Parent does not see it while parentVisible is false
    let p_view1 = s.get(&parent_cookie).await;
    assert!(p_view1["disciplineRecords"].as_array().unwrap().is_empty());

    // Toggle parentVisible = true
    assert_eq!(
        send(
            &s.app,
            "PATCH",
            &format!("/api/discipline/{disc_id}"),
            &s.admin,
            json!({ "parentVisible": true, "resolved": true })
        )
        .await
        .0,
        204
    );
    let p_view2 = s.get(&parent_cookie).await;
    assert_eq!(p_view2["disciplineRecords"].as_array().unwrap().len(), 1);
    assert_eq!(p_view2["disciplineRecords"][0]["resolved"], true);

    // 3. Leadership, Clubs & Competitions
    let (st, lead, _) = send(
        &s.app,
        "POST",
        &format!("/api/students/{student}/leadership"),
        &s.admin,
        json!({
            "roleTitle": "Class Prefect",
            "scope": "Grade 4 Blue",
            "dateAssigned": "2026-09-01"
        }),
    )
    .await;
    assert_eq!(st, 201);
    let lead_id = lead["id"].as_str().unwrap();
    assert_eq!(
        send(&s.app, "PATCH", &format!("/api/leadership/{lead_id}"), &s.admin, json!({ "dateEnded": "2026-12-28" }))
            .await
            .0,
        204
    );

    let (st, club, _) = send(
        &s.app,
        "POST",
        "/api/clubs",
        &s.admin,
        json!({ "name": format!("Science Club {}", unique()), "category": "Academic", "meetingDay": "Friday" }),
    )
    .await;
    assert_eq!(st, 201);
    let club_id = club["id"].as_str().unwrap();
    assert_eq!(
        send(
            &s.app,
            "POST",
            &format!("/api/clubs/{club_id}/members"),
            &s.admin,
            json!({ "studentId": student, "role": "chairperson", "dateJoined": "2026-09-05" })
        )
        .await
        .0,
        201
    );

    assert_eq!(
        send(
            &s.app,
            "POST",
            &format!("/api/students/{student}/competitions"),
            &s.admin,
            json!({
                "eventName": "Kenya Science Congress",
                "category": "STEM",
                "level": "county",
                "award": "1st Place",
                "eventDate": "2026-11-15"
            })
        )
        .await
        .0,
        201
    );

    // 4. Expanded Government / KEMIS Records
    assert_eq!(
        send(
            &s.app,
            "PATCH",
            &format!("/api/students/{student}"),
            &registrar,
            json!({
                "kemis": {
                    "upi": "KE-2026-998877",
                    "status": "Registered",
                    "dateRegistered": "2026-12-20",
                    "note": "Verified against birth cert",
                    "birthCertificateNumber": "BC-445566",
                    "verificationStatus": "verified",
                    "markSynced": true
                }
            })
        )
        .await
        .0,
        204
    );

    // 5. Boarding / Dormitories
    let (st, dorm, _) = send(
        &s.app,
        "POST",
        "/api/dormitories",
        &s.admin,
        json!({ "name": format!("Kilimanjaro House {}", unique()), "gender": "Mixed", "capacity": 20, "houseMaster": "Mr. Kamau" }),
    )
    .await;
    assert_eq!(st, 201);
    let dorm_id = dorm["id"].as_str().unwrap();

    assert_eq!(
        send(
            &s.app,
            "PUT",
            &format!("/api/students/{student}/boarding"),
            &registrar,
            json!({ "dormitoryId": dorm_id, "bedNumber": "A-04", "status": "Active" })
        )
        .await
        .0,
        204
    );

    let final_view = s.get(&s.admin).await;
    let f_stu = find(&final_view["students"], "id", &student).unwrap();
    assert_eq!(f_stu["kemis"]["birthCertificateNumber"], "BC-445566");
    assert_eq!(f_stu["kemis"]["verificationStatus"], "verified");
    assert!(!f_stu["kemis"]["lastSyncedAt"].as_str().unwrap().is_empty());
    assert_eq!(f_stu["boarding"]["bedNumber"], "A-04");
    assert_eq!(f_stu["boardingStatus"], "Boarding");
    assert!(final_view["clubMemberships"].as_array().unwrap().iter().any(|m| m["studentId"] == student && m["role"] == "chairperson"));
    assert!(final_view["competitions"].as_array().unwrap().iter().any(|c| c["studentId"] == student && c["level"] == "county"));

    // Remove boarding assignment
    assert_eq!(
        send(&s.app, "DELETE", &format!("/api/students/{student}/boarding"), &registrar, json!({}))
            .await
            .0,
        204
    );
}

#[tokio::test]
async fn cbc_hierarchy_portfolios_schemes_iep_seating_and_bulk_import() {
    let s = school(MONDAY).await;
    let n = unique();
    let exams_officer = sign_in(&s.app, &s.db, &format!("eo{n}@test.local"), "Exams officer").await;
    let registrar = sign_in(&s.app, &s.db, &format!("reg{n}@test.local"), "Registrar").await;

    // 1. Bulk Student Import (2 students in different streams of Grade 4)
    let (st, imported, _) = send(
        &s.app,
        "POST",
        "/api/students/bulk-import",
        &registrar,
        json!({
            "rows": [
                {
                    "name": format!("Amani Blue {n}"),
                    "gender": "F",
                    "grade": 4,
                    "stream": "Blue",
                    "upi": format!("UPI-B-{n}"),
                    "guardianName": "Grace Blue",
                    "guardianPhone": format!("0711{:06}", n % 1_000_000),
                    "guardianRelationship": "Mother"
                },
                {
                    "name": format!("Brian Yellow {n}"),
                    "gender": "M",
                    "grade": 4,
                    "stream": "Yellow",
                    "upi": format!("UPI-Y-{n}")
                }
            ]
        }),
    )
    .await;
    assert_eq!(st, 201, "{imported}");
    assert_eq!(imported["imported"], 2);
    let blue_id = imported["students"][0]["id"].as_str().unwrap().to_owned();

    // 2. CBC Competency Hierarchy & Assessment (BE, AE, ME, EE)
    let (st, strand, _) = send(
        &s.app,
        "POST",
        "/api/cbc/strands",
        &s.admin,
        json!({ "grade": 4, "learningArea": "Mathematics", "code": format!("M4.{n}"), "name": format!("Fractions {n}") }),
    )
    .await;
    assert_eq!(st, 201, "{strand}");
    let strand_id = strand["id"].as_str().unwrap();

    let (st, sub_strand, _) = send(
        &s.app,
        "POST",
        "/api/cbc/sub-strands",
        &s.admin,
        json!({ "strandId": strand_id, "code": "M4.1", "name": format!("Unit Fractions {n}") }),
    )
    .await;
    assert_eq!(st, 201, "{sub_strand}");
    let sub_strand_id = sub_strand["id"].as_str().unwrap();

    let (st, comp, _) = send(
        &s.app,
        "POST",
        "/api/cbc/competencies",
        &s.admin,
        json!({ "subStrandId": sub_strand_id, "code": "M4.1.1", "description": format!("Compare unit fractions {n}") }),
    )
    .await;
    assert_eq!(st, 201, "{comp}");
    let comp_id = comp["id"].as_str().unwrap();

    assert_eq!(
        send(
            &s.app,
            "PUT",
            "/api/cbc/assessments",
            &exams_officer,
            json!({ "studentId": blue_id, "competencyId": comp_id, "level": "EE", "evidenceNote": "Solved all fraction tasks" })
        )
        .await
        .0,
        204
    );

    // 3. Learner Portfolio
    let (st, port, _) = send(
        &s.app,
        "POST",
        "/api/portfolios",
        &s.admin,
        json!({
            "studentId": blue_id,
            "learningArea": "Mathematics",
            "strandId": strand_id,
            "title": "Fraction Strip Model",
            "observation": "Demonstrated clear understanding of halves and quarters",
            "evidenceType": "Project"
        }),
    )
    .await;
    assert_eq!(st, 201, "{port}");

    // 4. Schemes of Work & Lesson Plans
    let (st, scheme, _) = send(
        &s.app,
        "POST",
        "/api/schemes",
        &s.admin,
        json!({
            "grade": 4,
            "learningArea": "Mathematics",
            "week": 3,
            "strand": "Numbers",
            "subStrand": "Fractions",
            "lessonTopic": "Adding like fractions",
            "learningOutcomes": "Add fractions with same denominator"
        }),
    )
    .await;
    assert_eq!(st, 201, "{scheme}");
    let scheme_id = scheme["id"].as_str().unwrap();

    assert_eq!(
        send(
            &s.app,
            "POST",
            "/api/lesson-plans",
            &s.admin,
            json!({
                "schemeId": scheme_id,
                "grade": 4,
                "stream": "Blue",
                "learningArea": "Mathematics",
                "lessonDate": "2026-03-02",
                "lessonTime": "08:00",
                "objectives": "Pupils add like fractions accurately"
            })
        )
        .await
        .0,
        201
    );

    // 5. Special Needs & IEP Compliance (visible to Exams officer)
    assert_eq!(
        send(
            &s.app,
            "PUT",
            &format!("/api/students/{blue_id}/special-needs"),
            &exams_officer,
            json!({
                "category": "Visual Impairment",
                "accommodations": ["Large print", "Extra exam time"],
                "extraTimeMinutes": 20,
                "iepGoals": "Read 18pt assessment sheets independently",
                "supportStrategies": "Front-row seating",
                "status": "Active"
            })
        )
        .await
        .0,
        204
    );

    // 6. Exam Seating Planner (stream-separated: Blue and Yellow must never share a room)
    let exam_name = format!("Midterm {n}");
    let (st, seating, _) = send(
        &s.app,
        "POST",
        "/api/exam-seating/generate",
        &exams_officer,
        json!({ "examName": exam_name, "grades": [4] }),
    )
    .await;
    assert_eq!(st, 201, "{seating}");

    let snap = s.get(&exams_officer).await;
    let plans = snap["examSeatingPlans"].as_array().unwrap();
    let exam_plans: Vec<&Value> = plans.iter().filter(|p| p["examName"] == exam_name).collect();
    assert!(exam_plans.len() >= 2);
    // Verify no room has more than 1 stream
    let mut streams_by_room: std::collections::HashMap<&str, std::collections::HashSet<&str>> = std::collections::HashMap::new();
    for p in &exam_plans {
        let r = p["roomName"].as_str().unwrap();
        let st_name = p["stream"].as_str().unwrap();
        streams_by_room.entry(r).or_default().insert(st_name);
    }
    assert!(streams_by_room.values().all(|set| set.len() == 1), "Streams must never be mixed in a room");

    // Verify IEP & CBC data appear in snapshot for Exams officer
    assert!(snap["specialNeeds"].as_array().unwrap().iter().any(|x| x["studentId"] == blue_id && x["extraTimeMinutes"] == 20));
    assert!(snap["cbcAssessments"].as_array().unwrap().iter().any(|x| x["studentId"] == blue_id && x["level"] == "EE"));
    assert!(snap["learnerPortfolios"].as_array().unwrap().iter().any(|x| x["studentId"] == blue_id));
    assert!(snap["schemesOfWork"].as_array().unwrap().iter().any(|x| x["id"] == scheme_id));
}
