document.addEventListener('DOMContentLoaded', () => {
    const apiKeyInput = document.getElementById('apiKey');
    const saveBtn = document.getElementById('saveBtn');
    const statusEl = document.getElementById('status');

    // Carrega a chave de API salva quando o popup abre
    chrome.storage.sync.get(['geminiApiKey'], (result) => {
        if (result.geminiApiKey) {
            apiKeyInput.value = result.geminiApiKey;
        }
    });

    // Salva a chave de API quando o botão é clicado
    saveBtn.addEventListener('click', () => {
        const apiKey = apiKeyInput.value.trim();
        if (apiKey) {
            chrome.storage.sync.set({ geminiApiKey: apiKey }, () => {
                statusEl.textContent = 'Chave de API salva!';
                setTimeout(() => { statusEl.textContent = ''; }, 2000);
            });
        } else {
            statusEl.textContent = 'Por favor, insira uma chave de API.';
        }
    });
});