/* Executed only when the user clicks the extension. No network calls or submissions. */
(() => {
  if (globalThis.__jobScoutFormFillerV1) return;
  const {isCalendarDate, currentPosition} = globalThis.jobScoutProfileValues;
  globalThis.__jobScoutFormFillerV1 = true;

  const NORMALIZE = text => String(text ?? '').trim().toLowerCase()
    .replace(/[‘’]/g,"'").replace(/[^a-z0-9]+/g,' ').trim();
  const WORK_DESCRIPTION_LABEL = /^(?:(?:work|employment) )?experience (?:description|details)$/;
  const WORK_GROUP = 'section, fieldset, article, [role="group"]';
  const labelKey = label => NORMALIZE(label).replace(/ (?:optional|required)$/, '');
  const changedStatuses = new WeakSet();
  document.addEventListener('change', event => {
    if (event.isTrusted && event.target.matches?.('select, input[type="checkbox"]')) changedStatuses.add(event.target);
  }, true);

  function isVisible(el) {
    if (!el || !el.isConnected || el.matches(':disabled') || el.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]')) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || ['hidden', 'collapse'].includes(style.visibility)) return false;
    return Boolean(el.getClientRects().length);
  }

  function directLabel(el) {
    const fromLabels = [...(el.labels || [])].map(n => n.textContent).filter(Boolean);
    const aria = el.getAttribute('aria-label');
    const labelled = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
      .map(id => document.getElementById(id)?.textContent).filter(Boolean);
    const wrapLabel = el.closest('label')?.textContent;
    const name = [labelled.join(' '), aria, ...fromLabels, wrapLabel].find(value => value?.trim());
    if (name) return name.trim();

    // Workday-like and other forms commonly place a label directly above the input.
    let parent = el.parentElement;
    for (let depth=0; parent && depth<4; depth++, parent=parent.parentElement) {
      const controls = parent.querySelectorAll('input:not([type=hidden]),textarea,select,[role=combobox]');
      if (controls.length !== 1) break;
      const candidate = parent.querySelector('label, legend, [data-automation-id="formLabel"], [class*="form-label"], [class*="field-label"]');
      if (candidate && candidate !== el && (!candidate.control || candidate.control === el)
        && candidate.textContent.trim() && candidate.textContent.trim().length < 110) return candidate.textContent.trim();
      const before = parent.previousElementSibling;
      if (before && /^(label|span|div|p)$/i.test(before.tagName) && (!before.control || before.control === el)
        && !before.querySelector('input,textarea,select,button') && before.textContent.trim()
        && before.textContent.trim().length < 70) return before.textContent.trim();
    }
    return el.placeholder || el.getAttribute('data-automation-id') || el.name || el.id || '';
  }

  function classify(label) {
    const name=labelKey(label);
    if (/^(company|employer|employer name|organization|organization name|company name)$/.test(name)) return 'company';
    if (/^(position title|job title|job position|position|role title|role|title)$/.test(name)) return 'title';
    if (/^(is current position|is this your current position|current position|currently employed|currently work here|i currently work here|current job|is this your current job)$/.test(name)) return 'current';
    if (/^(start date|date started|employment start date|from date)$/.test(name)) return 'start_date';
    if (/^(end date|date ended|employment end date|to date)$/.test(name)) return 'end_date';
    if (WORK_DESCRIPTION_LABEL.test(name) || /^(description|(?:job|role|position|work|employment) description|responsibilities|(?:job |primary |key )?duties(?: and responsibilities)?)$/.test(name)) return 'description';
    if (/^(first name|given name|preferred first name)$/.test(name)) return 'first_name';
    if (/^(last name|family name|surname)$/.test(name)) return 'last_name';
    if (/^(email|email address|e mail|e mail address)$/.test(name)) return 'email';
    if (/^(phone|phone number|mobile|mobile phone|telephone|contact number)$/.test(name)) return 'phone';
    if (/^(city|city of residence|current city)$/.test(name)) return 'city';
    if (/^(?:linkedin|linked in)(?: (?:profile(?: url| link)?|url|link))?$/.test(name)) return 'linkedin';
    if (/^(website|website url|personal website|portfolio|portfolio url|portfolio website)$/.test(name)) return 'website';
    return '';
  }

  function readFields() {
    const els = [...document.querySelectorAll('input,textarea,select,[role="combobox"]')]
      .filter(el => {
        if (!isVisible(el)) return false;
        if (el.tagName === 'INPUT' && ['hidden','password','file','submit','button','reset','search'].includes(el.type)) return false;
        return true;
      });
    return els.map(el => {
      const label = directLabel(el);
      return {el, label, kind:classify(label)};
    });
  }

  function workDescriptionFields(segment, company, title) {
    let container = company.el.parentElement;
    while (container && !container.contains(title.el)) container = container.parentElement;
    const row = container && !container.matches('form, main, body, html') ? container : null;

    return segment.filter(field => field.kind === 'description'
      && (row?.contains(field.el) || WORK_DESCRIPTION_LABEL.test(labelKey(field.label))));
  }

  function dateFormat(iso, el) {
    if (el.type === 'date') return iso;
    if (el.type === 'month') return iso.slice(0, 7);
    const [year, month, day] = iso.split('-');
    const hint = (el.placeholder || el.getAttribute('data-placeholder') || '').toUpperCase();
    const format = hint.match(/\b(?:YYYY[-/. ]MM(?:[-/. ]DD)?|MM[-/. ]DD[-/. ](?:YYYY|YY)|MM[-/. ]YYYY|YYYY)\b/)?.[0] ?? 'MM/DD/YYYY';
    const parts = {YYYY: year, YY: year.slice(-2), MM: month, DD: day};
    return format.replace(/YYYY|YY|MM|DD/g, part => parts[part]);
  }

  const CONFLICT = 'already has a different value (manual review)';

  function assign(el, property, value) {
    const prototype = el.tagName === 'SELECT' ? HTMLSelectElement.prototype
      : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, property).set;
    const previous = el[property];
    setter.call(el, value);
    const {typeMismatch, patternMismatch, rangeUnderflow, rangeOverflow, stepMismatch} = el.validity;
    if (el[property] !== value || typeMismatch || patternMismatch || rangeUnderflow || rangeOverflow || stepMismatch) {
      setter.call(el, previous);
      return 'value does not fit the field (manual review)';
    }
    const input = property === 'value' ? new InputEvent('input', {bubbles: true, inputType: 'insertText', data: value})
      : new Event('input', {bubbles: true});
    el.dispatchEvent(input);
    if (el.isConnected) el.dispatchEvent(new Event('change', {bubbles: true}));
    return el.isConnected && el[property] === value ? 'filled' : 'page rejected change (manual)';
  }

  function setCurrent(el, value) {
    const wanted = currentPosition(value);
    if (wanted === null) return 'no verified current-position value';
    if (el.tagName === 'INPUT' && el.type === 'checkbox' && !el.matches('[role="combobox"]')) {
      if (el.checked === wanted) return 'unchanged';
      if (el.indeterminate || changedStatuses.has(el) || el.checked !== el.defaultChecked) return CONFLICT;
      return assign(el, 'checked', wanted);
    }
    if (el.tagName !== 'SELECT' || el.multiple) return 'unsupported Yes/No control (manual)';

    const options = [...el.options];
    const label = wanted ? 'yes' : 'no';
    const matching = options.filter(option => !option.matches(':disabled')
      && (NORMALIZE(option.label) === label || NORMALIZE(option.value) === label));
    if (matching.length !== 1) return 'missing or ambiguous Yes/No option (manual)';
    const index = matching[0].index;
    if (el.selectedIndex === index) return 'unchanged';
    const defaultOption = options.findLast(option => option.defaultSelected) ?? options.find(option => !option.matches(':disabled'));
    if (changedStatuses.has(el) || (el.value !== '' && el.selectedIndex !== defaultOption?.index)) return CONFLICT;
    return assign(el, 'selectedIndex', index);
  }

  function setValue(el, value, kind) {
    if (value == null || value === '') return 'no verified value';
    if (!isVisible(el)) return 'field is no longer available (manual)';
    if (kind === 'current') return setCurrent(el, value);

    const date = kind.endsWith('_date');
    const types = date ? ['text', 'date', 'month'] : kind === 'description' ? ['text'] : ['text', 'email', 'tel', 'url'];
    const nativeText = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && types.includes(el.type));
    if (!nativeText || el.readOnly || el.matches('[role="combobox"]')) {
      return kind === 'description' ? 'unsupported description control (manual)' : 'unsupported or read-only field (manual)';
    }
    if (date && !isCalendarDate(value)) return 'invalid calendar date (manual review)';
    const target = date ? dateFormat(value, el) : String(value);
    if (el.value.trim() === target.trim()) return 'unchanged';
    if (el.value.trim()) return CONFLICT;
    if (el.maxLength >= 0 && target.length > el.maxLength) {
      return `${kind === 'description' ? 'description' : 'value'} exceeds the field limit (manual review)`;
    }
    return assign(el, 'value', target);
  }

  function fill(profile) {
    const fields=readFields(); const result={filled:0,unchanged:0,skipped:0,details:[]};
    const skip=(label,reason)=>{
      result.skipped++;
      result.details.push(`${label}: ${reason}`);
    };
    const apply=(field,value,label)=>{
      const outcome=setValue(field.el,value,field.kind);
      if(outcome==='filled') result.filled++;
      else if(outcome==='unchanged') result.unchanged++;
      else return skip(label,outcome);
      result.details.push(`${label}: ${outcome}`);
    };
    const jobs=Array.isArray(profile.experience)?profile.experience:[];
    const companies=fields.map((field,index)=>field.kind==='company'?index:-1).filter(i=>i>=0);
    const claimedJobs=new Set(), usedControls=new Set();
    const rows=companies.map((start,i)=>{
      const end=companies[i+1]??fields.length;
      const segment=fields.slice(start,end);
      const companyField=fields[start];
      const titleField=segment.find(f=>f.kind==='title');
      const currentCompany=NORMALIZE(companyField.el.value);
      const currentTitle=NORMALIZE(titleField?.el.value);
      return {segment, companyField, titleField, currentCompany, currentTitle, match:-1};
    });

    // Reserve entries for existing employer or title values before filling blank rows in profile order.
    for (const row of rows) {
      if (!row.currentCompany && !row.currentTitle) continue;
      const matches = jobs.map((job,index)=>({job,index})).filter(({job})=>
        (!row.currentCompany || NORMALIZE(job.company) === row.currentCompany)
        && (!row.currentTitle || NORMALIZE(job.title) === row.currentTitle));
      if (matches.length !== 1 || claimedJobs.has(matches[0].index)) continue;
      row.match = matches[0].index;
      claimedJobs.add(row.match);
    }

    for(const [i,row] of rows.entries()) {
      const {segment, companyField, titleField, currentCompany, currentTitle}=row;
      const match = currentCompany || currentTitle ? row.match
        : jobs.findIndex((j,n)=>!claimedJobs.has(n) && Boolean(j.company && j.title));
      if(match<0) {
        skip(`Experience row ${i+1}`,'could not safely match to a profile entry; skipped');
        continue;
      }
      claimedJobs.add(match);
      const job=jobs[match];
      const encounteredKinds=new Set();
      for(const field of segment) {
        if (!['company','title','current','start_date','end_date'].includes(field.kind)) continue;
        if(encounteredKinds.has(field.kind)) continue;
        encounteredKinds.add(field.kind);
        usedControls.add(field.el);
        if(field.kind==='end_date' && job.current) continue;
        apply(field,job[field.kind],`Experience ${i+1} · ${field.kind}`);
      }

      const descriptions = workDescriptionFields(segment, companyField, titleField);
      if (!descriptions.length) continue;
      const label = `Experience ${i+1} · description`;
      if (descriptions.length > 1) {
        skip(label,'multiple description fields (manual review)');
        continue;
      }
      if (!companyField.el.isConnected || !titleField.el.isConnected || !job.company || !job.title
        || NORMALIZE(companyField.el.value) !== NORMALIZE(job.company)
        || NORMALIZE(titleField.el.value) !== NORMALIZE(job.title)) {
        skip(label,'company or title could not be confirmed (manual review)');
        continue;
      }
      const description = typeof job.description === 'string' ? job.description.trim() : '';
      apply(descriptions[0],description,label);
    }

    // Generic fields outside repeated experience records.
    const contact=profile.contact||{};
    for(const field of fields) {
      if(usedControls.has(field.el)) continue;
      if(!['first_name','last_name','email','phone','city','linkedin','website'].includes(field.kind)) continue;
      if(contact[field.kind]) apply(field,contact[field.kind],`Contact · ${field.kind}`);
    }
    const unplaced=jobs.filter((_,i)=>!claimedJobs.has(i)).length;
    if(unplaced) result.details.push(`${unplaced} profile experience entries have no matching visible form row. Add rows on the site and click Fill again.`);
    if(!fields.length) result.details.push('No supported visible form fields found in the main page. Embedded frames are not supported in this version.');
    return result;
  }
  chrome.runtime.onMessage.addListener((message,_sender,sendResponse) => {
    if(message?.type!=='FILL'&&message?.type!=='INSPECT') return;
    try {
      if(message.type==='INSPECT') sendResponse({fields:readFields().map(f=>({label:f.label||'(unlabeled)',kind:f.kind||'unknown'}))});
      else sendResponse(fill(message.profile||{}));
    } catch(err) { sendResponse({error:err.message}); }
  });
})();
