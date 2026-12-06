# Email Editor (`dev.tylerbravin.emailpreview`) v1.0.0

An admin page at **System → Email Editor**. It is an email template editor with a **live preview**
of unsaved changes, based on the panel's own Mail Templates editor:
- template list, subject, enabled switch, Monaco HTML editor, Save, and Reset to default
- the panel's own per-template variables editor, in a tab
- a live preview that re-renders about 400 ms after typing stops (subject and HTML), with a
  language override for checking translations
- **Send test to me**, which sends the saved version to your own address

API under `/api/admin/extensions/dev.tylerbravin.emailpreview`:
- `GET /templates`
- `POST /preview` with body `{identifier, language?, subject?, content?}`
- `POST /send-test` with body `{identifier}`

All three require the `email-templates.read` admin permission.

The preview re-implements the panel's private `shared::mail::render` function: MiniJinja, a
two-pass `vars` render, and HTML auto-escaping.

## Requirements
Built and type-checked against **Calagopus Panel 1.2.11** (`release-1.2.11`).

## Installing
Zip the **contents** of this repository (not the folder itself) as `dev_tylerbravin_emailpreview.c7s.zip`:
```bash
zip -r dev_tylerbravin_emailpreview.c7s.zip Metadata.toml backend frontend
```
Then go to **Admin → Extensions → Install extension**. The panel needs the `:heavy` image, which
rebuilds itself with the extension.

Tagged releases (`v*`) also attach a ready-made `dev_tylerbravin_emailpreview.c7s.zip` to the GitHub release.

## Layout
```
Metadata.toml        package name, display name, panel version
backend/Cargo.toml   Rust crate (workspace deps from the panel)
backend/src/         Rust: Extension trait, routes and hooks
frontend/src/        TypeScript/React: routes, pages and form extensions
```

## Developing against the panel source
The backend crate uses `{ workspace = true }` dependencies, so it only builds inside the panel's
Cargo workspace:
```bash
git clone --depth 1 --branch release-1.2.11 https://github.com/calagopus/panel.git
# Backend: copy backend/ to panel/backend-extensions/dev_tylerbravin_emailpreview/ (Cargo.toml + src)
SQLX_OFFLINE=true cargo check -p dev_tylerbravin_emailpreview
# Frontend: the panel's frontend tsconfig resolves '@/...' and 'shared' imports
```
