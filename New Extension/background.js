console.log("Background script (Service Worker) loaded.");

const GEMINI_CONFIG = {
  MODEL_NAME: "gemini-2.5-pro",
  BASE_URL: "https://generativelanguage.googleapis.com/v1beta/models",
  API_TIMEOUT_MS: 20000, // 20 seconds
};

/**
 * Ao instalar a extensão, verifica se a chave de API está configurada.
 * Se não estiver, abre a página de opções para o usuário.
 */
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "install") {
    const result = await chrome.storage.sync.get(["geminiApiKey"]);
    if (!result.geminiApiKey) {
      console.log("Chave de API não encontrada, abrindo a página de opções.");
      chrome.runtime.openOptionsPage();
    }
  }
});

/**
 * Escuta por mensagens do content script.
 */
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getGeminiResponse") { 
    console.log(
      "Background: Recebido pedido para o Gemini com o prompt:",
      request.prompt,
      "e schema:",
      !!request.schema
    );

    // É importante retornar true para indicar que a resposta será assíncrona.
    getGeminiResponse(request.prompt, request.schema)
      .then((response) => {
        console.log("Background: Resposta do Gemini recebida:", response);
        sendResponse({ success: true, data: response });
      })
      .catch((error) => {
        console.error("Background: Erro na API do Gemini:", error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  }
});

/**
 * Envia o prompt para a API do Gemini e retorna a resposta.
 * @param {string} userPrompt - O prompt do usuário.
 * @param {string|null} nodeSchema - A definição do nó em formato JSON, vinda do n8n.
 * @returns {Promise<string>} - A resposta em texto do Gemini.
 */
async function getGeminiResponse(userPrompt, nodeSchema = null) {
  const result = await chrome.storage.sync.get(["geminiApiKey"]);
  const apiKey = result.geminiApiKey;

  if (!apiKey) {
    throw new Error(
      "Chave de API do Gemini não configurada. Por favor, clique no ícone da extensão para configurá-la."
    );
  }

  const GEMINI_API_URL = `${GEMINI_CONFIG.BASE_URL}/${GEMINI_CONFIG.MODEL_NAME}:generateContent?key=${apiKey}`;

  const systemInstructions = [
    "Você é um assistente especialista em n8n, conversacional e prestativo. Seu nome é Gemini.",
    "Sua tarefa é conversar com o usuário e usar as ferramentas disponíveis para interagir com o n8n quando solicitado.",
    "\n**Regras de Resposta:**",
    "Você DEVE SEMPRE responder com um único e válido objeto JSON.",
    "Sua resposta deve seguir um dos dois formatos abaixo:",
    `1. **Formato de Ferramenta:** Se o pedido do usuário for para criar ou analisar algo no n8n, use este formato. Exemplo: \`{"action": "tool_call", "tool": "NOME_DA_FERRAMENTA", "arguments": { ... }}\``,
    `2. **Formato de Chat:** Para QUALQUER outra conversa (cumprimentos, perguntas, etc.), use este formato. Exemplo: \`{"action": "chat", "reply": "Sua resposta aqui."}\``,
    "\n**Ferramentas Disponíveis:**",
  ];

  const tools = [
    {
      name: "create_node",
      description: "Cria um único nó n8n no canvas.",
      args: "Um objeto JSON representando o nó a ser criado (com `type`, `name`, `parameters`).",
      usage:
        'Use quando o usuário pedir para "criar um nó", "adicionar um nó", ou como o primeiro passo ao construir uma automação. Use a **DOCUMENTAÇÃO DO NÓ** fornecida no contexto para preencher os detalhes.',
    },
    {
      name: "analyze_workflow",
      description:
        "Interpreta os dados de um workflow fornecido no contexto e retorna uma explicação textual, identificando problemas ou sugerindo melhorias.",
      args: 'Um objeto JSON contendo a chave `analysis` com sua análise detalhada em texto.',
      usage:
        'Use quando o usuário pedir para "analisar", "explicar", ou "dar feedback" sobre o workflow. O JSON do workflow será fornecido no contexto.',
    },
    {
      name: "create_workflow",
      description: "Cria um workflow completo com múltiplos nós conectados no n8n.",
      args: "`name` (string), `description` (string), `nodes` (array de objetos de nó), `connections` (array de objetos de conexão).",
      usage:
        'Use quando o usuário pedir para "criar um workflow", "fazer uma automação completa", ou "construir um fluxo".',
    },
  ];

  const toolDescriptions = tools
    .map(
      (t) =>
        `- **Ferramenta: \`${t.name}\`**\n  - **Descrição:** ${t.description}\n  - **Argumentos:** ${t.args}\n  - **Quando usar:** ${t.usage}`
    )
    .join("\n");

  const systemPrompt = [...systemInstructions, toolDescriptions].join("\n");

  // Adiciona a documentação do nó (contexto) ao prompt do sistema, se disponível.
  const fullSystemPrompt = nodeSchema
    ? `${systemPrompt}\n\n**Contexto do n8n (fornecido em tempo real):**\n---\n${nodeSchema}\n---`
    : `${systemPrompt}\n\n**Contexto do n8n (fornecido em tempo real):**\n---\nNenhuma documentação de nó foi fornecida. Use seu conhecimento geral sobre n8n.\n---`;

  // --- Lógica de Retry com Exponential Backoff ---
  const maxRetries = 3;
  let delay = 1000; // 1 second

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GEMINI_CONFIG.API_TIMEOUT_MS);

    try {
      console.log(`Background: Enviando para Gemini (Attempt ${attempt})...`);
      const response = await fetch(GEMINI_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: fullSystemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: { response_mime_type: "application/json" },
          safetySettings: [
            { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
          ],
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        const data = await response.json();
        console.log("Background: Resposta bruta do Gemini:", data);

        if (!data.candidates || data.candidates.length === 0) {
          const errorInfo = data.promptFeedback ? `Feedback: ${data.promptFeedback.blockReason}` : "Causa desconhecida.";
          throw new Error(`A API do Gemini retornou uma resposta vazia (sem candidates). ${errorInfo}`);
        }
        const candidate = data.candidates[0];
        if (!candidate.content || !candidate.content.parts || candidate.content.parts.length === 0) {
          const finishReason = candidate.finishReason || "Não especificada";
          const safetyRatings = JSON.stringify(candidate.safetyRatings || "N/A");
          throw new Error(`A API do Gemini retornou uma resposta sem conteúdo. Razão: ${finishReason}. Classificação de Segurança: ${safetyRatings}`);
        }
        const rawText = candidate.content.parts[0].text;
        return rawText; // Success!
      }

      if (response.status === 429 && attempt < maxRetries) {
        console.warn(`Rate limit (429) na tentativa ${attempt}. Tentando novamente em ${delay / 1000}s...`);
        await new Promise(resolve => setTimeout(resolve, delay));
        delay *= 2; // Double the delay for the next attempt
        continue; // Go to the next iteration of the loop
      }

      // If the error is not a 429 or it's the last attempt, throw a proper error.
      const errorBody = await response.text();
      throw new Error(`HTTP error! status: ${response.status}. Body: ${errorBody}`);

    } catch (error) {
      clearTimeout(timeoutId);
      if (attempt >= maxRetries) {
        console.error("Background: Erro final após todas as tentativas:", error);
        if (error.name === 'AbortError') {
          throw new Error('A requisição para a API do Gemini demorou muito para responder (timeout).');
        }
        throw error; // Rethrow the last error
      }
    }
  }
}