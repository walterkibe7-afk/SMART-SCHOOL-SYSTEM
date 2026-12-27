//! One JSON object per line, one file per day. Never log names, request bodies or passwords.

use chrono::{Duration, NaiveDate, SecondsFormat, Utc};
use serde_json::{Map, Value};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::PathBuf,
};

const KEEP_DAYS: i64 = 14;
const MAX_FILE_BYTES: u64 = 20 * 1024 * 1024;

pub struct Logger {
    dir: PathBuf,
}

impl Logger {
    /// Creates the folder and deletes log files older than 14 days.
    pub fn new(dir: impl Into<PathBuf>) -> std::io::Result<Self> {
        let dir = dir.into();
        fs::create_dir_all(&dir)?;
        let oldest = Utc::now().date_naive() - Duration::days(KEEP_DAYS);
        for entry in fs::read_dir(&dir)?.flatten() {
            let name = entry.file_name();
            let day = name
                .to_str()
                .and_then(|n| n.strip_prefix("app-")?.strip_suffix(".log"))
                .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok());
            if day.is_some_and(|d| d < oldest) {
                fs::remove_file(entry.path())?;
            }
        }
        Ok(Self { dir })
    }

    /// `data` should be a JSON object; its null fields are left out.
    pub fn log(&self, level: &str, event: &str, data: Value) {
        let now = Utc::now();
        let mut line = match data {
            Value::Object(map) => map,
            _ => Map::new(),
        };
        line.retain(|_, v| !v.is_null());
        if level == "error" {
            eprintln!("{event} {}", Value::Object(line.clone()));
        }
        line.insert("time".into(), now.to_rfc3339_opts(SecondsFormat::Millis, true).into());
        line.insert("level".into(), level.into());
        line.insert("event".into(), event.into());

        let file = self.dir.join(format!("app-{}.log", now.format("%Y-%m-%d")));
        // A runaway error loop must not fill the disk.
        if fs::metadata(&file).is_ok_and(|m| m.len() > MAX_FILE_BYTES) {
            return;
        }
        let written = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&file)
            .and_then(|mut f| f.write_all(format!("{}\n", Value::Object(line)).as_bytes()));
        if let Err(error) = written {
            eprintln!("Could not write to the log file: {error}");
        }
    }
}
