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

- Common contact details: first name, last name, email, phone (including **Mobile Phone Number**), city, LinkedIn and website when labeled on the page. When a form has both **Legal First Name** and **Preferred First Name**, the saved first name goes in **Legal First Name**.
- **Repeated Work Experience rows:** Company, Position Title, Current Position (including **Present Employer**), Start Date, End Date, and an optional work experience description. In a labeled **Previous Employment** section, the filler can also recognize those fields when the status and dates precede the company and title inside a row.
- **Fill visible fields** opens recognized Work Experience disclosures and uses a supported Add control to create as many rows as the profile needs. The popup reports how many roles matched, how many rows were added, and any problems it encountered.
- Add a verified description as one paragraph under each role in **Edit my profile**, or import it as `experience[].description`. Profiles created before descriptions were supported can still be imported.
- Description filling supports native text controls labeled **Work Experience Details** or **Work Experience Description**. It also recognizes labels such as **Description**, **Job Description**, and **Responsibilities** within a work row. The company and title must match the profile. Review descriptions manually when a field is ambiguous, uses a custom editor, or has a shorter character limit.
- Validates calendar dates and date ranges. Supports native date and month inputs, plus common text formats such as `MM/DD/YYYY`, `MM/DD/YY`, and `MM/YYYY`.
- Recognizes labels, `aria-label`, `aria-labelledby`, placeholders, and common nested label markup.
- By default, conflicting text values and detectable user selections are preserved. To correct résumé-parser output, select **Replace existing values with my saved profile** before clicking **Fill visible fields**. This applies to that run and reports each replacement separately. The filler checks the company and title before replacing work details. Correct ambiguous company or title entries on the page before running Fill again.
- Education, address, business type, and any fields without a verified saved value require manual review.
- Emits native input and change events so many React forms register edits.

### Known limitations

- **Screenshot alone cannot reveal a website's DOM**. Some form labels may not be recognized, even if they look obvious visually.
- Automatic row creation supports native Add buttons. Generic labels such as **Add Field**, **Add Experience**, and **Add Another** require a labeled Work Experience or Employment History section. The popup distinguishes disabled Add controls, controls that need manual use, and cases with no recognized visible Add control.
- If any work experience entries need review, find their reported numbers in **Edit my profile**. Compare the company and title against existing rows before adding blank rows for missing roles. After manually adding rows, click **Fill visible fields** again. Choose current-position values yourself when the site uses a custom dropdown.
- The extension scans only the main document of the active tab, not embedded iframes or shadow roots.
- Older saved dates with errors are shown in the editor for correction. Filling skips invalid values and shows the reason.
- The profile is stored in `chrome.storage.local` on **that device/browser only**; use Export/Import JSON to copy it to a second browser. This is **not connected to the Raspberry Pi** or Job Scout database.
- It does not upload resumes: your browser can upload the PDF manually through the site's file upload control.
- Some sites may disallow automation or require additional verification; respect their terms and stop if the site blocks automation.

### Safety and privacy

- Chrome permissions: `activeTab`, `scripting`, `storage`; **no all-sites access**.
- The script runs only after you click the extension, and its message targets the document where it was injected. **Check page fields** does not load or send your profile.
- Zero network requests, no analytics, and no background tracking. Profile stays in local extension storage.
- No secret credentials, passwords, SSNs, work-authorization answers, demographic responses, or application submissions.
- Review all fields yourself. This is a form-filling helper, not a verified universal ATS robot.

### Developers

Files: `manifest.json` (permissions), `popup.{html,js}` (toolbar action), `options.{html,js}` (profile editor), `profile-values.js` (shared validation), and `fill.js` (page field detection and filling).

Local quick checks:

```bash
node --check popup.js
node --check options.js
node --check profile-values.js
node --check fill.js
python -m pip install playwright
python -m playwright install chromium
python tests/test_extension.py
```

See `AGENTS.md` for development boundaries. The files in `tests/` include synthetic forms for ordinary fields and dynamically added work rows.
