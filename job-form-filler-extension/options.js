const CONTACT = [
  ['first_name','First name'], ['last_name','Last name'], ['email','Email'],
  ['phone','Phone'], ['city','City'], ['linkedin','LinkedIn profile URL'],
  ['website','Portfolio / website URL']
];
const {isCalendarDate, currentPosition} = globalThis.jobScoutProfileValues;
let state = {contact:{},experience:[]};
const e = id => document.getElementById(id);
function input(label, value, onInput, type='text') {
  const wrap = document.createElement('label'); wrap.textContent = label;
  const el = document.createElement('input'); el.type = type; el.value = value ?? '';
  el.addEventListener('input', () => onInput(el.value));
  wrap.appendChild(el);return wrap;
}
function draw() {
  e('contact').replaceChildren(...CONTACT.map(([id,title])=>input(title,state.contact[id],v=>state.contact[id]=v)));
  const container = e('experience');container.replaceChildren();
  state.experience.forEach((job,index)=>{
    const card = document.createElement('div');card.className='card';
    const heading = document.createElement('div');heading.className='experience-title';
    const title = document.createElement('strong');title.textContent=`Experience ${index+1}`;
    const remove=document.createElement('button');remove.className='danger';remove.textContent='Remove';
    remove.addEventListener('click',()=>{ state.experience.splice(index,1);draw(); });
    heading.append(title,remove);
    const fields=document.createElement('div');fields.className='grid';
    const defs=[['company','Company'],['title','Position title'],['start_date','Start date (YYYY-MM-DD)'],['end_date','End date (YYYY-MM-DD)']];
    for (const [key, display] of defs) {
      // Use a text field to expose invalid dates saved by earlier versions so the user can correct them.
      const type = key.endsWith('_date') && (!job[key] || isCalendarDate(job[key])) ? 'date' : 'text';
      fields.append(input(display, job[key], value => { job[key] = value; }, type));
    }
    const check=document.createElement('label');check.className='check';
    const toggle=document.createElement('input');toggle.type='checkbox';toggle.checked=Boolean(job.current);
    toggle.addEventListener('change',()=>{job.current=toggle.checked;});
    check.append(toggle,document.createTextNode(' Current position'));
    fields.append(check);

    const descriptionLabel = document.createElement('label');
    descriptionLabel.className = 'experience-description';
    descriptionLabel.textContent = 'Work experience description';
    const description = document.createElement('textarea');
    description.rows = 4;
    description.value = job.description ?? '';
    description.addEventListener('input', () => { job.description = description.value; });
    descriptionLabel.append(description);

    card.append(heading,fields,descriptionLabel);container.append(card);
  });
}
function normalize(profile, {allowInvalidDates = false} = {}) {
  if(!profile||typeof profile!=='object'||!Array.isArray(profile.experience)) throw new Error('Profile must have an experience array.');
  const text = (value, label) => {
    if (value == null) return '';
    if (typeof value !== 'string') throw new Error(`${label} must be text.`);
    return value.trim();
  };
  if (profile.contact != null && (typeof profile.contact !== 'object' || Array.isArray(profile.contact))) {
    throw new Error('Contact must be an object.');
  }
  const work = profile.experience.map((job,i)=>{
    if (!job || typeof job !== 'object' || Array.isArray(job)) throw new Error(`Experience ${i+1} is invalid.`);
    const label = `Experience ${i+1}`;
    const current = currentPosition(job.current);
    if (job.current != null && current === null) throw new Error(`${label}: current must be true or false.`);
    const clean = {
      company: text(job.company, `${label}: company`),
      title: text(job.title, `${label}: title`),
      start_date: text(job.start_date, `${label}: start date`),
      end_date: current ? '' : text(job.end_date, `${label}: end date`),
      current: current ?? false
    };
    const description = text(job.description, `${label}: description`).replace(/\s+/g, ' ');
    if (description) clean.description = description;
    if (!allowInvalidDates) {
      for (const [field, fieldLabel] of [['start_date', 'start date'], ['end_date', 'end date']]) {
        if (clean[field] && !isCalendarDate(clean[field])) throw new Error(`${label}: enter a valid ${fieldLabel} in YYYY-MM-DD format.`);
      }
      if (clean.start_date && clean.end_date && clean.end_date < clean.start_date) {
        throw new Error(`${label}: the end date must be on or after the start date.`);
      }
    }
    return clean;
  });
  const contact = {};
  for (const [key, label] of CONTACT) contact[key] = text(profile.contact?.[key], label);
  return {contact,experience:work};
}
function setBusy(busy) {
  for (const control of document.querySelectorAll('main button, main input, main textarea')) control.disabled = busy;
}

async function save(readProfile, success, failure) {
  setBusy(true);
  try {
    const next = normalize(await readProfile());
    await chrome.storage.local.set({profile: next});
    state = next;
    draw();
    e('status').textContent = success;
  } catch (err) {
    e('status').textContent = `${failure}: ${err.message}`;
  } finally {
    setBusy(false);
  }
}

(async () => {
  setBusy(true);
  try {
    const {profile} = await chrome.storage.local.get('profile');
    if (profile != null) state = normalize(profile, {allowInvalidDates: true});
    draw();
    setBusy(false);
  } catch (err) {
    e('status').textContent = `Could not load the saved profile. Reopen this page to try again. ${err.message}`;
  }
})();
e('add').addEventListener('click',()=>{state.experience.push({company:'',title:'',start_date:'',end_date:'',current:false});draw();});
e('save').addEventListener('click',() => save(() => state, 'Saved locally ✓', 'Save failed'));
e('export').addEventListener('click',()=>{
 try {const validated=normalize(state);const url=URL.createObjectURL(new Blob([JSON.stringify(validated,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='job-scout-profile.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);e('status').textContent='JSON exported';}
 catch(err){e('status').textContent=err.message;}
});
e('import').addEventListener('click',()=>e('file').click());
e('file').addEventListener('change',async ev=>{
  const file = ev.target.files?.[0];
  if (!file) return;
  await save(async () => JSON.parse(await file.text()), 'Profile imported and saved ✓', 'Import failed');
  e('file').value = '';
});
