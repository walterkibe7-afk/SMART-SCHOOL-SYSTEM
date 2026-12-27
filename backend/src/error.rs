use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

/// What a failed request answers with. `Internal` detail goes to the log, never to the browser.
#[derive(Debug)]
pub enum Error {
    Rejected(StatusCode, &'static str),
    Internal(String),
}

pub type Result<T> = std::result::Result<T, Error>;

pub fn reject<T>(status: StatusCode, message: &'static str) -> Result<T> {
    Err(Error::Rejected(status, message))
}

/// The message of an internal error, carried to the request logger.
#[derive(Clone)]
pub struct Detail(pub String);

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        match self {
            Error::Rejected(status, message) => (status, Json(json!({ "error": message }))).into_response(),
            Error::Internal(detail) => {
                let body = Json(json!({ "error": "Something went wrong on the server." }));
                let mut response = (StatusCode::INTERNAL_SERVER_ERROR, body).into_response();
                response.extensions_mut().insert(Detail(detail));
                response
            }
        }
    }
}

impl From<sqlx::Error> for Error {
    fn from(error: sqlx::Error) -> Self {
        Error::Internal(error.to_string())
    }
}

impl From<redis::RedisError> for Error {
    fn from(error: redis::RedisError) -> Self {
        Error::Internal(error.to_string())
    }
}
