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

## Screenshots
<!-- Add images to docs/screenshots/ and reference them here, e.g.
![Main page](docs/screenshots/main.png) -->
_Coming soon._

## Requirements
Calagopus Panel **1.2.10 or newer**, running the `:heavy` image (it rebuilds itself with the
extension). Built and tested against 1.2.11.

## Installing
1. Download `dev_tylerbravin_emailpreview.c7s.zip` from the latest [release](../../releases/latest).
   Each release also has a `.sha256` file you can check the download against.
2. In the panel, go to **Admin → Extensions → Install extension** and upload the zip.

To build the zip yourself from a checkout, zip the **contents** of the repository (not the folder):
```powershell
tar -a -c -f dev_tylerbravin_emailpreview.c7s.zip Metadata.toml backend frontend
```

## Layout
```
Metadata.toml        package name, display name, panel version
backend/Cargo.toml   Rust crate (workspace deps from the panel)
backend/src/         Rust: Extension trait, routes and hooks
frontend/src/        TypeScript/React: routes, pages and form extensions
```

## Releasing
Every push is built inside the latest panel release by the **Check** workflow (frontend typecheck,
lint, format and build; `cargo fmt`, `clippy` and `test`). To release:
1. Bump `version` in `backend/Cargo.toml` and the version in this README's heading.
2. Add a `## [x.y.z] - date` section to [CHANGELOG.md](CHANGELOG.md).
3. Commit, then tag and push: `git tag vX.Y.Z` and `git push --tags`.

The **Release** workflow packs the extension with the panel's own `panel-rs extensions export` and
publishes a GitHub release with the zip, its `.sha256`, and the changelog section as notes.

## Changelog
See [CHANGELOG.md](CHANGELOG.md).

## License
[MIT](LICENSE) © Tyler Bravin
