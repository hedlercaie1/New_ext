console.log("Content Script carregado. Preparando para injetar o script principal.");

const CONSTANTS = {
  // UI Injection
  CHECK_INTERVAL_MS: 500,
  MAX_TRIES: 20, // Total wait time = CHECK_INTERVAL_MS * MAX_TRIES

  // UI IDs and Classes
  CHAT_BTN_ID: 'gemini-chat-btn',
  WIDGET_ID: 'gemini-chat-widget',
  MESSAGES_ID: 'gemini-chat-messages',
  INPUT_ID: 'gemini-chat-input',
  MESSAGE_CLASS: 'gemini-chat-message',
  MESSAGE_CONTENT_CLASS: 'content',

  // Senders
  USER_SENDER: 'user',
  ASSISTANT_SENDER: 'assistant',

  // Communication
  SOURCE_CONTENT_SCRIPT: 'n8n-gemini-extension',
  SOURCE_INJECTED_SCRIPT_RESPONSE: 'injected-script-response',

  // Actions
  ACTION_GET_WORKFLOW: 'get-workflow-json',
  ACTION_GET_SCHEMA: 'get-node-schema',
  ACTION_ADD_NODE: 'add-node',
  ACTION_GET_GEMINI: 'getGeminiResponse',

  // Intents
  INTENT_NODE: 'node',
  INTENT_WORKFLOW: 'workflow',
  INTENT_ANALYSIS: 'analysis',
  INTENT_CHAT: 'chat',

  // Tools
  TOOL_CREATE_NODE: 'create_node',
  TOOL_ANALYZE_WORKFLOW: 'analyze_workflow',
};

/**
 * Aguarda a interface do n8n carregar e então injeta a UI do chat.
 * Tenta múltiplos seletores para ser mais robusto a atualizações do n8n.
 */
/**
 * Aguarda a interface do n8n carregar e então injeta a UI do chat.
 * Tenta múltiplos seletores para ser mais robusto a atualizações do n8n.
 */
function initializeChatUIWhenReady() {
  // ATENÇÃO: Estes seletores são o ponto mais frágil da extensão.
  // Se o n8n atualizar sua interface, esta lista PRECISA ser atualizada.
  // A lista foi reorganizada para priorizar seletores mais genéricos e estáveis.
  const n8nReadySelectors = [
    // Seletores de alto nível, mais estáveis
    '#app',                       // O contêiner raiz do aplicativo Vue do n8n
    'main.main-layout',           // O layout principal da aplicação
    '.v-application--wrap',       // Contêiner geral do Vuetify (framework UI do n8n)
    
    // Seletores específicos de páginas principais
    '.workflow-editor',           // Contêiner do editor de workflow
    '[data-cy="workflows-table"]', // A tabela na página de lista de workflows
    
    // Seletores de componentes que indicam que a UI está ativa
    '.nodes-panel',               // O painel de nós à esquerda
    '.main-header'                // O cabeçalho superior da aplicação
  ];

  const injectUI = (selector) => {
    // Previne injeção dupla
    if (document.getElementById(CONSTANTS.WIDGET_ID)) return;
    console.log(`%c[SUCESSO] UI do n8n detectada com o seletor: "${selector}". Injetando o chat.`, 'color: #00ff00; font-weight: bold;');
    addChatStyles();
    createChatUI();
  };

  // Tentativa Imediata: Verifica se algum seletor já existe.
  for (const selector of n8nReadySelectors) {
    if (document.querySelector(selector)) {
      injectUI(selector);
      return;
    }
  }

  // Tentativa com MutationObserver: Mais eficiente que setInterval.
  console.log('UI do n8n não encontrada imediatamente. Iniciando MutationObserver para aguardar o carregamento...');
  const observer = new MutationObserver((mutations, obs) => {
    for (const selector of n8nReadySelectors) {
      if (document.querySelector(selector)) {
        obs.disconnect(); // Para de observar assim que encontra
        injectUI(selector);
        return;
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // Timeout de segurança para não deixar o observer rodando para sempre.
  setTimeout(() => {
    observer.disconnect();
    if (!document.getElementById(CONSTANTS.WIDGET_ID)) {
      console.error(`%c[FALHA] A UI do n8n não foi detectada após 15 segundos. O pop-up não será exibido. Verifique se os seletores em 'n8nReadySelectors' ainda são válidos para sua versão do n8n.`, 'color: #ff0000; font-weight: bold;');
    }
  }, 15000);
}


/**
 * Adiciona o CSS para a interface de chat na página.
 */
function addChatStyles() {
  const style = document.createElement('style');
  style.textContent = `
    #${CONSTANTS.CHAT_BTN_ID} {
      position: fixed; bottom: 50px; right: 20px; z-index: 9998;
      background-color: #121212 !important;
      border: 2px solid #ff0000 !important;
      width: 60px; height: 60px; border-radius: 50%; cursor: pointer;
      box-shadow: 0 4px 16px 0px rgba(255, 0, 0, 0.3); display: flex; align-items: center; justify-content: center;
      padding: 0;
      transition: box-shadow 0.3s ease-in-out;
    }
    #${CONSTANTS.CHAT_BTN_ID}:hover {
      box-shadow: 0 6px 24px 0px rgba(255, 0, 0, 0.6);
    }
    #${CONSTANTS.CHAT_BTN_ID} img {
      width: 40px;
      height: 40px;
    }
    #${CONSTANTS.WIDGET_ID} {
      position: fixed; bottom: 90px; right: 20px; z-index: 9999;
      width: 350px; height: 500px; background-color: #000000 !important;
      border: 1px solid #ff0000 !important; border-radius: 8px; box-shadow: 0 5px 15px rgba(255, 0, 0, 0.3);
      display: none; flex-direction: column;
      font-family: 'Courier New', 'Lucida Console', Monaco, monospace;
    }
    #${CONSTANTS.MESSAGES_ID} {
      flex-grow: 1; padding: 10px; overflow-y: auto; color: #ff5555 !important;
    }
    .${CONSTANTS.MESSAGE_CLASS} { margin-bottom: 10px; }
    .${CONSTANTS.MESSAGE_CLASS}.${CONSTANTS.USER_SENDER} { text-align: right; }
    .${CONSTANTS.MESSAGE_CLASS} .${CONSTANTS.MESSAGE_CONTENT_CLASS} {
      display: inline-block; padding: 8px 12px; border-radius: 18px;
      background-color: #212121 !important; max-width: 80%;
      font-size: 12px;
      line-height: 1.4;
    }
    .${CONSTANTS.MESSAGE_CLASS}.${CONSTANTS.USER_SENDER} .${CONSTANTS.MESSAGE_CONTENT_CLASS} {
      background-color: #ff0000 !important;
      color: #000000 !important;
    }
    #${CONSTANTS.INPUT_ID} {
      border: none !important; border-top: 1px solid #ff0000 !important; padding: 15px;
      background-color: #111111 !important; color: #ffffff !important; font-size: 14px;
      font-family: 'Courier New', 'Lucida Console', Monaco, monospace;
    }
    #gemini-chat-input:focus { outline: none; }
  `;
  document.head.appendChild(style);
}

/**
 * Cria e injeta a interface de chat no DOM.
 */
function createChatUI() {
  // Botão flutuante
  const chatButton = document.createElement('button');
  chatButton.id = CONSTANTS.CHAT_BTN_ID;
  const logoImg = document.createElement('img');
  logoImg.src = chrome.runtime.getURL('images/logo.png');
  logoImg.alt = 'Chat Logo';
  chatButton.appendChild(logoImg);
  document.body.appendChild(chatButton);

  // Janela do chat
  const chatWidget = document.createElement('div');
  chatWidget.id = CONSTANTS.WIDGET_ID;
  chatWidget.innerHTML = `
    <div id="${CONSTANTS.MESSAGES_ID}"></div>
    <input id="${CONSTANTS.INPUT_ID}" type="text" placeholder="How can I help with your workflow?">
  `; // Placeholder alterado para inglês
  document.body.appendChild(chatWidget);

  // Funcionalidade
  const input = document.getElementById(CONSTANTS.INPUT_ID);

  chatButton.addEventListener('click', () => {
    chatWidget.style.display = chatWidget.style.display === 'flex' ? 'none' : 'flex';
  });

  input.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && input.value.trim() !== '') {
      const message = input.value.trim();
      addMessageToUI(CONSTANTS.USER_SENDER, message);
      handleUserMessage(message);
      input.value = '';
    }
  });
}

/**
 * Adiciona uma mensagem à UI do chat.
 * @param {'user'|'assistant'} sender - Quem enviou a mensagem.
 * @param {string} text - O conteúdo da mensagem.
 */
function addMessageToUI(sender, text) {
  const messagesContainer = document.getElementById(CONSTANTS.MESSAGES_ID);
  const messageDiv = document.createElement('div');
  messageDiv.className = `${CONSTANTS.MESSAGE_CLASS} ${sender}`;
  messageDiv.innerHTML = `<div class="${CONSTANTS.MESSAGE_CONTENT_CLASS}">${text}</div>`;
  messagesContainer.appendChild(messageDiv);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

const injectedScriptResponses = new Map();
window.addEventListener('message', (event) => {
  // Ouve respostas vindas do injected.js
  if (event.source !== window || !event.data.source?.startsWith(CONSTANTS.SOURCE_INJECTED_SCRIPT_RESPONSE)) {
    return;
  }
  const { requestId, payload } = event.data;
  if (injectedScriptResponses.has(requestId)) {
    // Resolve a Promise correspondente com os dados recebidos
    injectedScriptResponses.get(requestId).resolve(payload);
    injectedScriptResponses.delete(requestId);
  }
});

/**
 * Envia uma requisição para o injected.js e aguarda a resposta.
 * @param {string} action - A ação a ser executada.
 * @param {object} data - Os dados a serem enviados.
 * @returns {Promise<any>} - A resposta do injected.js.
 */
function requestFromInjectedScript(action, data) {
  return new Promise((resolve) => {
    const requestId = `req-${Date.now()}-${Math.random()}`;
    injectedScriptResponses.set(requestId, { resolve });

    window.postMessage({
      source: CONSTANTS.SOURCE_CONTENT_SCRIPT,
      action: action,
      requestId: requestId,
      ...data
    }, window.location.origin);
  });
}

/**
 * Detecta se o usuário está pedindo explicitamente para criar um node ou workflow.
 * @param {string} message - A mensagem do usuário.
 * @returns {boolean} - True se for uma solicitação explícita de criação.
 */
function isExplicitCreationRequest(message) {
  const lowerMessage = message.toLowerCase();
  
  // Palavras-chave que indicam solicitação explícita de criação
  const creationKeywords = [
    'crie', 'criar', 'adicione', 'adicionar', 'faça', 'fazer',
    'monte', 'montar', 'construa', 'construir', 'gere', 'gerar',
    'implemente', 'implementar', 'desenvolva', 'desenvolver',
    'configure', 'configurar', 'insira', 'inserir'
  ];
  
  const nodeKeywords = [
    'nó', 'node', 'workflow', 'fluxo', 'automação',
    'integração', 'conexão', 'trigger', 'ação'
  ];
  
  // Verifica se contém palavra de criação E palavra relacionada a nodes/workflows
  const hasCreationWord = creationKeywords.some(keyword => lowerMessage.includes(keyword));
  const hasNodeWord = nodeKeywords.some(keyword => lowerMessage.includes(keyword));
  
  return hasCreationWord && hasNodeWord;
}

/**
 * Tenta identificar o tipo de nó com base na mensagem do usuário.
 * @param {string} message - A mensagem do usuário.
 * @returns {string|null} - O tipo de nó (ex: 'n8n-nodes-base.httpRequest') ou null.
 */
function identifyNodeType(message) {
  const lowerMessage = message.toLowerCase();
  
  // Mapeamento mais específico de palavras-chave para tipos de nó
  const nodeMap = {
    'http': 'n8n-nodes-base.httpRequest',
    'api': 'n8n-nodes-base.httpRequest',
    'requisição': 'n8n-nodes-base.httpRequest',
    'request': 'n8n-nodes-base.httpRequest',
    'webhook': 'n8n-nodes-base.webhook',
    'code': 'n8n-nodes-base.code',
    'código': 'n8n-nodes-base.code',
    'javascript': 'n8n-nodes-base.code',
    'python': 'n8n-nodes-base.code',
    'set': 'n8n-nodes-base.set',
    'definir': 'n8n-nodes-base.set',
    'variável': 'n8n-nodes-base.set',
    'email': 'n8n-nodes-base.gmail',
    'gmail': 'n8n-nodes-base.gmail',
    'sheets': 'n8n-nodes-base.googleSheets',
    'planilha': 'n8n-nodes-base.googleSheets',
    'discord': 'n8n-nodes-base.discord',
    'slack': 'n8n-nodes-base.slack',
    'telegram': 'n8n-nodes-base.telegram',
    'whatsapp': 'n8n-nodes-base.whatsApp',
    'gemini': 'n8n-nodes-gemini.gemini'
  };
  
  for (const [keyword, nodeType] of Object.entries(nodeMap)) {
    if (lowerMessage.includes(keyword)) {
      return nodeType;
    }
  }
  
  return null;
}

/**
 * Analisa a intenção do usuário a partir da mensagem.
 * @param {string} message - A mensagem do usuário.
 * @returns {{type: 'node'|'workflow'|'analysis'|'chat', isCreationRequest: boolean, needsWorkflowData: boolean}}
 */
function analyzeUserIntent(message) {
  const isCreation = isExplicitCreationRequest(message);
  const lowerMessage = message.toLowerCase();
  let intentType = CONSTANTS.INTENT_CHAT;

  if (isCreation) {
    if (lowerMessage.includes('workflow') || lowerMessage.includes('fluxo')) {
      intentType = CONSTANTS.INTENT_WORKFLOW;
    } else {
      intentType = CONSTANTS.INTENT_NODE;
    }
  } else if (lowerMessage.includes('analise') || lowerMessage.includes('analisa') || lowerMessage.includes('explique')) {
    intentType = CONSTANTS.INTENT_ANALYSIS;
  }

  return {
    type: intentType,
    isCreationRequest: isCreation,
    needsWorkflowData: intentType === CONSTANTS.INTENT_ANALYSIS,
  };
}

/**
 * Determina o contexto necessário e monta o prompt para a IA.
 * @param {object} intent - O objeto de intenção do usuário.
 * @param {string} message - A mensagem original do usuário.
 * @param {HTMLElement} thinkingMessage - O elemento da UI para exibir o status.
 * @returns {Promise<{prompt: string, contextData: any}>}
 */
async function determineContextAndPrompt(intent, message, thinkingMessage) {
  let contextData = null;
  let prompt = message;

  if (intent.needsWorkflowData || intent.type === CONSTANTS.INTENT_ANALYSIS) {
    thinkingMessage.textContent = 'Analyzing current workflow...';
    const workflowJson = await requestFromInjectedScript(CONSTANTS.ACTION_GET_WORKFLOW, {});
    if (!workflowJson) {
      throw new Error('Could not access the workflow. Is it open?');
    }
    contextData = workflowJson;
    prompt = `ANÁLISE DE WORKFLOW: O usuário quer uma análise do workflow atual. O JSON do workflow é fornecido no contexto. Mensagem: "${message}"`;
  } else if (intent.isCreationRequest) {
    const nodeType = identifyNodeType(message);
    if (nodeType) {
      thinkingMessage.textContent = `Preparing node "${nodeType.split('.').pop()}"...`;
      const schema = await requestFromInjectedScript(CONSTANTS.ACTION_GET_SCHEMA, { nodeType });
      if (schema) {
        contextData = JSON.stringify(schema, null, 2);
      }
    }
    prompt = `CRIAR: O usuário quer criar algo. Mensagem: "${message}"`;
  } else {
    thinkingMessage.textContent = 'Thinking about your question...';
    prompt = `CONVERSA: O usuário está fazendo uma pergunta ou comentário. Responda de forma útil. Mensagem: "${message}"`;
  }

  return { prompt, contextData };
}

/**
 * Processa a resposta da API do Gemini.
 * @param {object} response - A resposta do background script.
 * @param {HTMLElement} thinkingMessage - O elemento da UI para exibir o resultado.
 */
function processApiResponse(response, thinkingMessage) {
  if (!response.success) {
    thinkingMessage.textContent = `❌ API Error: ${response.error}`;
    return;
  }

  try {
    const result = JSON.parse(response.data);
    if (result.action === 'tool_call') {
      switch (result.tool) {
        case CONSTANTS.TOOL_CREATE_NODE:
          const nodeInfo = result.arguments;
          thinkingMessage.textContent = `✅ Creating node "${nodeInfo.name || nodeInfo.type}".`;
          window.postMessage({ source: CONSTANTS.SOURCE_CONTENT_SCRIPT, action: CONSTANTS.ACTION_ADD_NODE, nodeInfo: nodeInfo }, window.location.origin);
          break;
        case CONSTANTS.TOOL_ANALYZE_WORKFLOW:
          thinkingMessage.textContent = result.arguments?.analysis || "Analysis complete.";
          break;
        default:
          thinkingMessage.textContent = "Received an unknown tool from the AI.";
          break;
      }
    } else if (result.action === 'chat' && result.reply) {
      thinkingMessage.textContent = result.reply;
    } else {
      throw new Error("AI response did not contain a valid action ('tool_call' or 'chat').");
    }
  } catch (e) {
    console.error("Erro ao processar a resposta do Gemini:", e, "Resposta bruta:", response.data);
    thinkingMessage.textContent = '❌ The AI response was invalid.';
  }
}

/**
 * Processa a mensagem do usuário, busca contexto, e chama a IA.
 * @param {string} message - A mensagem do usuário.
 */
async function handleUserMessage(message) {
  addMessageToUI(CONSTANTS.ASSISTANT_SENDER, '...');
  const thinkingMessage = document.querySelector(`#${CONSTANTS.MESSAGES_ID}`).lastChild.querySelector(`.${CONSTANTS.MESSAGE_CONTENT_CLASS}`);

  thinkingMessage.textContent = 'Analyzing your request...';

  try {
    const userIntent = analyzeUserIntent(message);
    const { prompt, contextData } = await determineContextAndPrompt(userIntent, message, thinkingMessage);

    thinkingMessage.textContent = 'Consulting the AI...';

    chrome.runtime.sendMessage({
      action: CONSTANTS.ACTION_GET_GEMINI,
      prompt: prompt,
      schema: contextData
    }, (response) => {
      if (chrome.runtime.lastError) {
        console.error("Content Script Error:", chrome.runtime.lastError);
        thinkingMessage.textContent = '❌ An error occurred while contacting the background script.';
        return;
      }
      processApiResponse(response, thinkingMessage);
    });
  } catch (error) {
    console.error("Erro ao processar a mensagem do usuário:", error);
    thinkingMessage.textContent = `❌ ${error.message}`;
  }
}

/**
 * Injeta um script na página principal.
 * @param {string} scriptPath - O caminho para o script a ser injetado.
 */
function injectScript(scriptPath) {
  const script = document.createElement('script');
  script.src = chrome.runtime.getURL(scriptPath);
  script.onload = function() {
    console.log(`Script injetado com sucesso: ${scriptPath}`);
    this.remove();
  };
  (document.head || document.documentElement).appendChild(script);
}

// Injeta o script que fará a mágica acontecer
injectScript('injected.js');

initializeChatUIWhenReady();