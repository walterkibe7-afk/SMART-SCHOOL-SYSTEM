use school_api::{app, auth, logger::Logger, password, users, AppState, Check, Ping};
use serde_json::json;
use sqlx::postgres::PgPoolOptions;
use school_api::error::Error;
use std::{env, io::Write, sync::Arc, time::Duration};

const TIMEOUT: Duration = Duration::from_secs(5);

#[tokio::main]
async fn main() {
    let command = env::args().nth(1);
    if let Some(command) = command {
        if let Err(message) = account_command(&command).await {
            eprintln!("{message}");
            std::process::exit(1);
        }
        return;
    }

    let logger = Arc::new(Logger::new(env::var("LOG_DIR").unwrap_or_else(|_| "logs".into())).expect("log folder"));

    let panic_logger = logger.clone();
    std::panic::set_hook(Box::new(move |info| {
        panic_logger.log("error", "server_crash", json!({ "message": info.to_string() }));
    }));

    if let Err(message) = run(logger.clone()).await {
        logger.log("error", "server_start_failed", json!({ "message": message }));
        std::process::exit(1);
    }
}

async fn database() -> Result<sqlx::PgPool, String> {
    let database_url = env::var("DATABASE_URL").map_err(|_| "DATABASE_URL is not set")?;
    let pool = PgPoolOptions::new()
        .acquire_timeout(TIMEOUT)
        .connect_lazy(&database_url)
        .map_err(|e| e.to_string())?;
    migrate(&pool).await?;
    Ok(pool)
}

fn ask(question: &str) -> Result<String, String> {
    print!("{question}: ");
    std::io::stdout().flush().map_err(|e| e.to_string())?;
    let mut answer = String::new();
    std::io::stdin().read_line(&mut answer).map_err(|e| e.to_string())?;
    Ok(answer.trim().to_owned())
}

fn explain(error: Error) -> String {
    match error {
        Error::Rejected(_, message) => message.to_owned(),
        Error::Internal(message) => message,
    }
}

/// The password of local test accounts. Refused on a live server.
fn shared_password() -> Result<String, String> {
    if secure_cookie() {
        return Err("Not on a live server.".into());
    }
    let shared = env::var("DEV_ACCOUNT_PASSWORD").map_err(|_| "DEV_ACCOUNT_PASSWORD is not set")?;
    if !password::acceptable(&shared) {
        return Err("DEV_ACCOUNT_PASSWORD must be 8 to 128 characters.".into());
    }
    Ok(shared)
}

/// Commands run by hand on the server.
async fn account_command(command: &str) -> Result<(), String> {
    match command {
        // Asks for everything, so no password is stored in code or shell history.
        "create-admin" => {
            let username = ask("Admin email or phone number")?;
            let name = ask("Full name")?;
            let first = rpassword::prompt_password("Password (8 or more characters): ").map_err(|e| e.to_string())?;
            let second = rpassword::prompt_password("Password again: ").map_err(|e| e.to_string())?;
            if first != second {
                return Err("The passwords do not match.".into());
            }
            let pool = database().await?;
            users::create(&pool, &username, &name, "Admin", first, false).await.map_err(explain)?;
            println!("Admin account created for {}.", auth::normalise_username(&username));
            Ok(())
        }
        // One local test account per role, all with the password in DEV_ACCOUNT_PASSWORD.
        "dev-accounts" => {
            let shared = shared_password()?;
            let pool = database().await?;
            for role in users::ROLES {
                // Parents and drivers sign in with a phone number.
                let username = match role {
                    "Parent" => "+254700000000".to_owned(),
                    "Driver" => "+254700000001".to_owned(),
                    _ => format!("{}@dev.test", role.to_lowercase().replace(' ', ".")),
                };
                match users::create(&pool, &username, &format!("Test {role}"), role, shared.clone(), false).await {
                    Ok(_) => println!("Created {username}"),
                    Err(Error::Rejected(_, message)) => println!("{username}: {message}"),
                    Err(error) => return Err(explain(error)),
                }
            }
            Ok(())
        }
        // A login for every made-up teacher, meaning one with an @example.com address, each with a
        // new password of its own. Prints "email,password,name". Real teachers are never touched.
        "dummy-teacher-accounts" => {
            if secure_cookie() {
                return Err("Not on a live server.".into());
            }
            let pool = database().await?;
            let teachers: Vec<(String, String)> = sqlx::query_as(
                "SELECT lower(email), name FROM teachers WHERE email LIKE '%@example.com' ORDER BY email",
            )
            .fetch_all(&pool)
            .await
            .map_err(|e| e.to_string())?;
            for (email, name) in teachers {
                let new = password::temporary().map_err(explain)?;
                match users::create(&pool, &email, &name, "Teacher", new.clone(), false).await {
                    Ok(_) => {}
                    // The account is already there: give it the new password.
                    Err(Error::Rejected(..)) => {
                        let hash = password::hash(new.clone()).await.map_err(explain)?;
                        let done = sqlx::query(
                            "UPDATE users SET password_hash = $2, must_change_password = false
                             WHERE username = $1 AND role = 'Teacher'",
                        )
                        .bind(&email)
                        .bind(hash)
                        .execute(&pool)
                        .await
                        .map_err(|e| e.to_string())?;
                        if done.rows_affected() == 0 {
                            continue;
                        }
                    }
                    Err(error) => return Err(explain(error)),
                }
                println!("{email},{new},{name}");
            }
            Ok(())
        }
        // A login for every made-up bus driver, meaning one with "(dummy)" after their name, under the
        // phone number on their bus. Prints "phone,password,name". Real drivers are never touched.
        "dummy-driver-accounts" => {
            if secure_cookie() {
                return Err("Not on a live server.".into());
            }
            let pool = database().await?;
            let drivers: Vec<(String, String)> = sqlx::query_as(
                "SELECT DISTINCT data->>'driverPhone', data->>'driverName' FROM records
                 WHERE kind = 'buses' AND data->>'driverName' LIKE '%(dummy)' ORDER BY 2",
            )
            .fetch_all(&pool)
            .await
            .map_err(|e| e.to_string())?;
            for (phone, name) in drivers {
                let phone = auth::normalise_username(&phone);
                let new = password::temporary().map_err(explain)?;
                match users::create(&pool, &phone, &name, "Driver", new.clone(), false).await {
                    Ok(_) => {}
                    // The account is already there: give it the new password.
                    Err(Error::Rejected(..)) => {
                        let hash = password::hash(new.clone()).await.map_err(explain)?;
                        let done = sqlx::query(
                            "UPDATE users SET password_hash = $2, must_change_password = false
                             WHERE username = $1 AND role = 'Driver'",
                        )
                        .bind(&phone)
                        .bind(hash)
                        .execute(&pool)
                        .await
                        .map_err(|e| e.to_string())?;
                        if done.rows_affected() == 0 {
                            continue;
                        }
                    }
                    Err(error) => return Err(explain(error)),
                }
                println!("{phone},{new},{name}");
            }
            Ok(())
        }
        // Families, fees, marks, attendance, trips and stock for a made-up school. Prints the parent logins.
        "dummy-data" => {
            let state = test_state().await?;
            for line in school_api::school::dummy::load(state).await? {
                println!("{line}");
            }
            Ok(())
        }
        // Moves the buses that are on the road, to try out the live map.
        "simulate-bus" => school_api::school::tracking::simulate(test_state().await?).await,
        _ => Err("Commands: create-admin, dev-accounts, dummy-teacher-accounts, dummy-driver-accounts, dummy-data, simulate-bus".into()),
    }
}

/// For commands that make things up, which a live server refuses.
async fn test_state() -> Result<AppState, String> {
    if secure_cookie() {
        return Err("Not on a live server.".into());
    }
    let ping: Ping = Arc::new(|| -> Check { Box::pin(async { Ok(()) }) });
    let logger = Logger::new(std::env::temp_dir().join("school-api-commands")).map_err(|e| e.to_string())?;
    let redis_url = env::var("REDIS_URL").map_err(|_| "REDIS_URL is not set")?;
    Ok(AppState {
        database: ping.clone(),
        cache: ping,
        logger: Arc::new(logger),
        db: database().await?,
        redis: redis::Client::open(redis_url).map_err(|e| e.to_string())?,
        secure_cookie: false,
        school_date: school_date(),
        school_time: school_time(),
    })
}

fn secure_cookie() -> bool {
    env::var("COOKIE_SECURE").is_ok_and(|v| v == "true")
}

/// SCHOOL_TIME=09:30, likewise.
fn school_time() -> Option<chrono::NaiveTime> {
    let value = env::var("SCHOOL_TIME").ok().filter(|_| !secure_cookie())?;
    chrono::NaiveTime::parse_from_str(&value, "%H:%M").ok()
}

/// SCHOOL_DATE=2026-12-28 tries out another day's lessons. Ignored on a live server.
fn school_date() -> Option<chrono::NaiveDate> {
    let value = env::var("SCHOOL_DATE").ok().filter(|_| !secure_cookie())?;
    chrono::NaiveDate::parse_from_str(&value, "%Y-%m-%d").ok()
}

async fn run(logger: Arc<Logger>) -> Result<(), String> {
    let redis_url = env::var("REDIS_URL").map_err(|_| "REDIS_URL is not set")?;
    let address = env::var("BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:3001".into());

    let pool = database().await?;
    let redis = redis::Client::open(redis_url).map_err(|e| e.to_string())?;
    let (db, sessions) = (pool.clone(), redis.clone());

    let database: Ping = Arc::new(move || -> Check {
        let pool = pool.clone();
        Box::pin(async move {
            sqlx::query("select 1").execute(&pool).await.map(|_| ()).map_err(|e| e.to_string())
        })
    });
    let cache: Ping = Arc::new(move || -> Check {
        let redis = redis.clone();
        Box::pin(async move {
            let ping = async {
                let mut connection = redis.get_multiplexed_async_connection().await?;
                redis::cmd("PING").query_async::<String>(&mut connection).await
            };
            match tokio::time::timeout(TIMEOUT, ping).await {
                Ok(result) => result.map(|_| ()).map_err(|e| e.to_string()),
                Err(_) => Err("timed out".into()),
            }
        })
    });

    let listener = tokio::net::TcpListener::bind(&address).await.map_err(|e| e.to_string())?;
    logger.log("info", "server_started", json!({ "address": address }));
    println!("API listening on {address}");
    axum::serve(listener, app(AppState { database, cache, logger, db, redis: sessions, secure_cookie: secure_cookie(), school_date: school_date(), school_time: school_time() }))
        .with_graceful_shutdown(shutdown())
        .await
        .map_err(|e| e.to_string())
}

/// The database container can take a few seconds to accept connections.
async fn migrate(pool: &sqlx::PgPool) -> Result<(), String> {
    let mut attempts = 0;
    loop {
        match sqlx::migrate!().run(pool).await {
            Ok(()) => return Ok(()),
            Err(_) if attempts < 10 => {
                attempts += 1;
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
            Err(error) => return Err(error.to_string()),
        }
    }
}

async fn shutdown() {
    use tokio::signal::unix::{signal, SignalKind};
    let mut terminate = signal(SignalKind::terminate()).expect("signal handler");
    tokio::select! {
        _ = terminate.recv() => {}
        _ = tokio::signal::ctrl_c() => {}
    }
}
