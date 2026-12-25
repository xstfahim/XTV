use reqwest::{Client, Method, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeSet;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{Emitter, State};
use thiserror::Error;
use url::Url;

pub const DEFAULT_SERVER_URL: &str = "http://10.0.0.1";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);
const HEALTH_EVENT: &str = "server-health-update";

#[derive(Debug, Error)]
pub enum AppError {
    #[error("Invalid server URL '{url}': {reason}")]
    InvalidUrl { url: String, reason: String },

    #[error("Only http and https URLs are supported (got '{0}')")]
    UnsupportedScheme(String),

    #[error("HTTP client initialization failed: {0}")]
    ClientInit(String),

    #[error("Server unreachable at {url}: {reason}")]
    Unreachable { url: String, reason: String },

    #[error("Server returned HTTP {status} from {url}")]
    HttpStatus { url: String, status: u16 },

    #[error("Failed to read response body from {url}: {reason}")]
    ResponseRead { url: String, reason: String },

    #[error("Could not find a valid channel list at {url}. {details}")]
    ChannelParse { url: String, details: String },
}

// Map every error cleanly to a serializable string for Tauri IPC.
impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

pub struct AppState {
    http: Client,
}

impl AppState {
    fn new() -> Result<Self, AppError> {
        let http = Client::builder()
            .connect_timeout(REQUEST_TIMEOUT)
            .timeout(REQUEST_TIMEOUT)
            .user_agent("XTV-Desktop/1.0")
            .pool_idle_timeout(Duration::from_secs(30))
            .build()
            .map_err(|err| AppError::ClientInit(err.to_string()))?;

        Ok(Self { http })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerHealth {
    pub online: bool,
    pub url: String,
    pub status_code: Option<u16>,
    pub latency_ms: Option<u64>,
    pub message: String,
    pub checked_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Channel {
    pub id: String,
    pub number: usize,
    pub name: String,
    pub url: String,
    pub category: String,
    pub logo: Option<String>,
    pub stream_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelCatalog {
    pub source_url: String,
    pub format: String,
    pub channels: Vec<Channel>,
    pub categories: Vec<String>,
    pub warning: Option<String>,
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn validate_url(raw: &str) -> Result<Url, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidUrl {
            url: raw.to_string(),
            reason: "URL cannot be empty".to_string(),
        });
    }

    let candidate = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("http://{trimmed}")
    };

    let parsed = Url::parse(&candidate).map_err(|err| AppError::InvalidUrl {
        url: raw.to_string(),
        reason: err.to_string(),
    })?;

    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        other => Err(AppError::UnsupportedScheme(other.to_string())),
    }
}

fn format_reqwest_error(err: &reqwest::Error) -> String {
    if err.is_timeout() {
        "Request timed out after 5s".to_string()
    } else if err.is_connect() {
        "Connection refused or host unreachable on local network".to_string()
    } else {
        err.to_string()
    }
}

async fn probe_server(client: &Client, target: &Url) -> ServerHealth {
    let started = Instant::now();
    let checked_at_ms = now_epoch_ms();
    let url_str = target.to_string();

    // Try lightweight HEAD first, then fall back to GET if HEAD is unsupported.
    let head_result = client.request(Method::HEAD, target.clone()).send().await;
    let response_result = match head_result {
        Ok(resp)
            if matches!(
                resp.status(),
                StatusCode::METHOD_NOT_ALLOWED | StatusCode::NOT_IMPLEMENTED | StatusCode::BAD_REQUEST
            ) =>
        {
            client.get(target.clone()).send().await
        }
        other => other,
    };

    match response_result {
        Ok(resp) => {
            let latency_ms = started.elapsed().as_millis() as u64;
            let status = resp.status();
            let online = status.is_success() || status.is_redirection() || status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN;
            let message = if online {
                format!("HTTP {}", status.as_u16())
            } else {
                format!("Server returned HTTP {}", status.as_u16())
            };

            ServerHealth {
                online,
                url: url_str,
                status_code: Some(status.as_u16()),
                latency_ms: Some(latency_ms),
                message,
                checked_at_ms,
            }
        }
        Err(err) => ServerHealth {
            online: false,
            url: url_str,
            status_code: None,
            latency_ms: None,
            message: format_reqwest_error(&err),
            checked_at_ms,
        },
    }
}

#[tauri::command]
async fn check_server_health(
    state: State<'_, AppState>,
    url: String,
) -> Result<ServerHealth, AppError> {
    let target = validate_url(&url)?;
    Ok(probe_server(&state.http, &target).await)
}

fn infer_stream_type(stream_url: &str, declared_type: Option<&str>) -> String {
    if let Some(t) = declared_type {
        let lower = t.trim().to_ascii_lowercase();
        if lower.contains("hls") || lower.contains("m3u8") {
            return "hls".to_string();
        }
        if lower.contains("mp4") || lower.contains("webm") || lower.contains("html5") {
            return "html5".to_string();
        }
    }

    let path = stream_url
        .split('?')
        .next()
        .unwrap_or(stream_url)
        .to_ascii_lowercase();

    if path.ends_with(".m3u8") || path.contains("/hls/") || path.contains("format=m3u8") {
        "hls".to_string()
    } else {
        "html5".to_string()
    }
}

fn resolve_stream_url(base: &Url, raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Ok(abs) = Url::parse(trimmed) {
        if matches!(abs.scheme(), "http" | "https") {
            return Some(abs.to_string());
        }
        return None;
    }

    base.join(trimmed).ok().map(|u| u.to_string())
}

fn extract_m3u_attr(header: &str, attr: &str) -> Option<String> {
    let pattern = format!("{attr}=\"");
    let start = header.find(&pattern)? + pattern.len();
    let rest = &header[start..];
    let end = rest.find('"')?;
    let val = rest[..end].trim();
    if val.is_empty() {
        None
    } else {
        Some(val.to_string())
    }
}

fn parse_m3u_playlist(body: &str, base: &Url) -> Vec<Channel> {
    let mut channels = Vec::new();
    let mut pending_name: Option<String> = None;
    let mut pending_id: Option<String> = None;
    let mut pending_category: Option<String> = None;
    let mut pending_logo: Option<String> = None;

    for raw_line in body.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }

        if line.starts_with("#EXTINF:") {
            pending_id = extract_m3u_attr(line, "tvg-id");
            pending_logo = extract_m3u_attr(line, "tvg-logo")
                .and_then(|logo| resolve_stream_url(base, &logo));
            pending_category = extract_m3u_attr(line, "group-title");

            pending_name = line
                .rsplit_once(',')
                .map(|(_, name)| name.trim().to_string())
                .filter(|name| !name.is_empty());
            continue;
        }

        if line.starts_with('#') {
            continue;
        }

        let Some(stream_url) = resolve_stream_url(base, line) else {
            pending_name = None;
            pending_id = None;
            pending_category = None;
            pending_logo = None;
            continue;
        };

        let number = channels.len() + 1;
        let name = pending_name
            .take()
            .unwrap_or_else(|| format!("Channel {number}"));
        let id = pending_id
            .take()
            .unwrap_or_else(|| format!("ch-{number}"));
        let category = pending_category
            .take()
            .unwrap_or_else(|| "General".to_string());
        let logo = pending_logo.take();
        let stream_type = infer_stream_type(&stream_url, None);

        channels.push(Channel {
            id,
            number,
            name,
            url: stream_url,
            category,
            logo,
            stream_type,
        });
    }

    channels
}

fn value_as_non_empty_string(obj: &serde_json::Map<String, Value>, keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Some(val) = obj.get(*key) {
            if let Some(s) = val.as_str() {
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            } else if let Some(n) = val.as_u64() {
                return Some(n.to_string());
            }
        }
    }
    None
}

fn extract_channel_array(value: &Value) -> Option<&Vec<Value>> {
    if let Some(arr) = value.as_array() {
        return Some(arr);
    }
    let obj = value.as_object()?;
    for key in ["channels", "streams", "items", "data", "results"] {
        if let Some(arr) = obj.get(key).and_then(Value::as_array) {
            return Some(arr);
        }
    }
    None
}

fn parse_json_channels(body: &str, base: &Url) -> Option<Vec<Channel>> {
    let parsed: Value = serde_json::from_str(body).ok()?;
    let items = extract_channel_array(&parsed)?;
    let mut channels = Vec::new();

    for item in items {
        let Some(obj) = item.as_object() else {
            continue;
        };

        if let Some(status) = value_as_non_empty_string(obj, &["status"]) {
            if status.eq_ignore_ascii_case("hidden") {
                continue;
            }
        }

        let Some(raw_stream_url) = value_as_non_empty_string(
            obj,
            &["url", "stream_url", "streamUrl", "src", "hls", "link"],
        ) else {
            continue;
        };

        let Some(stream_url) = resolve_stream_url(base, &raw_stream_url) else {
            continue;
        };

        let default_num = channels.len() + 1;
        let number = obj
            .get("number")
            .or_else(|| obj.get("num"))
            .and_then(Value::as_u64)
            .map(|n| n as usize)
            .unwrap_or(default_num);

        let name = value_as_non_empty_string(obj, &["name", "title", "label", "channel"])
            .unwrap_or_else(|| format!("Channel {number}"));

        let id = value_as_non_empty_string(obj, &["id", "channel_id", "channelId", "slug"])
            .unwrap_or_else(|| format!("ch-{number}"));

        let category =
            value_as_non_empty_string(obj, &["category", "group", "groupTitle", "genre"])
                .unwrap_or_else(|| "General".to_string());

        let logo = value_as_non_empty_string(obj, &["logo", "icon", "poster", "thumbnail"])
            .and_then(|raw_logo| resolve_stream_url(base, &raw_logo));

        let declared_type =
            value_as_non_empty_string(obj, &["streamType", "stream_type", "type", "format"]);
        let stream_type = infer_stream_type(&stream_url, declared_type.as_deref());

        channels.push(Channel {
            id,
            number,
            name,
            url: stream_url,
            category,
            logo,
            stream_type,
        });
    }

    if channels.is_empty() {
        None
    } else {
        Some(channels)
    }
}

fn build_categories(channels: &[Channel]) -> Vec<String> {
    let mut set = BTreeSet::new();
    for ch in channels {
        set.insert(ch.category.clone());
    }
    let mut categories = Vec::with_capacity(set.len() + 1);
    categories.push("All".to_string());
    categories.extend(set);
    categories
}

fn build_candidate_urls(base: &Url) -> Vec<Url> {
    let path = base.path();
    let has_specific_path = !path.is_empty() && path != "/";

    let mut urls = Vec::new();
    if has_specific_path {
        urls.push(base.clone());
        return urls;
    }

    let origin = base.clone();
    let candidates = [
        "/tv_channels.json",
        "/api/channels",
        "/channels.json",
        "/api/streams",
        "/playlist.m3u",
        "/playlist.m3u8",
        "/channels.m3u",
        "/channels.m3u8",
        "/",
    ];

    for rel in candidates {
        if let Ok(joined) = origin.join(rel) {
            urls.push(joined);
        }
    }
    urls
}

#[tauri::command]
async fn fetch_channels(
    state: State<'_, AppState>,
    url: String,
) -> Result<ChannelCatalog, AppError> {
    let base = validate_url(&url)?;
    let candidates = build_candidate_urls(&base);

    let mut attempts: Vec<String> = Vec::new();

    for candidate in candidates {
        let candidate_str = candidate.to_string();
        let response = match state.http.get(candidate.clone()).send().await {
            Ok(resp) => resp,
            Err(err) => {
                // Network-level failure on first candidate means host itself is likely unreachable.
                if err.is_connect() || err.is_timeout() {
                    return Err(AppError::Unreachable {
                        url: candidate_str,
                        reason: format_reqwest_error(&err),
                    });
                }
                attempts.push(format!("{candidate_str}: {}", format_reqwest_error(&err)));
                continue;
            }
        };

        let status = response.status();
        if !status.is_success() {
            if has_custom_path(&base) {
                return Err(AppError::HttpStatus {
                    url: candidate_str,
                    status: status.as_u16(),
                });
            }
            attempts.push(format!("{candidate_str}: HTTP {}", status.as_u16()));
            continue;
        }

        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();

        let body = response
            .text()
            .await
            .map_err(|err| AppError::ResponseRead {
                url: candidate_str.clone(),
                reason: err.to_string(),
            })?;

        let trimmed = body.trim_start();

        // Try JSON format first when header or body looks like JSON.
        if content_type.contains("json") || trimmed.starts_with('{') || trimmed.starts_with('[') {
            if let Some(channels) = parse_json_channels(trimmed, &base) {
                let categories = build_categories(&channels);
                return Ok(ChannelCatalog {
                    source_url: candidate_str,
                    format: "json".to_string(),
                    channels,
                    categories,
                    warning: None,
                });
            }
        }

        // Try M3U / M3U8 playlist format.
        if content_type.contains("mpegurl")
            || candidate_str.to_ascii_lowercase().ends_with(".m3u")
            || candidate_str.to_ascii_lowercase().ends_with(".m3u8")
            || trimmed.starts_with("#EXTM3U")
            || trimmed.starts_with("#EXTINF")
        {
            // Guard against misinterpreting a single HLS media playlist (RFC 8216) as a channel list.
            let is_media_playlist = trimmed.contains("#EXT-X-TARGETDURATION")
                || trimmed.contains("#EXT-X-MEDIA-SEQUENCE");

            if is_media_playlist {
                let single_channel = Channel {
                    id: "direct-stream".to_string(),
                    number: 1,
                    name: "Live Stream".to_string(),
                    url: candidate_str.clone(),
                    category: "Live".to_string(),
                    logo: None,
                    stream_type: "hls".to_string(),
                };
                return Ok(ChannelCatalog {
                    source_url: candidate_str,
                    format: "hls-direct".to_string(),
                    channels: vec![single_channel],
                    categories: vec!["All".to_string(), "Live".to_string()],
                    warning: Some("URL points directly to a single HLS stream.".to_string()),
                });
            }

            let channels = parse_m3u_playlist(trimmed, &base);
            if !channels.is_empty() {
                let categories = build_categories(&channels);
                return Ok(ChannelCatalog {
                    source_url: candidate_str,
                    format: "m3u".to_string(),
                    channels,
                    categories,
                    warning: None,
                });
            }
        }

        attempts.push(format!(
            "{candidate_str}: response did not contain a recognized JSON or M3U channel list"
        ));
    }

    Err(AppError::ChannelParse {
        url: base.to_string(),
        details: if attempts.is_empty() {
            "No channel endpoints responded.".to_string()
        } else {
            format!("Checked: {}", attempts.join(" | "))
        },
    })
}

fn has_custom_path(base: &Url) -> bool {
    let path = base.path();
    !path.is_empty() && path != "/"
}

fn try_run() -> Result<(), AppError> {
    let app_state = AppState::new()?;
    let startup_client = app_state.http.clone();

    let result = tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![check_server_health, fetch_channels])
        .setup(move |app| {
            let handle = app.handle().clone();
            let client = startup_client.clone();

            tauri::async_runtime::spawn(async move {
                if let Ok(default_url) = validate_url(DEFAULT_SERVER_URL) {
                    let health = probe_server(&client, &default_url).await;
                    let _ = handle.emit(HEALTH_EVENT, health);
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!());

    if let Err(err) = result {
        eprintln!("XTV encountered a fatal runtime error: {err}");
        std::process::exit(1);
    }

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if let Err(err) = try_run() {
        eprintln!("XTV failed to start: {err}");
        std::process::exit(1);
    }
}
