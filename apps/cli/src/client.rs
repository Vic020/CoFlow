use crate::{Command, Failure, Result, VERSION};
use serde_json::Value;
use std::{io::Read, time::Duration};

pub struct Client<'a> {
    pub server: &'a str,
    pub name: &'a str,
    pub command: &'a Command,
    agent: ureq::Agent,
}

impl<'a> Client<'a> {
    pub fn new(server: &'a str, name: &'a str, command: &'a Command) -> Self {
        Self {
            server,
            name,
            command,
            agent: agent(25),
        }
    }

    pub fn get(&self, path: &str, token: Option<&str>) -> Result<Value> {
        self.request("GET", path, token, None)
    }

    pub fn request(
        &self,
        method: &str,
        path: &str,
        token: Option<&str>,
        body: Option<&Value>,
    ) -> Result<Value> {
        self.send(
            method,
            path,
            token,
            "application/json",
            body.map(Value::to_string),
        )
    }

    pub fn form(&self, path: &str, fields: &[(&str, &str)]) -> Result<Value> {
        let mut encoder = url::form_urlencoded::Serializer::new(String::new());
        encoder.extend_pairs(fields.iter().copied());
        self.send(
            "POST",
            path,
            None,
            "application/x-www-form-urlencoded",
            Some(encoder.finish()),
        )
    }

    fn send(
        &self,
        method: &str,
        path: &str,
        token: Option<&str>,
        content: &str,
        body: Option<String>,
    ) -> Result<Value> {
        let mut request = self
            .agent
            .request(method, &format!("{}/api/v1{path}", self.server))
            .set("Content-Type", content);
        if let Some(token) = token {
            if !token.bytes().all(|b| b.is_ascii_graphic()) {
                return Err(Failure::new(
                    "UNAUTHENTICATED",
                    "The credential contains invalid characters.",
                ));
            }
            request = request.set("Authorization", &format!("Bearer {token}"));
        }
        let result = match &body {
            Some(raw) => request.send_string(raw),
            None => request.call(),
        };
        let response = match result {
            Ok(response) | Err(ureq::Error::Status(_, response)) => response,
            Err(_) => return Err(
                Failure::new("NETWORK_ERROR", "Could not reach CoFlow.").hint(if method == "GET" {
                    "Check COFLOW_URL and your connection, then run the read again."
                } else {
                    "Check your connection and whether the write was saved before trying again."
                }),
            ),
        };
        let status = response.status();
        let retry_after = response
            .header("Retry-After")
            .and_then(|raw| raw.parse().ok())
            .unwrap_or(0);
        let parsed = decode(response);
        if (200..300).contains(&status) {
            return parsed.ok_or_else(|| {
                Failure::new("INVALID_RESPONSE", "CoFlow did not return JSON.").hint(
                    if method == "GET" {
                        "Check COFLOW_URL points to your API server."
                    } else {
                        "Check whether the write was saved before trying again."
                    },
                )
            });
        }
        if (300..400).contains(&status) {
            return Err(
                Failure::new("NETWORK_ERROR", "CoFlow redirected the request.")
                    .hint("Use the final server URL in COFLOW_URL."),
            );
        }
        let message = parsed
            .as_ref()
            .and_then(|data| data["error"].as_str())
            .filter(|text| token.is_none_or(|credential| !text.contains(credential)))
            .unwrap_or("");
        let code = match (path, status, message) {
            ("/oauth/token", _, "authorization_pending") => "authorization_pending",
            ("/oauth/token", _, "slow_down") => "slow_down",
            ("/oauth/token", _, "access_denied") => "access_denied",
            ("/oauth/token", _, "expired_token") => "expired_token",
            (_, 400, _) => "INVALID_REQUEST",
            (_, 401, _) => "UNAUTHENTICATED",
            (_, 403, _) => "FORBIDDEN",
            (_, 404, _) => "NOT_FOUND",
            (_, 409, _) => "CONFLICT",
            (_, 429, _) => "RATE_LIMITED",
            _ => "HTTP_ERROR",
        };
        let text = if message.is_empty() {
            format!("The server returned HTTP {status}.")
        } else {
            format!("The server returned HTTP {status}. {message}")
        };
        let step = match status {
            401 => "Check COFLOW_URL and the credential for this space.".into(),
            403 if path == "/meta" || token.is_none() => {
                "Check the account, space and access rules with the credential owner.".into()
            }
            403 => format!(
                "Compare coflow whoami --json with coflow help {} --json. For missing scopes, see coflow help whoami. If scopes match, check record access and project or task limits.",
                self.name
            ),
            404 | 405 if self.command.conditional_path.as_deref() == Some(path) => {
                "Check the server supports conditional report writes. Preserve the condition when retrying.".into()
            }
            404 => format!(
                "Check the server, space and record ID. Run coflow help {}.",
                self.name
            ),
            409 if self.name.starts_with("todo ") => {
                "Read coflow todo show --id TODO_ID and coflow todo board. Check the latest changes before retrying.".into()
            }
            409 => self.command.recovery.clone().unwrap_or_else(|| {
                "Read the latest report with coflow list before trying a new write.".into()
            }),
            429 => "The server is busy. Wait before trying again.".into(),
            500..=599 if method != "GET" => {
                "Check whether the write was saved before sending it again.".into()
            }
            _ => format!("Run coflow help {} to check the inputs.", self.name),
        };
        let mut error = Failure::new(code, text).hint(step);
        error.status = Some(status);
        error.retry_after = retry_after;
        Err(error)
    }
}

fn decode(response: ureq::Response) -> Option<Value> {
    serde_json::from_reader(response.into_reader().take(32 * 1024 * 1024)).ok()
}

pub(crate) fn agent(seconds: u64) -> ureq::Agent {
    ureq::AgentBuilder::new()
        .redirects(0)
        .timeout(Duration::from_secs(seconds))
        .build()
}

const RELEASES: &str = "https://github.com/Vic020/CoFlow/releases";
const LATEST: &str = "https://api.github.com/repos/Vic020/CoFlow/releases/latest";

pub(crate) fn stable(version: &str) -> Option<[u64; 3]> {
    let mut parts = version.split('.');
    let mut result = [0; 3];
    for part in &mut result {
        let raw = parts.next()?;
        if raw.is_empty()
            || (raw.len() > 1 && raw.starts_with('0'))
            || !raw.bytes().all(|b| b.is_ascii_digit())
        {
            return None;
        }
        *part = raw.parse().ok()?;
    }
    parts.next().is_none().then_some(result)
}

fn release_status(release: &Value) -> Option<(&str, &'static str)> {
    let latest = release["tag_name"].as_str()?.strip_prefix('v')?;
    if release["draft"] != false || release["prerelease"] != false {
        return None;
    }
    version_status(latest)
}

fn redirect_status(location: &str) -> Option<(&str, &'static str)> {
    version_status(location.strip_prefix(RELEASES)?.strip_prefix("/tag/v")?)
}

fn version_status(latest: &str) -> Option<(&str, &'static str)> {
    let status = match stable(latest)?.cmp(&stable(VERSION)?) {
        std::cmp::Ordering::Greater => "available",
        std::cmp::Ordering::Equal => "current",
        std::cmp::Ordering::Less => "ahead",
    };
    Some((latest, status))
}

pub fn latest() -> Result<(String, &'static str)> {
    let error = |message| {
        Failure::new("UPDATE_CHECK_FAILED", message)
            .hint("Try coflow update check again later.")
            .hint(format!("Open {RELEASES} to check manually."))
    };
    let http = agent(10);
    let response = http
        .get(LATEST)
        .set("Accept", "application/vnd.github+json")
        .set("User-Agent", "CoFlow-CLI")
        .call();
    let release = match response {
        Ok(release) => release,
        // GitHub API quotas are shared by anonymous clients behind a NAT.
        // Only inspect the official redirect. Never follow a supplied URL.
        Err(ureq::Error::Status(403 | 429, _)) => {
            let redirect = http
                .get(&format!("{RELEASES}/latest"))
                .set("User-Agent", "CoFlow-CLI")
                .call()
                .map_err(|_| {
                    error("GitHub rate limited the check and the release page was unavailable.")
                })?;
            if matches!(redirect.status(), 301 | 302 | 303 | 307 | 308) {
                if let Some((version, status)) =
                    redirect.header("Location").and_then(redirect_status)
                {
                    return Ok((version.to_owned(), status));
                }
            }
            return Err(error(
                "GitHub did not return an official stable release tag.",
            ));
        }
        Err(_) => return Err(error("Could not check CoFlow's GitHub releases.")),
    };
    if release.status() != 200 {
        return Err(error("GitHub did not return a release."));
    }
    let release =
        decode(release).ok_or_else(|| error("GitHub did not return a stable CoFlow release."))?;
    let (latest, status) = release_status(&release)
        .ok_or_else(|| error("GitHub did not return a stable CoFlow release."))?;
    Ok((latest.to_owned(), status))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn redirect_requires_an_exact_official_tag() {
        assert_eq!(
            redirect_status(&format!("{RELEASES}/tag/v99.0.0")),
            Some(("99.0.0", "available"))
        );
        for url in [
            "https://example.org/tag/v1.2.3",
            "https://github.com/other/CoFlow/releases/tag/v1.2.3",
            &format!("{RELEASES}/tag/v1.2.3-rc1"),
            &format!("{RELEASES}/tag/v1.2.3?token=abc"),
        ] {
            assert!(redirect_status(url).is_none());
        }
    }
    #[test]
    fn update_only_accepts_stable_releases() {
        assert_eq!(
            release_status(&json!({"tag_name":"v99.0.0","draft":false,"prerelease":false})),
            Some(("99.0.0", "available"))
        );
        for tag in ["v01.0.0", "v1.0.0-rc1", "v1.0.0/extra", "v1.0.0.0"] {
            assert!(
                release_status(&json!({"tag_name":tag,"draft":false,"prerelease":false})).is_none()
            );
        }
        assert!(
            release_status(&json!({"tag_name":"v1.0.0","draft":true,"prerelease":false})).is_none()
        );
    }
}
