"""Fixture-based smoke tests. Requires pip install playwright and a Chromium browser.
Run: python tests/test_extension.py
"""
from pathlib import Path
import json
import shutil
import unittest

ROOT=Path(__file__).resolve().parent.parent
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

PROFILE={
 'contact': {'first_name':'Ada','email':'ada@example.test'},
 'experience': [
    {'company':'Example University','title':'Undergraduate Researcher','start_date':'2024-09-01','end_date':'2025-05-18','current':False,
     'description':'Built a sensor fixture. Recorded calibration measurements.'},
    {'company':'Sample Foundation','title':'Outreach Coordinator','start_date':'2023-09-01','end_date':'','current':True,
     'description':'Coordinated volunteer events. Maintained the event schedule.'}
 ]
}
SEVEN_ROLE_PROFILE={**PROFILE,'experience':[*PROFILE['experience'], *[
    {'company':f'Example Company {n}','title':f'Test Role {n}','description':f'Completed work for role {n}.','current':True}
    for n in range(3,8)
]]}

@unittest.skipIf(sync_playwright is None, 'playwright not installed')
class BrowserFixtureTest(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
    cls.p=sync_playwright().start()
    cls.addClassCleanup(cls.p.stop)
    browser_executable=shutil.which('chromium') or shutil.which('google-chrome')
    kwargs={'executable_path':browser_executable} if browser_executable else {}
    cls.browser=cls.p.chromium.launch(headless=True, args=['--no-sandbox'], **kwargs)
    cls.addClassCleanup(cls.browser.close)

 def setUp(self):
    self.context=self.browser.new_context()
    self.addCleanup(self.context.close)
    self.open_fixture('fixture.html')

 def open_fixture(self, name):
    self.page=self.context.new_page()
    self.page.set_content((ROOT/'tests'/name).read_text(encoding='utf-8'))
    self.page.evaluate('''() => {
      window.extensionCallbacks=[];
      window.chrome={runtime:{onMessage:{addListener:(fn)=>window.extensionCallbacks.push(fn)}}};
    }''')
    for script in ('profile-values.js','fill.js'):
      self.page.add_script_tag(path=str(ROOT/script))
    self.navigations=[]
    self.page.on('framenavigated', lambda frame: self.navigations.append(frame.url) if frame == self.page.main_frame else None)
 def tearDown(self):
    self.assertEqual(self.navigations,[])
    self.assertEqual(self.page.evaluate('window.submits'),0)
 def fill(self,profile=PROFILE,overwrite=False):
    return self.page.evaluate('''message => new Promise(resolve => window.extensionCallbacks[0](message,null,resolve))''',
                              {'type':'FILL','profile':profile,'overwrite':overwrite})
 def test_values_are_filled_correctly_no_submit(self):
    result=self.fill()
    self.assertGreaterEqual(result['filled'],5)
    self.assertEqual(self.page.locator('#end-1').input_value(),'05/18/25')
    self.assertEqual(self.page.locator('#company-2').input_value(),'Sample Foundation')
    self.assertEqual(self.page.locator('#title-2').input_value(),'Outreach Coordinator')
    self.assertEqual(self.page.locator('#current-2').input_value(),'Yes')
    self.assertEqual(self.page.locator('#start-2').input_value(),'2023-09-01')
    self.assertEqual(self.page.locator('#first').input_value(),'Ada')
    self.assertEqual(self.page.locator('#mail').input_value(),'ada@example.test')
    for row,job in enumerate(PROFILE['experience'],1):
      self.assertEqual(self.page.locator(f'#description-{row}').input_value(),job['description'])
    self.assertEqual(self.page.locator('#project-description').input_value(),'')
    self.assertIn('description-1',self.page.evaluate('window.changes'))
    self.assertIn('end-1',self.page.evaluate('window.changes'))
 def test_existing_text_is_never_overwritten(self):
    self.page.locator('#end-1').fill('12/31/24')
    self.page.locator('#description-1').fill('Already entered by the applicant.')
    r=self.fill()
    self.assertEqual(self.page.locator('#end-1').input_value(),'12/31/24')
    self.assertEqual(self.page.locator('#description-1').input_value(),'Already entered by the applicant.')
    self.assertTrue(any('description: already has a different value' in x for x in r['details']))
 def test_mismatching_existing_work_is_skipped(self):
    self.page.locator('#company-1').fill('Another Employer')
    r=self.fill()
    self.assertEqual(self.page.locator('#title-1').input_value(),'Undergraduate Researcher')
    self.assertEqual(self.page.locator('#end-1').input_value(),'')
    self.assertEqual(self.page.locator('#description-1').input_value(),'')
    self.assertTrue(any('safely match' in x for x in r['details']))
 def test_inspect_reports_labels(self):
    r=self.page.evaluate('''() => {let result;window.extensionCallbacks[0]({type:'INSPECT'},null,(x)=>result=x);return result;}''')
    self.assertIn('company',[f['kind'] for f in r['fields']])
    self.assertIn('current',[f['kind'] for f in r['fields']])
    self.assertIn({'label':'Work Experience Details','kind':'description'},r['fields'])
    self.assertEqual(self.page.locator('#description-1').input_value(),'')
    self.assertEqual(self.page.evaluate('window.changes'),[])
 def test_idempotent_repeat(self):
    self.fill(); first=self.page.evaluate('window.changes.length'); second=self.fill()
    self.assertEqual(self.page.evaluate('window.changes.length'),first)
    self.assertEqual(second['filled'],0)

 def test_existing_title_reserves_role_before_blank_row(self):
    self.page.locator('#company-1').fill('')
    self.page.locator('#title-1').fill('')
    self.page.locator('#title-2').fill(PROFILE['experience'][0]['title'])
    self.fill()
    self.assertEqual(self.page.locator('#description-1').input_value(),PROFILE['experience'][1]['description'])
    self.assertEqual(self.page.locator('#description-2').input_value(),PROFILE['experience'][0]['description'])

 def test_ambiguous_company_skips_description(self):
    second_role={**PROFILE['experience'][1],'company':PROFILE['experience'][0]['company']}
    self.page.locator('#title-1').fill('')
    result=self.fill({**PROFILE,'experience':[PROFILE['experience'][0],second_role]})
    self.assertEqual(self.page.locator('#description-1').input_value(),'')
    self.assertEqual(self.page.locator('#company-2').input_value(),'')
    self.assertIn('Experience row 1: could not safely match to a profile entry (existing company or title matches multiple saved entries)',result['details'])

 def test_ambiguous_or_unsupported_description_fields_are_skipped(self):
    self.page.locator('#work-1').evaluate('row => row.insertAdjacentHTML("beforeend", `<label>Responsibilities<textarea id="duplicate"></textarea></label>`)')
    self.page.locator('#description-2').evaluate('field => field.readOnly = true')
    result=self.fill()
    for selector in ['#description-1','#duplicate','#description-2']:
      self.assertEqual(self.page.locator(selector).input_value(),'')
    self.assertIn('Experience 1 · description: multiple description fields (manual review)',result['details'])
    self.assertIn('Experience 2 · description: unsupported description control (manual)',result['details'])

 def test_description_too_long_for_field_is_skipped(self):
    self.page.locator('#description-1').evaluate('field => field.maxLength = 10')
    result=self.fill()
    self.assertEqual(self.page.locator('#description-1').input_value(),'')
    self.assertIn('Experience 1 · description: description exceeds the field limit (manual review)',result['details'])

 def test_description_requires_the_page_to_accept_the_row_identity(self):
    self.page.locator('#company-2').evaluate('field => field.addEventListener("input", () => { field.value = ""; })')
    result=self.fill()
    self.assertEqual(self.page.locator('#description-2').input_value(),'')
    self.assertEqual(self.page.locator('#start-2').input_value(),'')
    self.assertEqual(self.page.locator('#current-2').input_value(),'No')
    self.assertIn('Experience row 2: company or title could not be confirmed; remaining fields skipped (manual review)',result['details'])

 def test_work_rows_ignore_nearby_sections_and_contact_lookalikes(self):
    self.page.locator('#end-1').evaluate('field => { field.remove(); document.querySelector(`[for="${field.id}"]`).remove(); }')
    self.page.locator('#work-1').evaluate('row => row.insertAdjacentHTML("beforeend", `<label>City<input id="work-city"></label>`)')
    self.page.locator('#work-2').evaluate('row => row.insertAdjacentHTML("beforebegin", `<fieldset><label>End Date<input id="school-end"></label></fieldset>`)')
    self.page.locator('#contact').evaluate('row => row.insertAdjacentHTML("beforeend", `<label>LinkedIn Recruiter Name<input id="recruiter"></label><label>LinkedIn Profile URL (optional)<input id="linkedin"></label><fieldset disabled><label>City<input id="disabled-city"></label></fieldset>`)')
    profile={**PROFILE,'contact':{**PROFILE['contact'],'city':'Example City','linkedin':'https://example.test/profile'}}
    self.fill(profile)
    for selector in ('#work-city','#school-end','#recruiter','#disabled-city'):
      self.assertEqual(self.page.locator(selector).input_value(),'')
    self.assertEqual(self.page.locator('#linkedin').input_value(),profile['contact']['linkedin'])

 def test_ambiguous_position_titles_skip_row(self):
    self.page.locator('#work-2').evaluate('row => row.insertAdjacentHTML("beforeend", `<label>Job Title<input id="other-title"></label>`)')
    result=self.fill()
    self.assertEqual(self.page.locator('#company-2').input_value(),'')
    self.assertEqual(self.page.locator('#description-2').input_value(),'')
    self.assertIn('Experience row 2: missing or ambiguous position title field (manual review)',result['details'])

 def test_separate_forms_are_not_combined_into_one_work_row(self):
    self.page.evaluate('''() => document.body.insertAdjacentHTML('beforeend',
      '<form><label>Company<input id="isolated-company"></label></form>' +
      '<form><label>Job Title<input id="isolated-title"></label></form>')''')
    third={'company':'Example Lab','title':'Lab Technician','current':True}
    result=self.fill({**PROFILE,'experience':[*PROFILE['experience'],third]})
    self.assertEqual(self.page.locator('#isolated-company').input_value(),'')
    self.assertEqual(self.page.locator('#isolated-title').input_value(),'')
    self.assertIn('Experience row 3: missing or ambiguous position title field (manual review)',result['details'])

 def test_duplicate_contact_fields_are_reported_and_left_blank(self):
    self.page.locator('#contact').evaluate('row => row.insertAdjacentHTML("beforeend", `<label>Email<input id="other-email"></label>`)')
    result=self.fill()
    self.assertEqual(self.page.locator('#mail').input_value(),'')
    self.assertEqual(self.page.locator('#other-email').input_value(),'')
    self.assertIn('Contact · email: multiple matching fields (manual review)',result['details'])

 def test_preserves_selected_status_and_skips_conflicting_end_date(self):
    self.page.locator('#current-1').select_option('Yes')
    result=self.fill()
    self.assertEqual(self.page.locator('#current-1').input_value(),'Yes')
    self.assertEqual(self.page.locator('#end-1').input_value(),'')
    self.assertIn('Experience 1 · current position: already has a different value (manual review)',result['details'])
    self.assertIn('Experience 1 · end date: current-position choice needs review first',result['details'])

 def test_checkbox_fills_without_click_and_keeps_focus(self):
    self.page.locator('#current-2').evaluate('''field => {
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.id = field.id;
      field.replaceWith(checkbox);
      window.statusClicks = 0;
      checkbox.addEventListener('click', () => window.statusClicks++);
    }''')
    self.page.locator('#project-description').focus()
    self.fill()
    self.assertTrue(self.page.locator('#current-2').is_checked())
    self.assertEqual(self.page.evaluate('window.statusClicks'),0)
    self.assertEqual(self.page.evaluate('document.activeElement.id'),'project-description')

 def test_indeterminate_current_checkbox_leaves_end_date_for_review(self):
    self.page.locator('#current-1').evaluate('''field => {
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.id = field.id;
      checkbox.indeterminate = true;
      field.replaceWith(checkbox);
    }''')
    result=self.fill()
    self.assertEqual(self.page.locator('#end-1').input_value(),'')
    self.assertIn('Experience 1 · current position: current-position checkbox is indeterminate (manual review)',result['details'])

 def test_invalid_dates_are_skipped_and_month_formats_are_supported(self):
    self.page.locator('#start-1').evaluate('field => { field.type = "month"; field.value = ""; }')
    self.page.locator('#end-1').evaluate('field => field.placeholder = "MM/YYYY"')
    first,second=PROFILE['experience']
    profile={**PROFILE,'experience':[first,{**second,'start_date':'2025-02-29'}]}
    result=self.fill(profile)
    self.assertEqual(self.page.locator('#start-1').input_value(),'2024-09')
    self.assertEqual(self.page.locator('#end-1').input_value(),'05/2025')
    self.assertEqual(self.page.locator('#start-2').input_value(),'')
    self.assertIn('Experience 2 · start date: invalid calendar date (manual review)',result['details'])

 def test_contradictory_date_range_leaves_end_blank(self):
    first,second=PROFILE['experience']
    result=self.fill({**PROFILE,'experience':[{**first,'end_date':'2024-08-31'},second]})
    self.assertEqual(self.page.locator('#end-1').input_value(),'')
    self.assertIn('Experience 1 · end date: end date precedes start date (manual review)',result['details'])

 def test_opens_collapsed_work_and_fills_all_seven_roles(self):
    self.open_fixture('work_rows_fixture.html')
    jobs=SEVEN_ROLE_PROFILE['experience']
    profile={**SEVEN_ROLE_PROFILE,'experience':[jobs[4],*jobs[:4],*jobs[5:]]}
    inspected=self.page.evaluate('''() => {let result;window.extensionCallbacks[0]({type:'INSPECT'},null,r=>result=r);return result;}''')
    self.assertNotIn('company',[field['kind'] for field in inspected['fields']])
    self.assertFalse(self.page.locator('#work-history').evaluate('section => section.open'))
    self.assertEqual(self.page.evaluate('window.workClicks'),0)

    result=self.fill(profile)
    self.assertEqual(result['workRowsAdded'],6)
    self.assertEqual(result['workSectionsOpened'],8)
    self.assertEqual(result['workExperiencesMatched'],7)
    self.assertEqual(result['workExperiencesRequested'],7)
    rows=self.page.locator('#work-rows > details')
    self.assertEqual(rows.count(),7)
    self.assertEqual(rows.first.locator('.company').input_value(),PROFILE['experience'][0]['company'])
    wanted={job['company']:(job['title'],job['description']) for job in profile['experience']}
    actual={row.locator('.company').input_value():(row.locator('.title').input_value(),row.locator('.description').input_value()) for row in rows.all()}
    self.assertEqual(actual,wanted)
    self.assertEqual(self.page.evaluate('[window.workClicks, window.otherClicks]'),[6,0])
    repeated=self.fill(profile)
    self.assertEqual(repeated['filled'],0)
    self.assertEqual(repeated['workRowsAdded'],0)
    self.assertEqual(self.page.evaluate('window.workClicks'),6)

 def test_creates_all_rows_from_empty_section_with_temporarily_disabled_add(self):
    self.open_fixture('work_rows_fixture.html')
    self.page.evaluate('''() => {
      document.getElementById('work-rows').replaceChildren();
      document.getElementById('work-add').textContent = 'Add Another';
      window.reenableDelay = 240;
    }''')
    result=self.fill(SEVEN_ROLE_PROFILE)
    self.assertEqual(result['workRowsAdded'],7)
    self.assertEqual(result['workExperiencesMatched'],7)
    self.assertEqual(self.page.locator('#work-rows .company').evaluate_all('fields => fields.map(field => field.value)'),
                     [job['company'] for job in SEVEN_ROLE_PROFILE['experience']])
    self.assertEqual(self.page.evaluate('[window.workClicks, window.otherClicks]'),[7,0])

 def test_opens_aria_controlled_work_panel_and_waits_for_lazy_content(self):
    self.open_fixture('work_rows_fixture.html')
    self.page.evaluate('''() => {
      const details = document.getElementById('work-history');
      const content = document.getElementById('work-area');
      const panel = document.createElement('div');
      panel.id = 'lazy-work';
      panel.hidden = true;
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.id = 'show-work';
      toggle.textContent = 'Show Work Experience';
      toggle.setAttribute('aria-expanded','false');
      toggle.setAttribute('aria-controls',panel.id);
      toggle.addEventListener('click', () => {
        toggle.setAttribute('aria-expanded','true');
        panel.hidden = false;
        setTimeout(() => panel.append(content), 160);
      });
      details.replaceWith(toggle,panel);
      content.querySelector('#work-add').textContent = 'Add Experience';
    }''')
    result=self.fill()
    self.assertEqual(result['workExperiencesMatched'],2)
    self.assertEqual(result['workRowsAdded'],1)
    self.assertEqual(self.page.locator('#show-work').get_attribute('aria-expanded'),'true')

 def test_stops_at_portal_row_limit_and_reports_remaining_roles(self):
    self.open_fixture('work_rows_fixture.html')
    self.page.evaluate('window.rowLimit = 2')
    third={'company':'Example Lab','title':'Lab Technician','current':True}
    result=self.fill({**PROFILE,'experience':[*PROFILE['experience'],third]})
    self.assertEqual(result['workExperiencesMatched'],2)
    self.assertEqual(result['workRowsAdded'],1)
    self.assertIn('A work experience Add control is disabled. Check the site for required fields or a row limit.',result['details'])
    self.assertTrue(any(line.startswith('Saved experience numbers needing review: 3.') for line in result['details']))
    self.assertEqual(self.page.evaluate('[window.workClicks, window.otherClicks]'),[1,0])

 def test_add_failure_does_not_retry_or_click_other_buttons(self):
    self.open_fixture('work_rows_fixture.html')
    self.page.evaluate('window.addBehavior = "noop"')
    result=self.fill()
    self.assertEqual(result['workExperiencesMatched'],1)
    self.assertEqual(result['workRowsAdded'],0)
    self.assertIn('The Add control did not show another editable work experience row. Add the remaining rows manually.',result['details'])
    self.assertEqual(self.page.evaluate('[window.workClicks, window.otherClicks]'),[1,0])

 def test_dialog_stops_preparation_before_fields_are_filled(self):
    self.open_fixture('work_rows_fixture.html')
    self.page.evaluate('window.addBehavior = "dialog"')
    result=self.fill()
    self.assertEqual(result['filled'],0)
    self.assertIn('The site opened a dialog while preparing work rows. Review it manually.',result['details'])
    self.assertEqual(self.page.locator('#first').input_value(),'')
    self.assertEqual(self.page.evaluate('[window.workClicks, window.otherClicks]'),[1,0])

 def test_add_handler_cannot_submit_the_application(self):
    self.open_fixture('work_rows_fixture.html')
    self.page.evaluate('window.addBehavior = "submit"')
    result=self.fill()
    self.assertEqual(result['filled'],0)
    self.assertIn('The work experience Add control attempted to submit the form. The action was stopped.',result['details'])
    self.assertEqual(self.page.evaluate('[window.workClicks, window.otherClicks]'),[1,0])

 def test_ambiguous_add_buttons_are_left_for_manual_review(self):
    self.open_fixture('work_rows_fixture.html')
    self.page.locator('#work-area').evaluate('area => area.insertAdjacentHTML("beforeend", `<button type="button">Add Another</button>`)')
    result=self.fill()
    self.assertEqual(result['workExperiencesMatched'],1)
    self.assertIn('Multiple work experience Add controls matched. Choose the correct one manually.',result['details'])

 def test_profile_page_adds_a_row_and_preserves_existing_profile_values(self):
    self.open_fixture('profile_work_fixture.html')
    profile={**PROFILE,'contact':{'phone':'2025550100'}}
    result=self.fill(profile)
    self.assertEqual(result['workExperiencesMatched'],2)
    self.assertEqual(result['workRowsAdded'],1)
    self.assertEqual(self.page.locator('#phone').input_value(),'2025550100')
    self.assertEqual(self.page.locator('#existing-company').input_value(),'Different Company')
    self.assertEqual(self.page.locator('#existing-title').input_value(),'Other Role')
    self.assertEqual(self.page.locator('.company').input_value(),PROFILE['experience'][1]['company'])
    self.assertIn('Experience 1 · current position: unsupported Yes/No control (manual)',result['details'])
    self.assertIn('Experience row 2: could not safely match to a profile entry (existing company or title differs from the saved profile)',result['details'])
    self.assertEqual(self.fill(profile)['filled'],0)
    self.assertEqual(self.page.evaluate('window.addClicks'),1)
    self.assertEqual(self.page.evaluate('window.statusClicks'),0)

 def test_profile_page_reports_link_add_for_manual_use(self):
    self.open_fixture('profile_work_fixture.html')
    self.page.locator('#work-add').evaluate('button => button.outerHTML = `<a href="#new-row">Add More Work Experiences</a>`')
    result=self.fill()
    self.assertEqual(result['workRowsAdded'],0)
    self.assertIn('A work experience Add control needs manual use. If it opens a blank row, run Fill again.',result['details'])
    self.assertTrue(any(line.startswith('Saved experience numbers needing review: 2.') for line in result['details']))

 def test_profile_page_reports_when_there_is_no_visible_add(self):
    self.open_fixture('profile_work_fixture.html')
    self.page.locator('#work-add').evaluate('button => button.hidden = true')
    result=self.fill()
    self.assertEqual(result['workRowsAdded'],0)
    self.assertEqual(self.page.evaluate('window.addClicks'),0)
    self.assertIn('No recognized work experience Add control is visible. Check below the work rows for a manual Add option.',result['details'])

 def test_previous_employment_adds_five_rows_and_pairs_dates_before_company(self):
    self.open_fixture('previous_employment_fixture.html')
    result=self.fill(SEVEN_ROLE_PROFILE)
    self.assertEqual(result['workExperiencesMatched'],7)
    self.assertEqual(result['workRowsAdded'],5)
    self.assertEqual(result['replaced'],0)
    self.assertEqual(self.page.locator('.start').nth(0).input_value(),'09/02/2024')
    self.assertEqual(self.page.locator('.start').nth(1).input_value(),'09/01/2023')
    self.assertEqual(self.page.evaluate('[window.workClicks, window.educationClicks]'),[5,0])
    self.assertEqual(self.fill(SEVEN_ROLE_PROFILE)['workRowsAdded'],0)

 def test_overwrite_repairs_matched_rows_and_updates_only_supported_contact_fields(self):
    self.open_fixture('previous_employment_fixture.html')
    profile={**PROFILE,'contact':{'first_name':'Ada','last_name':'Example','city':'Verified City'}}
    result=self.fill(profile,overwrite=True)
    self.assertEqual(result['workExperiencesMatched'],2)
    self.assertEqual(result['replaced'],7)
    self.assertEqual(self.page.locator('.present').nth(0).input_value(),'No')
    self.assertEqual(self.page.locator('.start').nth(0).input_value(),'09/01/2024')
    self.assertEqual(self.page.locator('.end').nth(0).input_value(),'05/18/2025')
    self.assertEqual(self.page.locator('.description').nth(0).input_value(),PROFILE['experience'][0]['description'])
    self.assertEqual(self.page.locator('.present').nth(1).input_value(),'Yes')
    for selector,value in {'#legal-first':'Ada','#legal-last':'Example','#city':'Verified City',
                           '#preferred-first':'Preferred','#address':'Existing Address',
                           '#education-start':'08/12/2024','#education-end':'05/05/2028'}.items():
      self.assertEqual(self.page.locator(selector).input_value(),value)
    self.assertEqual(self.page.locator('.industry').nth(0).input_value(),'Imported Industry')
    self.assertEqual(self.fill(profile,overwrite=True)['replaced'],0)

 def test_overwrite_keeps_unmatched_work_rows_for_manual_review(self):
    self.open_fixture('previous_employment_fixture.html')
    self.page.locator('#employment-add').evaluate('button => button.disabled = true')
    self.page.locator('.company').nth(0).fill('Unmatched Employer')
    result=self.fill(overwrite=True)
    self.assertEqual(result['workExperiencesMatched'],1)
    self.assertEqual(self.page.locator('.company').nth(0).input_value(),'Unmatched Employer')
    self.assertEqual(self.page.locator('.start').nth(0).input_value(),'09/02/2024')
    self.assertEqual(self.page.locator('.present').nth(0).input_value(),'Yes')
    self.assertIn('Experience row 1: could not safely match to a profile entry (existing company or title differs from the saved profile)',result['details'])
    self.assertEqual(self.page.evaluate('[window.workClicks, window.otherClicks]'),[0,0])

 def open_options(self, setup, profile=None):
    options=self.context.new_page()
    options.set_content((ROOT/'options.html').read_text(encoding='utf-8'))
    options.evaluate(setup,profile)
    for script in ('profile-values.js','options.js'):
      options.add_script_tag(path=str(ROOT/script))
    return options

 def test_profile_editor_round_trips_new_and_legacy_entries(self):
    options=self.open_options('''() => {
      window.chrome={storage:{local:{get:async()=>({}),set:async data=>{window.savedProfile=data.profile;}}}};
    }''')
    first,second=PROFILE['experience']
    old_entry={key:value for key,value in second.items() if key!='description'}
    imported={**PROFILE,'experience':[{**first,'description':'  Built a sensor fixture.\nRecorded calibration measurements.  '},old_entry]}
    options.locator('#file').set_input_files({'name':'profile.json','mimeType':'application/json','buffer':json.dumps(imported).encode()})
    options.wait_for_function('document.querySelector("#status").textContent.includes("Profile imported")')
    self.assertEqual(options.locator('textarea').first.input_value(),first['description'])
    self.assertEqual(options.locator('textarea').last.input_value(),'')
    self.assertEqual(options.evaluate('window.savedProfile.experience'),[first,old_entry])
    with options.expect_download() as downloaded:
      options.locator('#export').click()
    exported=json.loads(Path(downloaded.value.path()).read_text(encoding='utf-8'))
    self.assertEqual(exported['experience'],[first,old_entry])
    result=self.fill(exported)
    self.assertEqual(self.page.locator('#description-2').input_value(),'')
    self.assertIn('Experience 2 · description: no verified value',result['details'])

 def test_failed_import_preserves_editor_and_reports_storage_error(self):
    options=self.open_options('''profile => {
      window.chrome = {storage: {local: {
        get: async () => ({profile}),
        set: () => new Promise((resolve, reject) => { window.rejectWrite = () => reject(new Error('Storage unavailable')); })
      }}};
    }''',PROFILE)
    description=options.locator('textarea').first
    description.fill('Unsaved edits')
    payload=json.dumps({'contact':{},'experience':[]}).encode()
    options.locator('#file').set_input_files({'name':'profile.json','mimeType':'application/json','buffer':payload})
    options.wait_for_function('typeof window.rejectWrite === "function"')
    self.assertTrue(options.locator('#save').is_disabled())
    options.evaluate('window.rejectWrite()')
    options.wait_for_function('document.querySelector("#status").textContent.includes("Import failed: Storage unavailable")')
    self.assertEqual(description.input_value(),'Unsaved edits')
    self.assertTrue(options.locator('#save').is_enabled())

 def test_json_with_invalid_field_types_is_rejected_before_saving(self):
    options=self.open_options('''profile => {
      window.chrome = {storage: {local: {
        get: async () => ({profile}), set: async () => { window.saved = true; }
      }}};
    }''',PROFILE)
    payload=json.dumps({'experience':[{'company': ['invalid']}]}).encode()
    options.locator('#file').set_input_files({'name':'profile.json','mimeType':'application/json','buffer':payload})
    options.wait_for_function('document.querySelector("#status").textContent.includes("company must be text")')
    self.assertIsNone(options.evaluate('window.saved'))
    self.assertEqual(options.locator('textarea').count(),2)

 def test_editor_exposes_invalid_legacy_date_until_corrected(self):
    first,second=PROFILE['experience']
    profile={**PROFILE,'experience':[{**first,'start_date':'2025-02-29','current':'false'},second]}
    options=self.open_options('''profile => {
      window.chrome={storage:{local:{get:async()=>({profile}),set:async data=>{window.savedProfile=data.profile;}}}};
    }''',profile)
    start=options.get_by_label('Start date (YYYY-MM-DD)',exact=True).first
    self.assertEqual(start.input_value(),'2025-02-29')
    options.locator('#save').click()
    self.assertIn('valid start date',options.locator('#status').inner_text())
    self.assertIsNone(options.evaluate('window.savedProfile'))
    start.fill('2024-02-29')
    options.locator('#save').click()
    options.wait_for_function('Boolean(window.savedProfile)')
    self.assertEqual(options.evaluate('window.savedProfile.experience[0]'),{**first,'start_date':'2024-02-29'})

 def test_popup_inspects_without_profile_and_targets_the_injected_document(self):
    popup=self.context.new_page()
    popup.set_content((ROOT/'popup.html').read_text(encoding='utf-8'))
    popup.evaluate('''() => {
      window.calls = [];
      window.chrome = {
        storage: {local: {get: async () => { throw new Error('Inspection read storage'); }}},
        scripting: {executeScript: async request => { window.calls.push(request.files); return [{documentId:'test-document'}]; }},
        tabs: {query: async () => [{id:12}], sendMessage: async (...args) => { window.calls.push(args); return {fields:[]}; }}
      };
    }''')
    popup.add_script_tag(path=str(ROOT/'popup.js'))
    popup.locator('#overwrite').check()
    popup.locator('#inspect').click()
    popup.wait_for_function('document.querySelector("#result").textContent.includes("Detected 0 visible controls")')
    self.assertEqual(popup.evaluate('window.calls'),[['profile-values.js','fill.js'],[12,{'type':'INSPECT'},{'documentId':'test-document'}]])

 def test_popup_overwrite_applies_to_one_fill(self):
    popup=self.context.new_page()
    popup.set_content((ROOT/'popup.html').read_text(encoding='utf-8'))
    popup.evaluate('''profile => {
      window.messages = [];
      window.chrome = {
        storage: {local: {get: async () => ({profile})}},
        scripting: {executeScript: async () => [{documentId:'test-document'}]},
        tabs: {query: async () => [{id:12}], sendMessage: async (tab, message) => {
          window.messages.push(message);
          return {filled:0,replaced:1,unchanged:0,skipped:0,details:[]};
        }}
      };
    }''',PROFILE)
    popup.add_script_tag(path=str(ROOT/'popup.js'))
    popup.locator('#overwrite').check()
    popup.locator('#fill').click()
    popup.wait_for_function('document.querySelector("#result").textContent.includes("Existing fields replaced: 1")')
    self.assertFalse(popup.locator('#overwrite').is_checked())
    popup.locator('#fill').click()
    popup.wait_for_function('window.messages.length === 2')
    self.assertEqual(popup.evaluate('window.messages.map(message => message.overwrite ?? false)'),[True,False])

if __name__ == '__main__': unittest.main(verbosity=2)
