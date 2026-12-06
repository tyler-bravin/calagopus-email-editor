# Changelog

All notable changes to this extension are documented here. Versions follow
[Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-06

First public release.

- Admin page at **System → Email Editor**: template list, subject, enabled switch, Monaco HTML editor, Save and Reset to default.
- Live preview of unsaved changes (subject and HTML), with a language override.
- Per-template variables editor.
- **Send test to me**, which sends the saved version to your own address.
- **Send test to me** reports an error when mail isn't configured or the template is disabled, instead of claiming the email was sent.
- Template render errors are shown in the preview pane with the renderer's message.
