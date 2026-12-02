/* Executed only when the user clicks the extension. No network calls or submissions. */
(() => {
  if (globalThis.__jobScoutFormFillerV1) return;
  const {isCalendarDate, currentPosition} = globalThis.jobScoutProfileValues;
  globalThis.__jobScoutFormFillerV1 = true;

  const NORMALIZE = text => String(text ?? '').trim().toLowerCase()
    .replace(/[‘’]/g,"'").replace(/[^a-z0-9]+/g,' ').trim();
  const WORK_DESCRIPTION_LABEL = /^(?:(?:work|employment) )?experience (?:description|details)$/;
  const WORK_GROUP = 'section, fieldset, article, details, [role="group"], [role="region"]';
  const labelKey = label => NORMALIZE(label).replace(/ (?:optional|required)$/, '');
  const formFor = el => el.form ?? el.closest('form');
  const changedStatuses = new WeakSet();
  document.addEventListener('change', event => {
    if (event.isTrusted && event.target.matches?.('select, input[type="checkbox"]')) changedStatuses.add(event.target);
  }, true);

  const isDisabled = el => el.matches(':disabled') || el.closest('[aria-disabled="true"]');

  function isRendered(el) {
    if (!el || !el.isConnected || el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    for (let closed = el.closest('details:not([open])'); closed; closed = closed.parentElement?.closest('details:not([open])')) {
      if (!closed.querySelector(':scope > summary')?.contains(el)) return false;
    }
    const style = getComputedStyle(el);
    if (style.display === 'none' || ['hidden', 'collapse'].includes(style.visibility)) return false;
    return Boolean(el.getClientRects().length);
  }

  const isVisible = el => isRendered(el) && !isDisabled(el);

  function labelText(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.matches?.('input,textarea,select,button,[role="combobox"]')) return '';
    return [...node.childNodes].map(labelText).join('');
  }

  function directLabel(el) {
    const fromLabels = [...(el.labels || [])].map(labelText).filter(Boolean);
    const aria = el.getAttribute('aria-label');
    const labelled = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
      .map(id => document.getElementById(id)).filter(Boolean)
      .map(node => node.tagName === 'LABEL' ? labelText(node) : node.textContent).filter(Boolean);
    const wrapper = el.closest('label');
    const wrapLabel = wrapper && labelText(wrapper);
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
    if (/^(is current position|is this your current position|current position|currently employed|currently work here|i currently work here|current job|is this your current job|present employer)$/.test(name)) return 'current';
    if (/^(start date|date started|employment start date|from date)$/.test(name)) return 'start_date';
    if (/^(end date|date ended|employment end date|to date)$/.test(name)) return 'end_date';
    if (WORK_DESCRIPTION_LABEL.test(name) || /^(description|(?:job|role|position|work|employment) description|responsibilities|(?:job |primary |key )?duties(?: and responsibilities)?)$/.test(name)) return 'description';
    if (/^(first name|legal first name|given name|preferred first name)$/.test(name)) return 'first_name';
    if (/^(last name|legal last name|family name|surname)$/.test(name)) return 'last_name';
    if (/^(email|email address|e mail|e mail address)$/.test(name)) return 'email';
    if (/^(phone|phone number|mobile|mobile phone(?: number)?|telephone|contact number)$/.test(name)) return 'phone';
    if (/^(city|city of residence|current city)$/.test(name)) return 'city';
    if (/^(?:linkedin|linked in)(?: (?:profile(?: url| link)?|url|link))?$/.test(name)) return 'linkedin';
    if (/^(website|website url|personal website|portfolio|portfolio url|portfolio website)$/.test(name)) return 'website';
    return '';
  }

  function readFields() {
    const els = [...document.querySelectorAll('input,textarea,select,[role="combobox"],button[aria-haspopup="listbox"]')]
      .filter(el => {
        if (!isVisible(el)) return false;
        if (el.tagName === 'INPUT' && ['hidden','password','file','submit','button','reset','search'].includes(el.type)) return false;
        return true;
      });
    return els.flatMap(el => {
      const label = directLabel(el);
      const kind = classify(label);
      if (el.matches('button[aria-haspopup="listbox"]:not([role="combobox"])') && kind !== 'current') return [];
      return [{el, label, kind}];
    });
  }

  function workContainer(company, title) {
    if (!title) return null;
    let container = company.el.parentElement;
    while (container && !container.contains(title.el)) container = container.parentElement;
    return container && !container.matches('form, main, body, html') ? container : null;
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

  function assign(el, property, value, outcome = 'filled') {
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
    return el.isConnected && el[property] === value ? outcome : 'page rejected change (manual)';
  }

  function setCurrent(el, value, overwrite) {
    const wanted = currentPosition(value);
    if (wanted === null) return 'no verified current-position value';
    if (el.tagName === 'INPUT' && el.type === 'checkbox' && !el.matches('[role="combobox"]')) {
      if (el.indeterminate) return 'current-position checkbox is indeterminate (manual review)';
      if (el.checked === wanted) return 'unchanged';
      if (!overwrite && (changedStatuses.has(el) || el.checked !== el.defaultChecked)) return CONFLICT;
      return assign(el, 'checked', wanted, overwrite ? 'replaced' : 'filled');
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
    if (!overwrite && (changedStatuses.has(el) || (el.value !== '' && el.selectedIndex !== defaultOption?.index))) return CONFLICT;
    const selected = el.options[el.selectedIndex];
    const hadAnswer = selected && (selected.value.trim() || /^(?:yes|no)$/.test(labelKey(selected.label)));
    return assign(el, 'selectedIndex', index, overwrite && hadAnswer ? 'replaced' : 'filled');
  }

  function isWritableText(el, types) {
    return !el.readOnly && !el.matches('[role="combobox"]')
      && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && types.includes(el.type)));
  }

  const TEXT_TYPES = ['text', 'email', 'tel', 'url'];

  function setValue(el, value, kind, overwrite) {
    if (value == null || value === '') return 'no verified value';
    if (!isVisible(el)) return 'field is no longer available (manual)';
    if (kind === 'current') return setCurrent(el, value, overwrite);
    if (typeof value !== 'string') return 'no verified text value';

    const date = kind.endsWith('_date');
    const types = date ? ['text', 'date', 'month'] : kind === 'description' ? ['text'] : TEXT_TYPES;
    if (!isWritableText(el, types)) {
      return kind === 'description' ? 'unsupported description control (manual)' : 'unsupported or read-only field (manual)';
    }
    if (date && !isCalendarDate(value)) return 'invalid calendar date (manual review)';
    const target = date ? dateFormat(value, el) : value;
    if (el.value.trim() === target.trim()) return 'unchanged';
    const existing = el.value.trim();
    if (existing && !overwrite) return CONFLICT;
    if (el.maxLength >= 0 && target.length > el.maxLength) {
      return `${kind === 'description' ? 'description' : 'value'} exceeds the field limit (manual review)`;
    }
    return assign(el, 'value', target, existing ? 'replaced' : 'filled');
  }

  const hasJobIdentity = job => typeof job.company === 'string' && NORMALIZE(job.company)
    && typeof job.title === 'string' && NORMALIZE(job.title);

  function planWork(fields, jobs, allowBlank = true) {
    const companies=fields.map((field,index)=>field.kind==='company'?index:-1).filter(i=>i>=0);
    const claimedJobs=new Set(), ambiguousJobs=new Set(), workControls=new Set();
    const rows=companies.map((start,i)=>{
      const end=companies[i+1]??fields.length;
      const companyField=fields[start];
      const form=formFor(companyField.el);
      const group=companyField.el.closest(WORK_GROUP);
      const inGroup = field => formFor(field.el) === form && field.el.closest(WORK_GROUP) === group;
      const section = nearestNamedSection(companyField.el);
      const workArea = section && WORK_SECTION.test(section.name) ? section.element : null;
      let rowWrapper = null;
      if (workArea) {
        // A bounded wrapper can own controls before Company, even when the rows use plain divs.
        for (let parent = companyField.el.parentElement; workArea.contains(parent); parent = parent.parentElement) {
          const owners = companies.filter(index => parent.contains(fields[index].el));
          if (owners.length !== 1) break;
          rowWrapper = parent;
          if (parent === workArea) break;
        }
      }
      const wrappedFields = rowWrapper ? fields.filter(field => rowWrapper.contains(field.el) && inGroup(field)) : [];
      const bounded = wrappedFields.some(field => field.kind === 'title');
      const segment = bounded ? wrappedFields : fields.slice(start,end).filter(field => inGroup(field)
        && (!workArea || workArea.contains(field.el)));
      const titles=segment.filter(field => field.kind === 'title');
      const titleField=titles.length === 1 ? titles[0] : null;
      const container=bounded ? rowWrapper : workContainer(companyField, titleField);
      for (const field of segment) {
        if (group || container?.contains(field.el)) workControls.add(field.el);
      }
      const currentCompany=String(companyField.el.value ?? '').trim();
      const currentTitle=String(titleField?.el.value ?? '').trim();
      const usable = titleField && (currentCompany || isWritableText(companyField.el, TEXT_TYPES))
        && (currentTitle || isWritableText(titleField.el, TEXT_TYPES));
      // With multiple unwrapped rows in a named work section, dates after one
      // company may belong to the next row. Keep only fields with clear ownership.
      const workFields = workArea && !bounded
        ? segment.filter(field => container?.contains(field.el))
        : segment;
      return {segment:workFields, container, companyField, titleField, currentCompany, currentTitle, usable, match:-1, reason:''};
    });

    // Reserve entries for existing employer or title values before filling blank rows in profile order.
    for (const row of rows) {
      if (!row.currentCompany && !row.currentTitle) continue;
      const matches = [];
      for (const [index, job] of jobs.entries()) {
        if (hasJobIdentity(job) && (!row.currentCompany || NORMALIZE(job.company) === NORMALIZE(row.currentCompany))
          && (!row.currentTitle || NORMALIZE(job.title) === NORMALIZE(row.currentTitle))) matches.push(index);
      }
      if (!row.usable || matches.length > 1) {
        for (const index of matches) ambiguousJobs.add(index);
      }
      if (!row.usable) {
        row.reason = 'company or title field is not editable';
      } else if (!matches.length) {
        row.reason = 'existing company or title differs from the saved profile';
      } else if (matches.length > 1) {
        row.reason = 'existing company or title matches multiple saved entries';
      } else if (claimedJobs.has(matches[0])) {
        row.reason = 'another row already matched this saved entry';
      } else {
        row.match = matches[0];
        claimedJobs.add(row.match);
      }
    }

    if (allowBlank) {
      for (const row of rows) {
        if (!row.usable || row.currentCompany || row.currentTitle) continue;
        row.match = jobs.findIndex((job,index) => hasJobIdentity(job) && !claimedJobs.has(index) && !ambiguousJobs.has(index));
        if (row.match >= 0) claimedJobs.add(row.match);
      }
    }
    const needed = jobs.filter((job,index) => hasJobIdentity(job) && !claimedJobs.has(index) && !ambiguousJobs.has(index)).length;
    return {rows, workControls, needed};
  }

  const WORK_SECTION = /^(?:(?:my|your) )?(?:(?:work|professional|employment) experience|employment history|work history|previous employment)$/;
  const WORK_ROW = /^(?:(?:work|employment|professional) )?experience(?: (?:row|entry|details))?(?: \d+)?$/;
  const ADD_WORK = /^add(?: an?| another| new| more)? (?:(?:work|professional|employment) experiences?|employment)(?: (?:row|entry|record|field))?$/;
  const ADD_IN_WORK = /^add(?: an?| another| new| more)?(?: (?:experience|position|job|role|field|entry|record|row))?$/;
  const DIALOG = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';

  function namedBy(element) {
    const references = (element.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    return references.map(id => document.getElementById(id)?.textContent).filter(Boolean).join(' ').trim()
      || element.getAttribute('aria-label')?.trim() || '';
  }

  function actionName(element) {
    return labelKey(namedBy(element) || (element.tagName === 'INPUT' ? element.value : element.innerText));
  }

  function nearestNamedSection(element) {
    for (let parent = element.parentElement; parent && !parent.matches('form, main, body, html'); parent = parent.parentElement) {
      if (!parent.matches(`${WORK_GROUP}, div`)) continue;
      const headings = parent.querySelectorAll(':scope > :is(h1,h2,h3,h4,h5,h6,legend,summary,[role="heading"]), :scope > header > :is(h1,h2,h3,h4,h5,h6,[role="heading"])');
      let name = labelKey(namedBy(parent) || (headings.length === 1 ? headings[0].innerText : ''));
      if (!name && parent.id) {
        const toggles = [...document.querySelectorAll('button[aria-controls][aria-expanded]')].filter(button =>
          button.getAttribute('aria-controls') === parent.id && !parent.contains(button) && formFor(button) === formFor(parent));
        if (toggles.length === 1) name = actionName(toggles[0]);
      }
      if (name) return {element: parent, name};
    }
    return null;
  }

  function isLocalButton(element) {
    const labels = labelKey(`${namedBy(element)} ${element.tagName === 'INPUT' ? element.value : element.innerText || ''}`);
    return !/\b(?:submit|apply|save|next|continue|confirm|finish|upload|login|sign in|delete|remove)\b/.test(labels)
      && isVisible(element) && (element.type === 'button'
      || (element.tagName === 'BUTTON' && !element.hasAttribute('type') && !formFor(element)))
      && !element.matches('[formaction],[formtarget],[formmethod],[formenctype],[formnovalidate],[command],[commandfor],[popovertarget],[aria-haspopup]:not([aria-haspopup="false"])')
      && !element.closest('a[href]');
  }

  function findAddControls() {
    return [...document.querySelectorAll('button, input[type="button"], input[type="submit"], a[href], [role="button"]')].flatMap(button => {
      if (!isRendered(button)) return [];
      const name = actionName(button);
      if (!ADD_WORK.test(name) && !ADD_IN_WORK.test(name)) return [];
      const section = nearestNamedSection(button);
      const area = section ? (WORK_SECTION.test(section.name) ? section.element : null)
        : ADD_WORK.test(name) ? formFor(button) : null;
      if (!area) return [];
      const enabled = button.matches('button, input[type="button"]') && isLocalButton(button);
      return [{button, area, enabled}];
    });
  }

  function collapsedWorkPanels(area) {
    const panels = [];
    const withinArea = panel => !area || area.contains(panel);
    const hasEditorFields = panel => panel.querySelectorAll('input:not([type="hidden"]), textarea, select, [role="combobox"]').length >= 2;
    for (const panel of document.querySelectorAll('details:not([open])')) {
      const summary = panel.querySelector(':scope > summary');
      if (!withinArea(panel) || !isVisible(summary)) continue;
      const name = actionName(summary);
      const section = nearestNamedSection(panel);
      if (WORK_SECTION.test(name) || (section && WORK_SECTION.test(section.name) && (WORK_ROW.test(name) || hasEditorFields(panel)))) {
        panels.push({panel, isOpen: () => panel.open, open: () => { panel.open = true; return true; }});
      }
    }
    for (const button of document.querySelectorAll('button[aria-expanded="false"][aria-controls]')) {
      if (!isLocalButton(button)) continue;
      const name = actionName(button);
      const panel = document.getElementById(button.getAttribute('aria-controls'));
      if (!panel || !withinArea(panel) || panel.contains(button) || panel.matches(DIALOG) || formFor(panel) !== formFor(button)) continue;
      const section = nearestNamedSection(button);
      const localWork = section && WORK_SECTION.test(section.name) && section.element.contains(panel);
      const subject = name.replace(/^(?:show|expand|open)(?: |$)/, '');
      if (WORK_SECTION.test(subject) || (localWork && (WORK_ROW.test(subject) || (!subject && hasEditorFields(panel))))) {
        panels.push({panel, isOpen: () => button.getAttribute('aria-expanded') === 'true' && isVisible(panel), open: () => pressLocalButton(button)});
      }
    }
    return panels;
  }

  function pressLocalButton(button) {
    // A local Add or disclosure must never submit even if the page wires it incorrectly.
    let attemptedSubmit = false;
    const preventSubmit = event => {
      attemptedSubmit = true;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('submit', preventSubmit, true);
    try {
      button.click();
    } finally {
      window.removeEventListener('submit', preventSubmit, true);
    }
    return !attemptedSubmit;
  }

  async function prepareWork(jobs) {
    const result = {added: 0, opened: 0, details: [], abort: false, skipBlank: false};
    if (!jobs.some(hasJobIdentity)) return result;

    const initialUrl = location.href;
    const existingDialogs = new Set([...document.querySelectorAll(DIALOG)].filter(isVisible));
    const deadline = performance.now() + 25000;
    const expanded = new Set();
    const stop = (message, abort = false) => {
      result.details.push(message);
      result.abort = abort;
      return false;
    };
    const stillOnForm = () => {
      if (location.href !== initialUrl) return stop('The page changed while preparing work rows. Open the application form and try again.', true);
      if ([...document.querySelectorAll(DIALOG)].some(el => isVisible(el) && !existingDialogs.has(el))) {
        return stop('The site opened a dialog while preparing work rows. Review it manually.', true);
      }
      return true;
    };
    const waitFor = async condition => {
      const until = Math.min(deadline, performance.now() + 2000);
      do {
        // Let the site render and update its form state after the action.
        await new Promise(resolve => setTimeout(resolve, 65));
        if (!stillOnForm()) return false;
        if (condition()) return true;
      } while (performance.now() < until);
      return false;
    };
    const expand = async area => {
      while (true) {
        const action = collapsedWorkPanels(area)[0];
        if (!action) return true;
        if (expanded.has(action.panel) || performance.now() >= deadline) {
          result.skipBlank = true;
          return stop('Some work experience panels could not stay open together. Open the remaining editors manually.');
        }
        expanded.add(action.panel);
        if (!action.open()) return stop('A work experience control attempted to submit the form. The action was stopped.', true);
        const hasWorkContent = () => [...action.panel.querySelectorAll('input, textarea, select, [role="combobox"]')]
          .some(el => isVisible(el) && classify(directLabel(el)) === 'company')
          || findAddControls().some(({button, enabled}) => enabled && action.panel.contains(button))
          || collapsedWorkPanels(action.panel).length > 0;
        if (!await waitFor(() => action.isOpen() && hasWorkContent())) {
          if (result.abort) return false;
          result.skipBlank = true;
          return stop('A work experience panel did not show editable work fields or an Add control. Open it manually and try Fill again.');
        }
        result.opened++;
      }
    };

    if (!await expand()) return result;
    const readPlan = () => planWork(readFields(), jobs);
    let plan = readPlan();
    while (plan.needed > 0) {
      if (performance.now() >= deadline) {
        stop('Timed out adding work experience rows. Review the remaining entries manually.');
        break;
      }
      let controls = findAddControls();
      let buttons = controls.filter(control => control.enabled);
      if (!buttons.length && result.added > 0) {
        await waitFor(() => {
          controls = findAddControls();
          buttons = controls.filter(control => control.enabled);
          return buttons.length > 0;
        });
        if (result.abort) break;
      }
      if (buttons.length !== 1) {
        if (buttons.length) {
          stop('Multiple work experience Add controls matched. Choose the correct one manually.');
        } else if (controls.some(({button}) => isDisabled(button))) {
          stop('A work experience Add control is disabled. Check the site for required fields or a row limit.');
        } else if (controls.length) {
          stop('A work experience Add control needs manual use. If it opens a blank row, run Fill again.');
        } else {
          stop('No recognized work experience Add control is visible. Check below the work rows for a manual Add option.');
        }
        break;
      }
      const {button, area} = buttons[0];
      const scopedMatches = work => work.rows.filter(row => row.match >= 0 && area.contains(row.companyField.el)).length;
      const beforeCount = scopedMatches(plan);
      const beforeNeeded = plan.needed;
      if (!pressLocalButton(button)) {
        stop('The work experience Add control attempted to submit the form. The action was stopped.', true);
        break;
      }
      const hasProgress = () => {
        plan = readPlan();
        return scopedMatches(plan) > beforeCount && plan.needed < beforeNeeded;
      };
      if (!await waitFor(() => hasProgress() || collapsedWorkPanels(area).length > 0)) {
        if (!result.abort) stop('The Add control did not show another editable work experience row. Add the remaining rows manually.');
        break;
      }
      if (!await expand(area)) break;
      if (!hasProgress()) {
        stop('The site changed the work section without making room for another experience. Review the remaining entries manually.');
        break;
      }
      result.added += scopedMatches(plan) - beforeCount;
    }
    return result;
  }

  function fill(profile, jobs, preparation, overwrite) {
    const result = {
      filled: 0, replaced: 0, unchanged: 0, skipped: 0, details: [...preparation.details],
      workRowsAdded: preparation.added, workSectionsOpened: preparation.opened,
      workExperiencesMatched: 0, workExperiencesRequested: jobs.length
    };
    if (preparation.abort) return result;
    const fields = readFields();
    const {rows, workControls} = planWork(fields, jobs, !preparation.skipBlank);
    const skip=(label,reason)=>{
      result.skipped++;
      result.details.push(`${label}: ${reason}`);
    };
    const apply=(field,value,label,canReplace = overwrite)=>{
      const outcome=setValue(field.el,value,field.kind,canReplace);
      if (outcome === 'filled' || outcome === 'replaced' || outcome === 'unchanged') {
        result[outcome]++;
        result.details.push(`${label}: ${outcome}`);
      } else {
        skip(label,outcome);
      }
      return outcome;
    };

    const matchedJobs = new Set();
    for(const [i,row] of rows.entries()) {
      const {companyField, titleField, match}=row;
      let {segment, container}=row;
      const rowLabel = `Experience row ${i+1}`;
      if (!titleField) {
        skip(rowLabel, 'missing or ambiguous position title field (manual review)');
        continue;
      }
      if(match<0) {
        skip(rowLabel, `could not safely match to a profile entry (${row.reason || 'no uniquely assignable saved entry'})`);
        continue;
      }
      const job=jobs[match];
      const prefix = `Experience ${i+1} · `;
      apply(companyField, job.company, prefix + 'company');
      apply(titleField, job.title, prefix + 'title');

      const identityConfirmed = () => isVisible(companyField.el) && isVisible(titleField.el)
        && NORMALIZE(companyField.el.value) === NORMALIZE(job.company)
        && NORMALIZE(titleField.el.value) === NORMALIZE(job.title);
      if (!identityConfirmed()) {
        skip(rowLabel,'company or title could not be confirmed; remaining fields skipped (manual review)');
        continue;
      }
      let statusConfirmed = true;
      for (const [kind, name] of [['current','current position'], ['start_date','start date'], ['end_date','end date'], ['description','description']]) {
        const candidates = segment.filter(field => field.kind === kind && (kind !== 'description'
          || container?.contains(field.el) || WORK_DESCRIPTION_LABEL.test(labelKey(field.label))));
        if (!identityConfirmed()) {
          skip(rowLabel,'company or title could not be confirmed; remaining fields skipped (manual review)');
          break;
        }
        const label = prefix + name;
        const value = kind === 'description' && typeof job.description !== 'string' ? '' : job[kind];
        if (kind === 'end_date' && currentPosition(job.current) === true) {
          if (candidates.some(field => field.el.value?.trim())) skip(label, 'a current role has an existing end date (manual review)');
          continue;
        }
        if (!candidates.length) {
          if (kind !== 'description' && value != null && value !== '') skip(label, 'no matching editable field (manual review)');
          continue;
        }
        if (candidates.length > 1) {
          skip(label,`multiple ${name} fields (manual review)`);
          if (kind === 'current') statusConfirmed = false;
          continue;
        }
        if (kind === 'end_date' && !statusConfirmed) {
          skip(label, 'current-position choice needs review first');
          continue;
        }
        if (kind === 'end_date' && isCalendarDate(job.start_date) && isCalendarDate(job.end_date) && job.end_date < job.start_date) {
          skip(label, 'end date precedes start date (manual review)');
          continue;
        }
        const field = candidates[0];
        const outcome = apply(field, typeof value === 'string' ? value.trim() : value, label,
          overwrite && Boolean(container?.contains(field.el)));
        if (kind === 'current') {
          statusConfirmed = ['filled', 'replaced', 'unchanged'].includes(outcome);
          if (outcome === 'filled' || outcome === 'replaced') {
            const refreshed = planWork(readFields(), jobs, false).rows.find(candidate =>
              candidate.companyField.el === companyField.el && candidate.titleField?.el === titleField.el);
            if (refreshed) ({segment, container} = refreshed);
          }
        }
      }
      if (identityConfirmed()) matchedJobs.add(match);
    }

    // Generic fields outside repeated experience records.
    const contact=profile.contact||{};
    for (const kind of ['first_name','last_name','email','phone','city','linkedin','website']) {
      if (!contact[kind]) continue;
      let candidates = fields.filter(field => field.kind === kind && !workControls.has(field.el));
      if (kind === 'first_name' && candidates.some(field => labelKey(field.label) !== 'preferred first name')) {
        candidates = candidates.filter(field => labelKey(field.label) !== 'preferred first name');
      }
      const label = `Contact · ${kind.replace('_', ' ')}`;
      if (candidates.length > 1) skip(label, 'multiple matching fields (manual review)');
      if (candidates.length === 1) apply(candidates[0], contact[kind], label);
    }
    result.workExperiencesMatched = matchedJobs.size;
    const unplaced = jobs.flatMap((_, index) => matchedJobs.has(index) ? [] : [index + 1]);
    if (unplaced.length) {
      result.details.push(`Saved experience numbers needing review: ${unplaced.join(', ')}. Compare them in Edit my profile and add a row only for each role missing from the site.`);
    }
    if(!fields.length) result.details.push('No supported visible form fields found in the main page. Embedded frames are not supported in this version.');
    return result;
  }

  let fillInProgress = false;
  chrome.runtime.onMessage.addListener((message,_sender,sendResponse) => {
    if (message?.type === 'INSPECT') {
      try {
        sendResponse({fields:readFields().map(f=>({label:f.label||'(unlabeled)',kind:f.kind||'unknown'}))});
      } catch (err) {
        sendResponse({error:err.message});
      }
      return;
    }
    if (message?.type !== 'FILL') return;
    if (fillInProgress) {
      sendResponse({error:'Fill is already running on this page.'});
      return;
    }
    const profile = message.profile || {};
    const jobs = Array.isArray(profile.experience) ? profile.experience.filter(job => job && typeof job === 'object') : [];
    fillInProgress = true;
    const respond = answer => {
      fillInProgress = false;
      sendResponse(answer);
    };
    prepareWork(jobs).then(preparation => fill(profile, jobs, preparation, message.overwrite === true)).then(
      respond,
      err => respond({error:err.message})
    );
    return true;
  });
})();
