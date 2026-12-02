const resultEl = document.getElementById('result');
const fillButton = document.getElementById('fill');
const inspectButton = document.getElementById('inspect');
const overwriteInput = document.getElementById('overwrite');
document.getElementById('profile').addEventListener('click', () => chrome.runtime.openOptionsPage());

function report(text) { resultEl.textContent = text; }
async function sendToTab(tabId, message) {
  const [injection] = await chrome.scripting.executeScript({target: {tabId}, files: ['profile-values.js', 'fill.js']});
  if (!injection?.documentId) throw new Error('The active page could not be identified. Update your browser and try again.');
  return chrome.tabs.sendMessage(tabId, message, {documentId: injection.documentId});
}
async function run(type) {
  const overwrite = type === 'FILL' && overwriteInput.checked;
  fillButton.disabled = inspectButton.disabled = overwriteInput.disabled = true;
  report('Checking current page…');
  try {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (tab?.id == null) throw new Error('No active browser tab.');
    const message = {type};
    if (type === 'FILL') {
      const {profile} = await chrome.storage.local.get('profile');
      if (!profile || !(profile.experience?.length || Object.values(profile.contact || {}).some(Boolean))) {
        report('Profile is empty. Click “Edit my profile” first.');
        return;
      }
      message.profile = profile;
      if (overwrite) message.overwrite = true;
      report('Opening work sections, adding missing rows, and filling visible fields…');
    }
    const answer = await sendToTab(tab.id, message);
    if (!answer) throw new Error('The page did not respond. If it navigated, open the application form and try again.');
    if (answer.error) throw new Error(answer.error);
    if (type === 'INSPECT') {
      report(`Detected ${answer.fields.length} visible controls.\n${answer.fields.map(x => `• ${x.kind}: ${x.label}`).join('\n')}`);
    } else {
      const work = answer.workExperiencesRequested
        ? `Work experiences matched: ${answer.workExperiencesMatched} of ${answer.workExperiencesRequested}\nRows added: ${answer.workRowsAdded}\nWork panels opened: ${answer.workSectionsOpened}\n\n` : '';
      report(`${work}Fields filled: ${answer.filled}\nExisting fields replaced: ${answer.replaced ?? 0}\nAlready filled / unchanged: ${answer.unchanged}\nUnmatched or unsupported: ${answer.skipped}\n\n${answer.details.join('\n')}\n\nReview everything before submitting.`);
    }
  } catch (e) {
    report(`Cannot ${type === 'INSPECT' ? 'inspect' : 'fill'} this tab: ${e.message}\nOpen a normal job application page and try again.`);
  } finally {
    if (type === 'FILL') overwriteInput.checked = false;
    fillButton.disabled = inspectButton.disabled = overwriteInput.disabled = false;
  }
}
fillButton.addEventListener('click', () => run('FILL'));
inspectButton.addEventListener('click', () => run('INSPECT'));
