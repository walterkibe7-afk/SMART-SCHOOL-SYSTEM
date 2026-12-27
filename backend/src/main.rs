use school_api::{app, logger::Logger, AppState, Check, Ping};
use serde_json::json;
use sqlx::postgres::PgPoolOptions;
use std::{env, sync::Arc, time::Duration};

const TIMEOUT: Duration = Duration::from_secs(5);

#[tokio::main]
async fn main() {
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

async fn run(logger: Arc<Logger>) -> Result<(), String> {
    let database_url = env::var("DATABASE_URL").map_err(|_| "DATABASE_URL is not set")?;
    let redis_url = env::var("REDIS_URL").map_err(|_| "REDIS_URL is not set")?;
    let address = env::var("BIND_ADDR").unwrap_or_else(|_| "127.0.0.1:3001".into());

    let pool = PgPoolOptions::new()
        .acquire_timeout(TIMEOUT)
        .connect_lazy(&database_url)
        .map_err(|e| e.to_string())?;
    migrate(&pool).await?;
    let redis = redis::Client::open(redis_url).map_err(|e| e.to_string())?;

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
    axum::serve(listener, app(AppState { database, cache, logger }))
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
