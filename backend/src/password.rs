use crate::error::{Error, Result};
use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use std::sync::LazyLock;
use tokio::sync::Semaphore;

/// Hashing is deliberately slow and uses memory, so only a few run at once.
static SLOTS: Semaphore = Semaphore::const_new(4);

/// Checked when there is no such account, so the answer takes just as long.
static DUMMY: LazyLock<String> = LazyLock::new(|| hash_now("no such account").expect("hashing works"));

pub fn random_bytes<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|e| Error::Internal(e.to_string()))?;
    Ok(bytes)
}

fn hash_now(password: &str) -> Result<String> {
    let salt = SaltString::encode_b64(&random_bytes::<16>()?).map_err(|e| Error::Internal(e.to_string()))?;
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| Error::Internal(e.to_string()))
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T> {
    let _slot = SLOTS.acquire().await.map_err(|e| Error::Internal(e.to_string()))?;
    tokio::task::spawn_blocking(work).await.map_err(|e| Error::Internal(e.to_string()))
}

pub async fn hash(password: String) -> Result<String> {
    blocking(move || hash_now(&password)).await?
}

pub async fn verify(password: String, stored: Option<String>) -> Result<bool> {
    blocking(move || {
        let known = stored.is_some();
        let stored = stored.unwrap_or_else(|| DUMMY.clone());
        let Ok(parsed) = PasswordHash::new(&stored) else { return false };
        Argon2::default().verify_password(password.as_bytes(), &parsed).is_ok() && known
    })
    .await
}

/// A password read out to someone once, so it avoids look-alike characters.
pub fn temporary() -> Result<String> {
    const LETTERS: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";
    Ok(random_bytes::<12>()?.iter().map(|b| LETTERS[*b as usize % LETTERS.len()] as char).collect())
}

pub fn acceptable(password: &str) -> bool {
    (8..=128).contains(&password.chars().count())
}
