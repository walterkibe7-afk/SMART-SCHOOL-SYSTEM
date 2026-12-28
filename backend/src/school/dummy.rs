//! Fills an empty made-up school with families, fees, marks, trips and stock, to try the app out.
//! Everything goes through the same functions as the app's own requests, so every rule applies.

use super::{calendar, departments, exams, fees, parents, payments, records, registers, results, today, trips, write};
use crate::{
    auth::User,
    error::{Error, Result},
    password, users, AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use chrono::{Datelike, NaiveDate, TimeDelta, Weekday};
use serde_json::{json, Value};
use std::collections::HashMap;

const MOTHERS: [&str; 10] = ["Mary", "Jane", "Grace", "Esther", "Lucy", "Ann", "Ruth", "Faith", "Joyce", "Rose"];
const FATHERS: [&str; 10] = ["John", "Peter", "James", "David", "Paul", "Daniel", "Joseph", "Samuel", "Moses", "Simon"];
/// How many families get a login.
const LOGINS: usize = 8;

struct Pupil {
    id: String,
    admission: String,
    surname: String,
    grade: i32,
    stream: String,
    fee: f64,
}

struct Family {
    size: usize,
    /// Positions in the list of pupils.
    children: Vec<usize>,
    mother: String,
    father: Option<String>,
}

/// No real number starts +254 0, so nobody can ever be called or messaged by mistake.
fn phone(n: usize) -> String {
    format!("+254{n:09}")
}

/// Brothers and sisters share a surname and are in different grades.
fn families(pupils: &[Pupil]) -> Vec<Family> {
    let mut all: Vec<Family> = Vec::new();
    let mut open: HashMap<&str, Vec<usize>> = HashMap::new();
    for (i, pupil) in pupils.iter().enumerate() {
        let known = open.entry(&pupil.surname).or_default();
        let fits = known.iter().copied().find(|f| {
            let family = &all[*f];
            family.children.len() < family.size && family.children.iter().all(|c| pupils[*c].grade != pupil.grade)
        });
        if let Some(f) = fits {
            all[f].children.push(i);
            continue;
        }
        let n = all.len();
        known.push(n);
        all.push(Family {
            size: [2, 1, 3][n % 3],
            children: vec![i],
            mother: format!("{} {} (dummy)", MOTHERS[n % 10], pupil.surname),
            father: (n % 4 != 3).then(|| format!("{} {} (dummy)", FATHERS[n % 10], pupil.surname)),
        });
    }
    all
}

/// The last three school days before `day`.
fn school_days(day: NaiveDate) -> Vec<NaiveDate> {
    (1..14)
        .map(|n| day - TimeDelta::days(n))
        .filter(|d| open(*d))
        .take(3)
        .collect()
}

/// `day` itself if the school is open, otherwise the nearest open day going `step` days at a time.
fn school_day(day: NaiveDate, step: i64) -> NaiveDate {
    (0..14).map(|n| day + TimeDelta::days(n * step)).find(|d| open(*d)).unwrap_or(day)
}

fn open(day: NaiveDate) -> bool {
    !matches!(day.weekday(), Weekday::Sat | Weekday::Sun) && !(day.month() == 12 && matches!(day.day(), 12 | 25 | 26))
}

fn id_of(created: (StatusCode, Json<Value>)) -> String {
    created.1["id"].as_str().unwrap_or_default().to_owned()
}

struct Loader {
    state: AppState,
    user: User,
}

impl Loader {
    fn who(&self) -> (State<AppState>, Extension<User>) {
        (State(self.state.clone()), Extension(self.user.clone()))
    }

    async fn add(&self, kind: &str, body: Value) -> Result<String> {
        let (state, user) = self.who();
        Ok(id_of(records::add(state, user, Path(kind.into()), Json(body)).await?))
    }

    async fn change(&self, kind: &str, id: &str, body: Value) -> Result<()> {
        let (state, user) = self.who();
        records::change(state, user, Path((kind.into(), id.into())), Json(body)).await?;
        Ok(())
    }

    async fn issue(&self, kind: &str, id: &str, body: Value) -> Result<String> {
        let (state, user) = self.who();
        Ok(id_of(records::issue(state, user, Path((kind.into(), id.into())), Json(body)).await?))
    }

    async fn people(&self, pupils: &[Pupil], families: &[Family]) -> Result<Vec<String>> {
        let mut logins = Vec::new();
        for (n, family) in families.iter().enumerate() {
            let children: Vec<&str> = family.children.iter().map(|c| pupils[*c].id.as_str()).collect();
            let (first, second) = (phone(2 * n + 1), phone(2 * n + 2));
            let parents = [("Mother", Some(&family.mother), &first), ("Father", family.father.as_ref(), &second)];
            for (relationship, name, phone) in parents {
                let Some(name) = name else { continue };
                let (state, user) = self.who();
                let body = json!({ "name": name, "relationship": relationship, "phone": phone, "studentIds": children });
                let _ = write::add_guardian(state, user, Json(body)).await?;
            }
            if n >= LOGINS {
                continue;
            }
            let secret = password::temporary()?;
            let account = users::create(&self.state.db, &first, &family.mother, "Parent", secret.clone(), false).await?;
            if let Some(father) = &family.father {
                let (state, user) = self.who();
                let other = json!({ "secondParent": { "name": father, "phone": second, "relationship": "Father" } });
                let _ = users::update(state, user, Path(account), Json(other)).await?;
            }
            let other = if family.father.is_some() { second.as_str() } else { "" };
            let names: Vec<&str> = family.children.iter().map(|c| pupils[*c].admission.as_str()).collect();
            logins.push(format!("{first},{other},{secret},{},{}", family.mother, names.join(" ")));
        }
        Ok(logins)
    }

    async fn fees(&self, pupils: &[Pupil], families: &[Family]) -> Result<()> {
        let mut payer = vec![(String::new(), String::new()); pupils.len()];
        for (n, family) in families.iter().enumerate() {
            for child in &family.children {
                payer[*child] = (family.mother.clone(), phone(2 * n + 1));
            }
        }
        let methods = ["M-Pesa Paybill", "Bank Transfer", "Cash"];
        let mut receipt = 0;
        for (i, pupil) in pupils.iter().enumerate() {
            // Some have paid all of it, some a part, some in two goes, and some nothing.
            let shares: &[f64] = [&[1.0][..], &[0.5], &[0.4, 0.35], &[], &[0.6, 0.4], &[0.25]][i % 6];
            for share in shares {
                receipt += 1;
                let (state, user) = self.who();
                let body = json!({ "receiptCode": format!("DUMMY-{receipt:04}"), "accountNumber": pupil.admission,
                    "amountKES": (pupil.fee * share).round(), "method": methods[receipt % 3],
                    "payerName": payer[i].0, "payerPhone": payer[i].1 });
                let _ = payments::add(state, user, Json(body)).await?;
            }
        }
        let (state, user) = self.who();
        let body = json!({ "receiptCode": "DUMMY-LOST", "accountNumber": "MR-WRONG", "amountKES": 12000,
            "method": "M-Pesa Paybill", "payerName": "Unknown Payer (dummy)" });
        let _ = payments::add(state, user, Json(body)).await?;
        Ok(())
    }

    /// Departments for the subjects the school teaches, set up before any timetable so that
    /// supervisors are picked from them.
    async fn departments(&self) -> Result<()> {
        let taught: Vec<String> = sqlx::query_scalar("SELECT DISTINCT subject FROM class_subjects ORDER BY subject")
            .fetch_all(&self.state.db)
            .await?;
        let group = |subject: &str| match subject {
            "English" | "Kiswahili" => 0,
            s if s.contains("Math") || s.contains("Science") || s.contains("Environment") || s == "Agriculture" => 1,
            _ => 2,
        };
        for (n, name) in ["Languages", "Mathematics and Sciences", "Humanities and Arts"].into_iter().enumerate() {
            let subjects: Vec<&String> = taught.iter().filter(|s| group(s) == n).collect();
            if subjects.is_empty() {
                continue;
            }
            let (state, user) = self.who();
            let _ = departments::add(state, user, Json(json!({ "name": name, "subjects": subjects }))).await?;
        }
        Ok(())
    }

    /// Exams as a school would have them part way through: a CAT finished two weeks ago, and an
    /// end of term exam with one day written (marks partly in), one today and one to come.
    async fn exams(&self, pupils: &[Pupil], day: NaiveDate) -> Result<()> {
        let subjects: Vec<String> = sqlx::query_scalar(
            "SELECT subject FROM class_subjects GROUP BY subject ORDER BY count(*) DESC, subject LIMIT 6",
        )
        .fetch_all(&self.state.db)
        .await?;
        if subjects.is_empty() {
            return Ok(());
        }
        let today = school_day(day, 1);
        let days = [school_days(today)[0], today, school_day(today + TimeDelta::days(1), 1)];
        self.sitting("CAT 1", "CAT", school_day(day - TimeDelta::days(14), -1), &subjects[..1]).await?;
        for (n, papers) in subjects.chunks(2).take(days.len()).enumerate() {
            self.sitting("End of term", "Exam", days[n], papers).await?;
        }
        self.marked("CAT 1", school_day(day - TimeDelta::days(14), -1), pupils, false).await?;
        self.marked("End of term", days[0], pupils, true).await?;
        self.released("CAT 1").await
    }

    /// The CAT is published for all classes but two, left for you to publish. Grades 1 to 3 already
    /// have their class teachers' remarks for the term.
    async fn released(&self, name: &str) -> Result<()> {
        let (year, term) = fees::current(&self.state.db).await?;
        let classes: Vec<(i32, String)> = sqlx::query_as("SELECT grade, stream FROM streams ORDER BY grade, stream")
            .fetch_all(&self.state.db)
            .await?;
        for (n, (grade, stream)) in classes.iter().enumerate() {
            if n + 2 >= classes.len() {
                break;
            }
            let (state, user) = self.who();
            let body = json!({ "name": name, "year": year, "term": term, "grade": grade, "stream": stream });
            results::publish(state, user, Json(body)).await?;
        }
        let pupils: Vec<String> = sqlx::query_scalar(
            "SELECT id::text FROM students WHERE status = 'Active' AND grade <= 3 ORDER BY admission_number",
        )
        .fetch_all(&self.state.db)
        .await?;
        let texts = ["Works hard and takes part in class.", "Is making steady progress.", "Should read more at home."];
        for (n, pupil) in pupils.iter().enumerate() {
            let (state, user) = self.who();
            let body = json!({ "year": year, "term": term, "body": texts[n % texts.len()] });
            results::remark(state, user, Path(pupil.clone()), Json(body)).await?;
        }
        Ok(())
    }

    /// The office sets the papers on their own day or before, so the clock is turned to that day.
    async fn sitting(&self, name: &str, kind: &str, date: NaiveDate, subjects: &[String]) -> Result<()> {
        let state = AppState { school_date: Some(date), ..self.state.clone() };
        let papers: Vec<Value> = subjects
            .iter()
            .zip(["08:00", "10:30"])
            .map(|(subject, time)| json!({ "date": date.to_string(), "time": time, "subject": subject }))
            .collect();
        let body = json!({ "name": name, "kind": kind, "venue": "Classroom", "grades": [1, 2, 3, 4, 5, 6], "papers": papers });
        let _ = exams::timetable(State(state), Extension(self.user.clone()), Json(body)).await?;
        Ok(())
    }

    /// Marks the papers of one day. When `unfinished`, a third of the classes are submitted,
    /// a third are part way and a third have not begun.
    async fn marked(&self, name: &str, date: NaiveDate, pupils: &[Pupil], unfinished: bool) -> Result<()> {
        let papers: Vec<(String, i32, String)> = sqlx::query_as(
            "SELECT id::text, grade, stream FROM exams WHERE name = $1 AND date = $2::text::date ORDER BY grade, stream, time",
        )
        .bind(name)
        .bind(date.to_string())
        .fetch_all(&self.state.db)
        .await?;
        for (n, (paper, grade, stream)) in papers.iter().enumerate() {
            let progress = if unfinished { n % 3 } else { 0 };
            if progress == 2 {
                continue;
            }
            let class: Vec<(usize, &Pupil)> =
                pupils.iter().enumerate().filter(|(_, p)| p.grade == *grade && p.stream == *stream).collect();
            for (seat, (i, pupil)) in class.iter().enumerate() {
                if progress == 1 && seat % 3 == 2 {
                    continue;
                }
                let (state, user) = self.who();
                // Now and then somebody misses a paper.
                if (i + n) % 23 == 5 {
                    let path = Path((paper.clone(), pupil.id.clone()));
                    exams::absence(state, user, path, Json(json!({ "absent": true }))).await?;
                    continue;
                }
                let score = 42 + (i * 17 + n * 11) % 54;
                exams::mark(state, user, Path(paper.clone()), Json(json!({ "studentId": pupil.id, "score": score }))).await?;
            }
            if progress == 0 && !class.is_empty() {
                let (state, user) = self.who();
                exams::submit(state, user, Path(paper.clone())).await?;
            }
        }
        Ok(())
    }

    /// As if it were each of those days, since a register can only be taken on its own day.
    async fn attendance(&self, pupils: &[Pupil], day: NaiveDate) -> Result<()> {
        for (d, date) in school_days(day).into_iter().enumerate() {
            let lessons: Vec<(String, i32, String)> =
                sqlx::query_as("SELECT id::text, grade, stream FROM timetable WHERE day = $1 ORDER BY period, grade, stream")
                    .bind(date.format("%A").to_string())
                    .fetch_all(&self.state.db)
                    .await?;
            let state = AppState { school_date: Some(date), ..self.state.clone() };
            for (n, (lesson, grade, stream)) in lessons.iter().enumerate() {
                let (mut present, mut late) = (Vec::new(), Vec::new());
                for (i, pupil) in pupils.iter().enumerate().filter(|(_, p)| p.grade == *grade && p.stream == *stream) {
                    // One pupil in 15 is away for the whole day; a few come late to a lesson.
                    if (i + d * 4) % 15 == 7 {
                        continue;
                    }
                    if (i * 7 + n) % 37 == 0 { late.push(&pupil.id) } else { present.push(&pupil.id) }
                }
                let body = json!({ "lessonId": lesson, "present": present, "late": late });
                match registers::submit(State(state.clone()), Extension(self.user.clone()), Json(body)).await {
                    // Someone took this register already. Theirs stays.
                    Ok(_) | Err(Error::Rejected(StatusCode::CONFLICT, _)) => {}
                    Err(error) => return Err(error),
                }
            }
        }
        Ok(())
    }

    async fn transport(&self, pupils: &[Pupil], families: &[Family], day: NaiveDate) -> Result<()> {
        let routes = [
            ("Ridge Road", ["Ridge Gate", "Market", "Chief's Camp"], "KDX 001A", "Driver One (dummy)"),
            ("Valley Road", ["Valley Stage", "Church", "Bridge"], "KDX 002B", "Driver Two (dummy)"),
            ("Hill View", ["Hill View Shops", "Clinic", "Water Tank"], "KDX 003C", "Driver Three (dummy)"),
        ];
        let with_login: Vec<usize> = families.iter().take(LOGINS).flat_map(|f| f.children.clone()).collect();
        let until = (day + TimeDelta::days(200)).to_string();
        for (r, (name, stops, plate, driver)) in routes.iter().enumerate() {
            let route = self.add("routes", json!({ "name": name, "stops": stops, "morningDeparture": "06:30",
                "eveningDeparture": "16:15", "termFeeKES": 9000 + r * 1000 })).await?;
            let bus = self.add("buses", json!({ "regNumber": plate, "model": "Isuzu 33-seater", "capacity": 33,
                "driverName": driver, "driverPhone": phone(900 + r), "conductorName": "",
                "insuranceExpiry": until, "inspectionExpiry": until, "routeId": route })).await?;
            let mut riders = Vec::new();
            for (i, pupil) in pupils.iter().enumerate() {
                if i % 3 == r && (i % 9 < 3 || with_login.contains(&i)) {
                    let (state, user) = self.who();
                    write::update_student(state, user, Path(pupil.id.clone()), Json(json!({ "transportRouteId": route }))).await?;
                    riders.push(&pupil.id);
                }
            }
            // The third bus is left for you to start a trip with.
            if r == 2 || riders.is_empty() {
                continue;
            }
            let (state, user) = self.who();
            let trip = id_of(trips::start(state, user, Json(json!({ "busId": bus, "shift": "Morning" }))).await?);
            for (n, rider) in riders.iter().enumerate() {
                let status = if n % 8 == 7 { "Not riding" } else { "On bus" };
                let (state, user) = self.who();
                trips::mark(state, user, Path((trip.clone(), (*rider).clone())), Json(json!({ "status": status }))).await?;
            }
            let (state, user) = self.who();
            trips::end(state, user, Path(trip), Json(json!({}))).await?;
        }
        Ok(())
    }

    async fn stores(&self, pupils: &[Pupil], day: NaiveDate) -> Result<()> {
        let supplier = self.add("suppliers", json!({ "name": "Ridge Grocers (dummy)", "category": "Dry goods",
            "phone": phone(910), "location": "Market", "paymentTerms": "30 days" })).await?;
        for (name, unit, quantity, reorder, cost) in [
            ("Maize flour", "kg", 240, 80, 65), ("Rice", "kg", 150, 60, 160), ("Beans", "kg", 45, 50, 140),
            ("Cooking oil", "litre", 60, 20, 290), ("Milk", "litre", 35, 40, 60),
        ] {
            self.add("kitchenStock", json!({ "name": name, "unit": unit, "quantity": quantity, "reorderLevel": reorder,
                "unitCostKES": cost, "supplierId": supplier })).await?;
        }
        for (day, main, side, fruit) in [
            ("Monday", "Rice and beans", "Cabbage", "Banana"), ("Tuesday", "Ugali and beef stew", "Sukuma wiki", "Orange"),
            ("Wednesday", "Githeri", "Carrots", "Watermelon"), ("Thursday", "Pilau", "Kachumbari", "Banana"),
            ("Friday", "Chapati and lentils", "Spinach", "Mango"),
        ] {
            self.add("weeklyMenu", json!({ "day": day, "breakTea": "Tea and bread", "lunchMain": main, "lunchSide": side, "fruit": fruit })).await?;
        }
        self.add("mealCounts", json!({ "note": "Normal day", "plannedCount": pupils.len(), "servedCount": pupils.len() * 9 / 10, "staffCount": 34 })).await?;

        for (sport, group, count) in [("Football", "U12", 16), ("Netball", "U12", 12), ("Athletics", "U10", 20)] {
            let name = format!("{sport} {group}");
            self.add("sportsTeams", json!({ "name": name, "sport": sport, "ageGroup": group, "coachName": "Coach (dummy)", "captainName": "", "playerCount": count })).await?;
            self.add("sportsEquipment", json!({ "item": format!("{sport} kit"), "sport": sport, "quantity": count, "condition": "Good" })).await?;
            self.add("sportsFixtures", json!({ "teamName": name, "opponent": "Valley Academy (dummy)", "venue": "Home field",
                "date": (day + TimeDelta::days(12)).to_string(), "time": "14:30 EAT" })).await?;
        }
        let played = self.add("sportsFixtures", json!({ "teamName": "Football U12", "opponent": "Lake School (dummy)",
            "venue": "Away", "date": (day - TimeDelta::days(9)).to_string(), "time": "14:30 EAT" })).await?;
        self.change("sportsFixtures", &played, json!({ "result": "Won 2-1" })).await?;

        for (n, (name, size, price)) in [("Sweater", "30", 1200), ("Shirt", "28", 650), ("Skirt", "26", 900), ("Trousers", "28", 950)].into_iter().enumerate() {
            let item = self.add("uniformItems", json!({ "name": name, "size": size, "quantity": 12 + n * 9, "reorderLevel": 10, "priceKES": price })).await?;
            for pupil in pupils.iter().skip(n * 5).take(3) {
                self.issue("uniformItems", &item, json!({ "admissionNumber": pupil.admission, "qty": 1, "paymentStatus": "Paid" })).await?;
            }
        }
        for grade in 1..=6 {
            for subject in ["Mathematics", "English"] {
                let book = self.add("textbooks", json!({ "title": format!("{subject} Grade {grade}"), "subject": subject, "grade": grade,
                    "publisher": "Dummy Press", "totalCopies": 25 })).await?;
                for pupil in pupils.iter().filter(|p| p.grade == grade).take(6) {
                    self.issue("textbooks", &book, json!({ "admissionNumber": pupil.admission })).await?;
                }
            }
        }
        for (n, (title, category)) in [
            ("The Clever Hare", "Fiction"), ("Hadithi za Kale", "Kiswahili"), ("How Plants Grow", "Science"), ("Our Country", "History"),
        ].into_iter().enumerate() {
            let book = self.add("libraryBooks", json!({ "title": title, "author": "Dummy Author", "isbn": "", "category": category,
                "shelf": format!("A{}", n + 1), "totalCopies": 4 })).await?;
            for (k, pupil) in pupils.iter().skip(n * 11).take(2).enumerate() {
                let loan = self.issue("libraryBooks", &book, json!({ "admissionNumber": pupil.admission })).await?;
                if k == 1 {
                    self.change("libraryLoans", &loan, json!({})).await?;
                }
            }
        }
        for (title, category, vendor, amount) in [
            ("Classroom repairs", "Maintenance", "Ridge Builders (dummy)", 82_000), ("Chalk and markers", "Stationery", "Ridge Stationers (dummy)", 6_400),
            ("Electricity", "Utilities", "Power company (dummy)", 21_500),
        ] {
            self.add("expenses", json!({ "title": title, "category": category, "vendor": vendor, "amountKES": amount })).await?;
        }
        self.add("notices", json!({ "titleEn": "End of term exams",
            "bodyEn": "Exams are on this week. Please make sure your child arrives by 7:30." })).await?;
        Ok(())
    }

    /// A year's programme around the exams: this term and next year's first, holidays and events.
    /// Added after the exams, whose past dates it has to cover.
    async fn year_programme(&self, day: NaiveDate) -> Result<()> {
        let at = |days: i64| (day + TimeDelta::days(days)).to_string();
        let year = day.year();
        let start = NaiveDate::from_ymd_opt(year, 1, 1).unwrap_or(day).max(day - TimeDelta::days(80));
        let end = NaiveDate::from_ymd_opt(year, 12, 31).unwrap_or(day).min(day + TimeDelta::days(30));
        let (_, term) = fees::current(&self.state.db).await?;
        for (kind, title, starts, ends) in [
            ("Term", term, start.to_string(), end.to_string()),
            ("Term", "Term 1".to_owned(), format!("{}-01-05", year + 1), format!("{}-04-02", year + 1)),
            ("Holiday", "Christmas Day".to_owned(), format!("{year}-12-25"), format!("{year}-12-25")),
            ("Holiday", "Boxing Day".to_owned(), format!("{year}-12-26"), format!("{year}-12-26")),
            ("Exam week", "End of term exams".to_owned(), at(-4), at(1)),
            ("Event", "Parents' day (dummy)".to_owned(), at(9), at(9)),
            ("Event", "Sports day (dummy)".to_owned(), at(16), at(16)),
        ] {
            let (state, user) = self.who();
            let body = json!({ "kind": kind, "title": title, "starts": starts, "ends": ends });
            let _ = calendar::add(state, user, Json(body)).await?;
        }
        Ok(())
    }

    /// From the first two families with a login, one of them read by the class teacher.
    async fn notes(&self, pupils: &[Pupil], families: &[Family]) -> Result<()> {
        let texts = ["Please excuse my child from games this week.", "My child will leave early on Friday for a clinic visit."];
        for (n, text) in texts.into_iter().enumerate().take(families.len()) {
            let child = &pupils[families[n].children[0]];
            let teacher: Option<(String, String)> = sqlx::query_as(
                "SELECT t.email, t.name FROM streams c JOIN teachers t ON t.id = c.class_teacher_id WHERE c.grade = $1 AND c.stream = $2",
            )
            .bind(child.grade)
            .bind(&child.stream)
            .fetch_optional(&self.state.db)
            .await?;
            let Some((email, name)) = teacher else { continue };
            let parent = User::on_server(&phone(2 * n + 1), &families[n].mother, "Parent");
            let body = json!({ "studentId": child.id, "body": text });
            let note = id_of(parents::send_note(State(self.state.clone()), Extension(parent), Json(body)).await?);
            if n == 0 {
                let teacher = User::on_server(&email, &name, "Teacher");
                parents::read_note(State(self.state.clone()), Extension(teacher), Path(note)).await?;
            }
        }
        Ok(())
    }
}

/// Returns the parent logins it made, one line each. Refuses a school that has real or earlier records.
pub async fn load(state: AppState) -> std::result::Result<Vec<String>, String> {
    let explain = |error: Error| match error {
        Error::Rejected(_, message) => message.to_owned(),
        Error::Internal(message) => message,
    };
    let (used, real): (bool, bool) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM guardians) OR EXISTS (SELECT 1 FROM payments) OR EXISTS (SELECT 1 FROM exams)
                OR EXISTS (SELECT 1 FROM records) OR EXISTS (SELECT 1 FROM calendar_entries)
                OR EXISTS (SELECT 1 FROM departments),
                EXISTS (SELECT 1 FROM teachers WHERE email NOT LIKE '%@example.com')",
    )
    .fetch_one(&state.db)
    .await
    .map_err(|e| e.to_string())?;
    if real {
        return Err("This school has a teacher without an @example.com address, so it may be real. Nothing was added.".into());
    }
    if used {
        return Err("There are already guardians, payments, exams or other records. Nothing was added.".into());
    }
    let rows: Vec<(String, String, String, i32, String, f64)> = sqlx::query_as(
        "SELECT id::text, admission_number, name, grade, stream, term_fee::float8 FROM students WHERE status = 'Active' ORDER BY admission_number",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|e| e.to_string())?;
    let pupils: Vec<Pupil> = rows
        .into_iter()
        .map(|(id, admission, name, grade, stream, fee)| Pupil {
            id,
            admission,
            surname: name.split_whitespace().last().unwrap_or("Dummy").to_owned(),
            grade,
            stream,
            fee,
        })
        .collect();
    if pupils.is_empty() {
        return Err("Add some students first.".into());
    }
    let families = families(&pupils);
    let day = today(&state);
    let loader = Loader { state, user: User::on_server("dummy-data", "Dummy data", "Admin") };
    let logins = loader.people(&pupils, &families).await.map_err(explain)?;
    loader.fees(&pupils, &families).await.map_err(explain)?;
    loader.departments().await.map_err(explain)?;
    loader.exams(&pupils, day).await.map_err(explain)?;
    loader.year_programme(day).await.map_err(explain)?;
    loader.attendance(&pupils, day).await.map_err(explain)?;
    loader.transport(&pupils, &families, day).await.map_err(explain)?;
    loader.stores(&pupils, day).await.map_err(explain)?;
    loader.notes(&pupils, &families).await.map_err(explain)?;
    Ok(logins)
}
