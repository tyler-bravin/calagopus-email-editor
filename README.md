# Email Editor for Calagopus

[![Check](https://img.shields.io/github/actions/workflow/status/tyler-bravin/calagopus-email-editor/check.yml?style=for-the-badge&label=Check)](https://github.com/tyler-bravin/calagopus-email-editor/actions/workflows/check.yml)
[![Release](https://img.shields.io/github/v/release/tyler-bravin/calagopus-email-editor?style=for-the-badge)](https://github.com/tyler-bravin/calagopus-email-editor/releases/latest)
![Calagopus](https://img.shields.io/badge/Calagopus-1.2.10+-4C8DFF?style=for-the-badge)
![Rust](https://img.shields.io/badge/Rust-000000?style=for-the-badge&logo=rust&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg?style=for-the-badge)](LICENSE)

A [Calagopus Panel](https://calagopus.com) extension that gives the panel's email templates a **live preview**. The built-in editor under **Settings → Mail Templates** lets you edit a template's HTML and variables, but not see the result: you save, trigger the email somehow, and check your inbox to see what you broke. This adds an **Email Editor** page with everything the built-in one has — templates, global and per-template variables, a **Monaco** HTML editor — plus a rendered preview that updates as you type, *before* anything is saved.

Package name: `dev.tylerbravin.emailpreview` · Requires panel `>=1.2.10` · Tested on 1.2.11

<br>

<img src="./docs/screenshots/email-editor.png" alt="Email Editor with the template list, HTML editor and a live rendered preview of the account created email">

---

### ✨ Key Features
* **Live Preview of Unsaved Changes**: The subject and HTML re-render about 400 ms after you stop typing, rendered server-side by the same engine the panel uses to send mail, so what you see is what users get. Nothing is written until you press **Save**.
* **Real Sample Data**: Templates are rendered with your own account as the `user`, plus realistic placeholders for links, codes, IPs and servers (`reset_link`, `code`, `server.name`, …), so conditionals and loops behave as they will in a real email.
* **Instant Template Errors**: A typo like an unclosed `{{ user.username` shows the renderer's actual error ("syntax error: unexpected end of input…") instead of a blank email, while the last good preview stays on screen.
* **Language Override**: Type a language code (`de`, `fr`, …) to preview the translated version of a template, with its per-language variables, without changing your account language.
* **Unknown Variable Warnings**: MiniJinja prints nothing for a variable that doesn't exist, so a typo like `{{ vars.buton }}` just makes text vanish. The preview lists every variable the template (or one of its variables) uses that nothing defines.
* **Global and Per-Template Variables**: Global Variables sit in the template list, as on the built-in page, and the panel's own variables editor sits in a tab next to the preview. Saving any variable refreshes the preview, so you can tweak a shared colour and watch the email change.
* **Colour Swatches**: Variables whose value is a colour (`#7c9fe0`, `rgb(…)`) show a swatch in the sidebar; click it to pick a new colour and save it.
* **Insert Variables at the Cursor**: Every variable a template can use is listed in the sidebar, grouped into Built-in, Template and Global, with a filter. Click one to insert `{{ variable }}` into the HTML at the cursor, or Ctrl/Cmd+click to copy it.
* **Send Test to Me**: Sends the *saved* version of the template to your own address. If mail isn't configured or the template is disabled, it tells you so instead of claiming an email went out (the panel's sender silently skips both cases).
* **Familiar Controls**: Subject, enabled switch, Save (or the panel's Save shortcut, Ctrl/Cmd+S), Reset to default and the unsaved-changes guard all work like the panel's built-in editor, and respect the same `email-templates.update` permission.
* **Fits the Window**: On wide screens the three panes fill the window and scroll on their own, so the editor and preview stay side by side.

---

### 💻 Technologies Used
* **Backend**: Rust, Axum + utoipa (OpenAPI), MiniJinja — built against the panel's `shared` crate
* **Frontend**: React, TypeScript, Mantine, TanStack Query, Monaco Editor — reusing the panel's own email template components
* **Preview sandbox**: rendered HTML is shown in a fully sandboxed `<iframe srcdoc>` (no scripts, no same-origin access)
* **CI**: GitHub Actions — builds inside a real panel checkout and packs releases with `panel-rs extensions export`

---

### 🧠 How It Works

The panel's own renderer (`shared::mail::render`) is private, so the extension re-implements it faithfully: the same MiniJinja setup, the panel `settings` and `language` globals, HTML auto-escaping for the body, and the panel's **two-pass** render of template variables (`vars.*`), which is what lets one variable reference another. The subject is rendered first in a plain-text environment and then exposed to the body as `subject`, exactly as the panel does.

The preview endpoint takes the *unsaved* subject and HTML from the editor and falls back to the saved template for anything not sent, so a preview never touches the database. Variables are resolved for the requested language through the panel's own template registry, so translations and admin-edited variables are always current. It also asks MiniJinja for every name the subject, HTML and variables use, and reports any `vars.*` that isn't defined and any other name that isn't one of the template's variables or a renderer global.

All endpoints live under `/api/admin/extensions/dev.tylerbravin.emailpreview` and require the `email-templates.read` admin permission:

| Method | Path | Body | Does |
|---|---|---|---|
| `GET` | `/templates` | | Lists templates and whether each is enabled |
| `POST` | `/preview` | `{ identifier, language?, subject?, content? }` | Renders a template (unsaved values override saved ones) and lists undefined variables |
| `POST` | `/send-test` | `{ identifier }` | Sends the saved template to the caller |

Saving, resetting and editing variables go through the panel's existing Mail Templates API.

---

### 🛠️ Installation

1. Download `dev_tylerbravin_emailpreview.c7s.zip` from the [latest release](https://github.com/tyler-bravin/calagopus-email-editor/releases/latest). Each release also has a `.sha256` file to check the download against.
2. In the panel, go to **Admin → Extensions → Install extension** and upload the zip. The panel needs to run the `:heavy` image, which rebuilds itself with the extension.
3. Open **Admin → System → Email Editor**. For **Send test to me**, configure mail under **Settings → Mail** first.

To build the zip yourself, zip the **contents** of this repository (not the folder):
```powershell
tar.exe -a -c -f dev_tylerbravin_emailpreview.c7s.zip --exclude node_modules Metadata.toml backend frontend
```

---

### 📁 Project Layout
```
Metadata.toml                    package name, display name, minimum panel version
backend/Cargo.toml               Rust crate (dependencies come from the panel's workspace)
backend/src/lib.rs               registers the admin API routes
backend/src/preview.rs           template list, preview renderer and send-test
frontend/src/index.tsx           registers the admin page
frontend/src/EmailEditorPage.tsx
frontend/src/app.css             page layout (loaded by the panel for every extension)
```

---

### 🚀 Releasing
Every push runs the **Check** workflow, which builds the extension inside the latest panel release: frontend typecheck, lint, format and build, then `cargo fmt`, `clippy` and `test`.

1. Bump `version` in `backend/Cargo.toml`.
2. Add a `## [x.y.z] - date` section to [CHANGELOG.md](CHANGELOG.md).
3. Commit, then `git tag vX.Y.Z` and `git push --tags`.

The **Release** workflow packs the extension with the panel's own `panel-rs extensions export` and publishes a GitHub release with the zip, its `.sha256`, and that version's changelog as the notes.

---

### 📄 License
[MIT](LICENSE) © Tyler Bravin. See [CHANGELOG.md](CHANGELOG.md) for release history.
