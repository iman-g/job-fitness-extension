const STORAGE_KEYS = {
  apiKey:      'geminiApiKey',
  cvText:      'cvText',
  linkedinText: 'linkedinText',
  geminiModel: 'geminiModel',
};

const form = document.getElementById('settings-form');
const statusMsg = document.getElementById('status-msg');

function showStatus(message, type) {
  statusMsg.textContent = message;
  statusMsg.className = `status visible ${type}`;
  setTimeout(() => {
    statusMsg.className = 'status';
  }, 3000);
}

// Load saved values when the page opens
chrome.storage.local.get(Object.values(STORAGE_KEYS), (data) => {
  document.getElementById('api-key').value      = data[STORAGE_KEYS.apiKey] || '';
  document.getElementById('cv-text').value      = data[STORAGE_KEYS.cvText] || '';
  document.getElementById('linkedin-text').value = data[STORAGE_KEYS.linkedinText] || '';
  document.getElementById('gemini-model').value = data[STORAGE_KEYS.geminiModel] || 'gemini-3.5-flash';
});

// Save on form submit
form.addEventListener('submit', (e) => {
  e.preventDefault();

  const payload = {
    [STORAGE_KEYS.apiKey]:       document.getElementById('api-key').value.trim(),
    [STORAGE_KEYS.cvText]:       document.getElementById('cv-text').value.trim(),
    [STORAGE_KEYS.linkedinText]: document.getElementById('linkedin-text').value.trim(),
    [STORAGE_KEYS.geminiModel]:  document.getElementById('gemini-model').value,
  };

  chrome.storage.local.set(payload, () => {
    if (chrome.runtime.lastError) {
      showStatus('Error saving settings.', 'error');
      return;
    }
    showStatus('Settings saved.', 'success');
  });
});
