# Job Scout — Resume Form Filler (Chrome/Edge extension)

This is an **independent, deliberately small browser extension** for filling fields on job application pages **where you're already signed in**. It does **not** log in, generate resume claims, select jobs, click Next/Submit/Apply, or send information to any server.

## Install on Windows

1. Extract the ZIP to a permanent folder, e.g. `C:\Projects\job-form-filler-extension`.
2. In **Chrome**, open `chrome://extensions` (or `edge://extensions` for Edge).
3. Enable **Developer mode**.
4. Click **Load unpacked**, select the folder containing `manifest.json`.
5. Pin **Job Scout — Resume Form Filler** to your toolbar.
6. Click the extension → **Edit my profile**. Manually enter and verify facts from your resume (including exact dates), then **Save profile**. Alternatively import a verified JSON file following `profile.example.json`.
7. Navigate to a job application form in a browser tab, already logged in. Click the extension → **Check page fields** or **Fill visible fields**.
8. Review every field before you personally submit the application.

### What it fills

- Common contact details: first name, last name, email, phone, city, LinkedIn and website when labeled on the page.
- **Repeated Work Experience rows:** Company, Position Title, Current Position (native yes/no dropdown or checkbox), Start Date, End Date, and an optional work experience description.
- Add a verified description as one paragraph under each role in **Edit my profile**, or import it as `experience[].description`. Profiles created before descriptions were supported can still be imported.
- Description filling supports native text controls labeled **Work Experience Details** or **Work Experience Description**. It also recognizes labels such as **Description**, **Job Description**, and **Responsibilities** within a work row. The company and title must match the profile. Review descriptions manually when a field is ambiguous, uses a custom editor, or has a shorter character limit.
- Supports date fields (`YYYY-MM-DD`) and commonly labelled text date fields (`MM/DD/YYYY` or `MM/DD/YY`).
- Recognizes labels, `aria-label`, `aria-labelledby`, placeholders, and common nested label markup.
- Leaves existing nonempty text fields untouched. Matches already-filled work rows against company/title before filling other fields. For recognized *native* current-position dropdowns, it selects the verified Yes/No value.
- Emits native input and change events so many React forms register edits.

### Known limitations

- **Screenshot alone cannot reveal a website's DOM**. Some form labels may not be recognized, even if they look obvious visually.
- Workday and other ATS sites frequently use custom dropdown widgets, cross-origin frames, dynamic rows, and multi-step screens. This MVP deliberately skips unsupported controls instead of guessing. Add extra work rows with the site's button, then click Fill again.
- The extension scans only the main document of the active tab, not embedded iframes or shadow roots.
- The profile is stored in `chrome.storage.local` on **that device/browser only**; use Export/Import JSON to copy it to a second browser. This is **not connected to the Raspberry Pi** or Job Scout database.
- It does not upload resumes: your browser can upload the PDF manually through the site's file upload control.
- Some sites may disallow automation or require additional verification; respect their terms and stop if the site blocks automation.

### Safety and privacy

- Chrome permissions: `activeTab`, `scripting`, `storage`; **no all-sites access**.
- Content script runs only after you click the extension.
- Zero network requests, no analytics, and no background tracking. Profile stays in local extension storage.
- No secret credentials, passwords, SSNs, work-authorization answers, demographic responses, or application submissions.
- Review all fields yourself. This is a form-filling helper, not a verified universal ATS robot.

### Developers

Files: `manifest.json` (permissions), `popup.{html,js}` (toolbar action), `options.{html,js}` (profile editor), and `fill.js` (page field detection and filling).

Local quick checks:

```bash
node --check popup.js
node --check options.js
node --check fill.js
python -m pip install playwright
python -m playwright install chromium
python tests/test_extension.py
```

See `AGENTS.md` for development boundaries. The demo in `tests/fixture.html` mimics standard Work Experience HTML, **not the actual ATS website** in the screenshot.
