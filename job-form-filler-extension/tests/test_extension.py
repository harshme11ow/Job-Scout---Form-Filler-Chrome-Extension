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

@unittest.skipIf(sync_playwright is None, 'playwright not installed')
class BrowserFixtureTest(unittest.TestCase):
 def setUp(self):
    self.p=sync_playwright().start()
    browser_executable=shutil.which('chromium') or shutil.which('google-chrome')
    kwargs={'executable_path':browser_executable} if browser_executable else {}
    self.browser=self.p.chromium.launch(headless=True, args=['--no-sandbox'], **kwargs)
    self.page=self.browser.new_page()
    self.page.set_content((ROOT/'tests'/'fixture.html').read_text(encoding='utf-8'))
    self.page.evaluate('''() => {
      window.extensionCallbacks=[];
      window.chrome={runtime:{onMessage:{addListener:(fn)=>window.extensionCallbacks.push(fn)}}};
    }''')
    self.page.add_script_tag(path=str(ROOT/'fill.js'))
    self.navigations=[]
    self.page.on('framenavigated', lambda frame: self.navigations.append(frame.url) if frame == self.page.main_frame else None)
 def tearDown(self):
    try:
      self.assertEqual(self.navigations,[])
      self.assertEqual(self.page.evaluate('window.submits'),0)
    finally:
      self.browser.close();self.p.stop()
 def fill(self,profile=PROFILE):
    return self.page.evaluate('''(profile) => {let result;window.extensionCallbacks[0]({type:'FILL',profile},null,(r)=>result=r);return result;}''',profile)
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
    self.assertIn('Experience row 1: could not safely match to a profile entry; skipped',result['details'])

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
    self.assertIn('Experience 2 · description: company or title could not be confirmed (manual review)',result['details'])

 def test_profile_editor_round_trips_new_and_legacy_entries(self):
    options=self.browser.new_page()
    options.set_content((ROOT/'options.html').read_text(encoding='utf-8'))
    options.evaluate('''() => {
      window.chrome={storage:{local:{get:async()=>({}),set:async data=>{window.savedProfile=data.profile;}}}};
    }''')
    options.add_script_tag(path=str(ROOT/'options.js'))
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

if __name__ == '__main__': unittest.main(verbosity=2)
