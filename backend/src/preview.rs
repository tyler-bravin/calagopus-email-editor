use shared::{State, models::user::User};
use std::collections::BTreeMap;
use utoipa_axum::{router::OpenApiRouter, routes};

/// Sample values for the variables core templates use. Anything else a template
/// declares (e.g. from another extension) is filled with a `[name]` placeholder.
async fn sample_context(
    state: &State,
    user: &User,
    available_variables: &[&str],
) -> Result<minijinja::Value, anyhow::Error> {
    let app_url = state.settings.get_as(|s| s.app.url.clone()).await?;
    let mut context: BTreeMap<minijinja::Value, minijinja::Value> = BTreeMap::new();

    for name in available_variables {
        let value = match *name {
            "user" => minijinja::Value::from(minijinja::value::Serde(user)),
            "reset_link" => format!("{app_url}/auth/reset-password?token=PREVIEW").into(),
            "verification_link" => format!("{app_url}/auth/verify-email?token=PREVIEW").into(),
            "sessions_link" => format!("{app_url}/account/sessions").into(),
            "server_link" => format!("{app_url}/server/preview").into(),
            "email" => user.email.as_str().into(),
            "code" => "123456".into(),
            "ip" => "203.0.113.7".into(),
            "user_agent" => "Mozilla/5.0 (Email Preview)".into(),
            "server" => {
                let mut server: BTreeMap<minijinja::Value, minijinja::Value> = BTreeMap::new();
                server.insert("name".into(), minijinja::Value::from("Survival (preview)"));
                server.insert("uuid".into(), "00000000-0000-0000-0000-000000000000".into());
                server.insert("uuid_short".into(), 0.into());
                server.insert(
                    "description".into(),
                    "Example server used for email previews".into(),
                );
                minijinja::Value::from_object(server)
            }
            // Globals like `settings` / `language` are added by the renderer itself.
            "settings" | "language" | "subject" => continue,
            other => format!("[{other}]").into(),
        };
        context.insert(minijinja::Value::from(*name), value);
    }

    Ok(minijinja::Value::from_object(context))
}

fn render_variables(
    environment: &mut minijinja::Environment<'_>,
    variables: &BTreeMap<compact_str::CompactString, String>,
    context: &minijinja::Value,
    html: bool,
) -> Result<(), anyhow::Error> {
    // Two passes, matching the panel, so variables can reference other variables.
    environment.add_global(
        "vars",
        minijinja::Value::from_object(BTreeMap::<minijinja::Value, minijinja::Value>::new()),
    );
    for _ in 0..2 {
        let mut rendered = BTreeMap::new();
        for (name, source) in variables {
            let value = environment
                .render_str(source, context)
                .map_err(|err| anyhow::anyhow!("variable '{name}': {err}"))?;
            rendered.insert(
                minijinja::Value::from(name.as_str()),
                if html {
                    minijinja::Value::from_safe_string(value)
                } else {
                    minijinja::Value::from(value)
                },
            );
        }
        environment.add_global("vars", minijinja::Value::from_object(rendered));
    }
    Ok(())
}

/// Mirrors the panel's own renderer (shared::mail::render), which is private.
async fn render(
    state: &State,
    language: &str,
    variables: &BTreeMap<compact_str::CompactString, String>,
    subject: &str,
    body: &str,
    context: &minijinja::Value,
) -> Result<(String, String), anyhow::Error> {
    let settings = state.settings.get().await?;
    let settings = minijinja::Value::from(minijinja::value::Serde(&*settings));

    let mut text = minijinja::Environment::new();
    text.add_global("settings", settings.clone());
    text.add_global("language", language);
    render_variables(&mut text, variables, context, false)?;
    let subject = text.render_str(subject, context)?;

    let mut html = minijinja::Environment::new();
    html.set_auto_escape_callback(|_| minijinja::AutoEscape::Html);
    html.add_global("settings", settings);
    html.add_global("language", language);
    html.add_global("subject", subject.as_str());
    render_variables(&mut html, variables, context, true)?;
    let body = html.render_str(body, context)?;

    Ok((subject, body))
}

/// Names the renderer would print as nothing: `vars.*` that no template or global variable
/// defines, and top-level names that are neither template variables nor renderer globals.
/// MiniJinja is lenient about undefined values, so a typo otherwise just vanishes from the email.
fn unknown_variables(
    sources: &[(&str, &str)],
    variables: &BTreeMap<compact_str::CompactString, String>,
    available_variables: &[&str],
) -> Vec<String> {
    const KNOWN_GLOBALS: &[&str] = &[
        "settings",
        "language",
        "subject",
        "vars",
        // MiniJinja built-in functions
        "range",
        "dict",
        "namespace",
        "debug",
    ];

    let environment = minijinja::Environment::new();
    let mut unknown = std::collections::BTreeSet::new();

    for (location, source) in sources {
        // Syntax errors are reported by the render itself.
        let Ok(template) = environment.template_from_str(source) else {
            continue;
        };
        for name in template.undeclared_variables(true) {
            let mut parts = name.split('.');
            let root = parts.next().unwrap_or_default();

            let missing = if root == "vars" {
                parts.next().is_some_and(|var| !variables.contains_key(var))
            } else {
                !available_variables.contains(&root) && !KNOWN_GLOBALS.contains(&root)
            };

            if missing {
                let shown = if root == "vars" {
                    name.splitn(3, '.').take(2).collect::<Vec<_>>().join(".")
                } else {
                    root.to_string()
                };
                unknown.insert(format!("{shown} (in {location})"));
            }
        }
    }

    unknown.into_iter().collect()
}

mod list {
    use serde::Serialize;
    use shared::{
        ApiError, GetState,
        models::user::GetPermissionManager,
        response::{ApiResponse, ApiResponseResult},
    };
    use utoipa::ToSchema;

    #[derive(ToSchema, Serialize)]
    struct Template {
        identifier: String,
        enabled: bool,
    }

    #[derive(ToSchema, Serialize)]
    struct Response {
        templates: Vec<Template>,
    }

    #[utoipa::path(get, path = "/templates", responses(
        (status = OK, body = inline(Response)),
        (status = UNAUTHORIZED, body = ApiError),
    ))]
    pub async fn route(state: GetState, permissions: GetPermissionManager) -> ApiResponseResult {
        permissions.has_admin_permission("email-templates.read")?;

        let identifiers: Vec<String> = state
            .mail
            .templates
            .get_templates()
            .iter()
            .map(|t| t.identifier.to_string())
            .collect();

        let mut templates = Vec::with_capacity(identifiers.len());
        for identifier in identifiers {
            let enabled = match state.mail.templates.get_template(&identifier) {
                Ok(t) => t.get(&state).await.map(|f| f.enabled).unwrap_or(false),
                Err(_) => false,
            };
            templates.push(Template {
                identifier,
                enabled,
            });
        }

        ApiResponse::new_serialized(Response { templates }).ok()
    }
}

mod preview_post {
    use serde::{Deserialize, Serialize};
    use shared::{
        ApiError, GetState,
        models::user::{GetPermissionManager, GetUser},
        response::{ApiResponse, ApiResponseResult},
    };
    use utoipa::ToSchema;

    #[derive(ToSchema, Deserialize)]
    pub struct Payload {
        identifier: String,
        /// Defaults to your own account language.
        language: Option<String>,
        /// Unsaved subject / HTML from the editor. Falls back to the saved template.
        subject: Option<String>,
        content: Option<String>,
    }

    #[derive(ToSchema, Serialize)]
    struct Response {
        subject: String,
        html: String,
        enabled: bool,
        language: String,
        /// Variables the template uses that are not defined, e.g. `vars.buton (in HTML)`.
        unknown_variables: Vec<String>,
    }

    #[utoipa::path(post, path = "/preview", request_body = inline(Payload), responses(
        (status = OK, body = inline(Response)),
        (status = BAD_REQUEST, body = ApiError),
        (status = UNAUTHORIZED, body = ApiError),
    ))]
    pub async fn route(
        state: GetState,
        permissions: GetPermissionManager,
        user: GetUser,
        shared::Payload(data): shared::Payload<Payload>,
    ) -> ApiResponseResult {
        permissions.has_admin_permission("email-templates.read")?;

        let template = state.mail.templates.get_template(&data.identifier)?;
        let fetched = template.get(&state).await?;
        let language = data
            .language
            .filter(|l| !l.is_empty())
            .unwrap_or_else(|| user.0.language.to_string());

        let variables = state
            .mail
            .templates
            .resolve_variables(&state, &data.identifier, &language)
            .await?;
        let context = super::sample_context(&state, &user.0, &template.available_variables).await?;
        let subject = data.subject.as_deref().unwrap_or(&fetched.subject);
        let content = data.content.as_deref().unwrap_or(&fetched.content);

        let variable_locations: Vec<(String, &str)> = variables
            .iter()
            .map(|(name, source)| (format!("vars.{name}"), source.as_str()))
            .collect();
        let mut sources = vec![("subject", subject), ("HTML", content)];
        sources.extend(
            variable_locations
                .iter()
                .map(|(location, source)| (location.as_str(), *source)),
        );
        let unknown_variables =
            super::unknown_variables(&sources, &variables, &template.available_variables);

        match super::render(&state, &language, &variables, subject, content, &context).await {
            Ok((subject, html)) => ApiResponse::new_serialized(Response {
                subject,
                html,
                enabled: fetched.enabled,
                language,
                unknown_variables,
            })
            .ok(),
            Err(err) => ApiResponse::new_serialized(ApiError::new_value(&[&format!(
                "template failed to render: {err}"
            )]))
            .with_status(axum::http::StatusCode::BAD_REQUEST)
            .ok(),
        }
    }
}

mod send_test {
    use serde::{Deserialize, Serialize};
    use shared::{
        ApiError, GetState,
        models::user::{GetPermissionManager, GetUser},
        response::{ApiResponse, ApiResponseResult},
    };
    use utoipa::ToSchema;

    #[derive(ToSchema, Deserialize)]
    pub struct Payload {
        identifier: String,
    }

    #[derive(ToSchema, Serialize)]
    struct Response {
        sent_to: String,
    }

    #[utoipa::path(post, path = "/send-test", request_body = inline(Payload), responses(
        (status = OK, body = inline(Response)),
        (status = BAD_REQUEST, body = ApiError),
        (status = UNAUTHORIZED, body = ApiError),
    ))]
    pub async fn route(
        state: GetState,
        permissions: GetPermissionManager,
        user: GetUser,
        shared::Payload(data): shared::Payload<Payload>,
    ) -> ApiResponseResult {
        permissions.has_admin_permission("email-templates.read")?;

        let template = state.mail.templates.get_template(&data.identifier)?;

        // The panel's sender returns Ok without sending anything in both of these cases,
        // so check them here rather than report a test email that never went out.
        let bad_request = |message: &str| {
            ApiResponse::new_serialized(ApiError::new_value(&[message]))
                .with_status(axum::http::StatusCode::BAD_REQUEST)
                .ok()
        };
        if matches!(
            state.settings.get().await?.mail_mode,
            shared::settings::MailMode::None
        ) {
            return bad_request(
                "Mail is not configured, so nothing can be sent. Set it up under Settings → Mail.",
            );
        }
        if !template.get(&state).await?.enabled {
            return bad_request(
                "This template is disabled (saved version), so the panel will not send it.",
            );
        }

        let context = super::sample_context(&state, &user.0, &template.available_variables).await?;

        if let Err(err) = state
            .mail
            .send_template_foreground(&state, &data.identifier, &user.0, context)
            .await
        {
            return ApiResponse::new_serialized(ApiError::new_value(&[&format!(
                "failed to send: {err}"
            )]))
            .with_status(axum::http::StatusCode::BAD_REQUEST)
            .ok();
        }

        ApiResponse::new_serialized(Response {
            sent_to: user.0.email.to_string(),
        })
        .ok()
    }
}

pub fn router(state: &State) -> OpenApiRouter<State> {
    OpenApiRouter::new()
        .routes(routes!(list::route))
        .routes(routes!(preview_post::route))
        .routes(routes!(send_test::route))
        .with_state(state.clone())
}

#[cfg(test)]
mod tests {
    use super::unknown_variables;
    use std::collections::BTreeMap;

    #[test]
    fn flags_only_undefined_names() {
        let mut variables = BTreeMap::new();
        variables.insert("button".into(), "Set {{ user.username }}".to_string());

        let html = "{{ vars.button }} {{ vars.buton }} {{ user.username }} {{ usr }} \
                    {{ settings.app.name }} {% for i in range(2) %}{{ loop.index }}{% endfor %}";
        let found = unknown_variables(
            &[("HTML", html), ("vars.button", "Set {{ user.username }}")],
            &variables,
            &["user"],
        );

        assert_eq!(found, vec!["usr (in HTML)", "vars.buton (in HTML)"]);
    }
}
