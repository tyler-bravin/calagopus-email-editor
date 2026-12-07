# Changelog

All notable changes to this extension are documented here. Versions follow
[Semantic Versioning](https://semver.org/).

## [1.1.0] - 2026-12-07

### Added
- **Global Variables** in the template list. The preview stays open beside them, so saving a global variable shows its effect straight away.
- Colour swatches next to variables whose value is a colour, with a picker to change and save the value.
- A warning above the preview listing variables the template uses but nothing defines (e.g. a typo like `vars.buton`), which would otherwise render as nothing.
- Clicking a variable inserts it at the cursor in the HTML editor; Ctrl/Cmd+click copies it.
- The panel's Save shortcut (Ctrl/Cmd+S by default) saves the template.
- A filter box for the variables list, which is now grouped into Built-in, Template and Global.

### Changed
- Long variable names wrap instead of being cut off.
- On wide screens the editor fits the window, so the panes scroll instead of the whole page.

## [1.0.0] - 2026-12-06

First public release.

- Admin page at **System → Email Editor**: template list, subject, enabled switch, Monaco HTML editor, Save and Reset to default.
- Live preview of unsaved changes (subject and HTML), with a language override.
- Per-template variables editor.
- **Send test to me**, which sends the saved version to your own address.
- **Send test to me** reports an error when mail isn't configured or the template is disabled, instead of claiming the email was sent.
- Template render errors are shown in the preview pane with the renderer's message.
