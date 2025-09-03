console.log("Injected Script (versão API Interna) carregado!");

let nodePositionCounter = 0; // Para evitar que os nós fiquem um sobre o outro

/**
 * Função genérica para encontrar um 'store' interno do n8n (Pinia/Vuex).
 * @param {string} storeName - O nome do store a ser encontrado (ex: 'workflows', 'nodeTypes').
 * @warning Esta função depende da estrutura interna do n8n e do Vue.
 *          Pode quebrar com futuras atualizações do n8n.
 *          É uma abordagem poderosa, mas frágil.
 * @returns {object|null} O objeto do store ou null.
 */
function getStore(storeName) {
  try {
    const vueApp = document.getElementById("app")?.__vue_app__;
    if (!vueApp) return null;

    const contextProvides = vueApp._context?.provides;
    if (!contextProvides) return null;

    const storeSymbol = Object.getOwnPropertySymbols(contextProvides)
      .map(sym => contextProvides[sym])
      .find(p => p && p.state && p.state.value);

    if (!storeSymbol) return null;

    const store = storeSymbol._s?.get(storeName);
    return store || null;

  } catch (error) {
    console.error(`API Interna: Erro crítico ao tentar acessar o store '${storeName}'. A estrutura interna do n8n pode ter mudado.`, error);
    return null;
  }
}

/**
 * Retorna o 'workflow store' para manipular o workflow.
 */
const getWorkflowStore = () => getStore("workflows");

/**
 * Retorna o 'nodeTypes store' para obter informações sobre os nós.
 */
const getNodeTypesStore = () => getStore("nodeTypes");

// ===================================================================================
// ========================== MOTOR DE ANÁLISE DE WORKFLOW ===========================
// ===================================================================================

/**
 * NOVA FUNÇÃO: Analisa o workflow atual na tela.
 * @returns {object} - Informações completas sobre o workflow atual.
 */
function analyzeCurrentWorkflow() {
  const workflowStore = getWorkflowStore();
  const nodeTypesStore = getNodeTypesStore();
  
  if (!workflowStore) {
    return { error: "Workflow store não encontrado." };
  }

  try {
    // Obtém o workflow atual
    const currentWorkflow = workflowStore.getCurrentWorkflow();
    const nodes = currentWorkflow?.nodes || [];
    const connections = currentWorkflow?.connections || {};
    
    // Analisa cada nó
    const nodeAnalysis = nodes.map(node => {
      const nodeType = nodeTypesStore?.getNodeType(node.type);
      return {
        id: node.id,
        name: node.name,
        type: node.type,
        typeName: nodeType?.displayName || node.type.split('.').pop(),
        description: nodeType?.description || '',
        position: node.position,
        parameters: node.parameters || {},
        disabled: node.disabled || false,
        executeOnce: node.executeOnce || false,
        hasErrors: false, // TODO: implementar detecção de erros
        isConfigured: Object.keys(node.parameters || {}).length > 0
      };
    });

    // Analisa conexões
    const connectionAnalysis = [];
    Object.keys(connections).forEach(sourceNodeName => {
      const sourceConnections = connections[sourceNodeName];
      Object.keys(sourceConnections).forEach(outputType => {
        sourceConnections[outputType].forEach((targets, outputIndex) => {
          targets?.forEach(target => {
            connectionAnalysis.push({
              source: sourceNodeName,
              target: target.node,
              sourceOutput: outputIndex,
              targetInput: target.index,
              type: outputType
            });
          });
        });
      });
    });

    // Detecta padrões e problemas
    const analysis = {
      basic: {
        totalNodes: nodes.length,
        totalConnections: connectionAnalysis.length,
        hasNodes: nodes.length > 0,
        hasConnections: connectionAnalysis.length > 0
      },
      nodes: nodeAnalysis,
      connections: connectionAnalysis,
      patterns: analyzeWorkflowPatterns(nodeAnalysis, connectionAnalysis),
      issues: findWorkflowIssues(nodeAnalysis, connectionAnalysis),
      suggestions: generateSuggestions(nodeAnalysis, connectionAnalysis)
    };

    return analysis;
    
  } catch (error) {
    console.error("Erro ao analisar workflow:", error);
    return { error: "Erro ao analisar workflow: " + error.message };
  }
}

/**
 * Identifica padrões no workflow.
 */
function analyzeWorkflowPatterns(nodes, connections) {
  const patterns = [];
  
  // Detecta trigger nodes
  const triggerNodes = nodes.filter(node => 
    node.type.includes('trigger') || 
    node.type.includes('webhook') ||
    node.type.includes('schedule')
  );
  
  if (triggerNodes.length > 0) {
    patterns.push({
      type: 'trigger_detected',
      description: `Workflow possui ${triggerNodes.length} trigger(s)`,
      nodes: triggerNodes.map(n => n.name)
    });
  }

  // Detecta HTTP requests
  const httpNodes = nodes.filter(node => node.type.includes('httpRequest'));
  if (httpNodes.length > 0) {
    patterns.push({
      type: 'api_integration',
      description: `Workflow faz ${httpNodes.length} requisição(ões) HTTP`,
      nodes: httpNodes.map(n => n.name)
    });
  }

  // Detecta nós de código
  const codeNodes = nodes.filter(node => node.type.includes('code'));
  if (codeNodes.length > 0) {
    patterns.push({
      type: 'custom_logic',
      description: `Workflow possui ${codeNodes.length} nó(s) de código customizado`,
      nodes: codeNodes.map(n => n.name)
    });
  }

  // Detecta workflow linear vs paralelo
  const maxConnections = Math.max(...nodes.map(node => 
    connections.filter(conn => conn.source === node.name).length
  ), 0);
  
  if (maxConnections > 1) {
    patterns.push({
      type: 'parallel_execution',
      description: 'Workflow possui execução paralela'
    });
  } else if (connections.length === nodes.length - 1) {
    patterns.push({
      type: 'linear_workflow',
      description: 'Workflow possui fluxo linear'
    });
  }

  return patterns;
}

/**
 * Identifica problemas no workflow.
 */
function findWorkflowIssues(nodes, connections) {
  const issues = [];

  // Nós desconectados
  const connectedNodes = new Set();
  connections.forEach(conn => {
    connectedNodes.add(conn.source);
    connectedNodes.add(conn.target);
  });
  
  const disconnectedNodes = nodes.filter(node => !connectedNodes.has(node.name));
  if (disconnectedNodes.length > 0) {
    issues.push({
      type: 'disconnected_nodes',
      severity: 'warning',
      description: `${disconnectedNodes.length} nó(s) desconectado(s)`,
      nodes: disconnectedNodes.map(n => n.name)
    });
  }

  // Nós desabilitados
  const disabledNodes = nodes.filter(node => node.disabled);
  if (disabledNodes.length > 0) {
    issues.push({
      type: 'disabled_nodes',
      severity: 'info',
      description: `${disabledNodes.length} nó(s) desabilitado(s)`,
      nodes: disabledNodes.map(n => n.name)
    });
  }

  // Falta de trigger
  const hasTrigger = nodes.some(node => 
    node.type.includes('trigger') || 
    node.type.includes('webhook') ||
    node.type.includes('schedule')
  );
  
  if (!hasTrigger && nodes.length > 0) {
    issues.push({
      type: 'no_trigger',
      severity: 'error',
      description: 'Workflow não possui um nó de trigger'
    });
  }

  // Nós sem configuração
  const unconfiguredNodes = nodes.filter(node => !node.isConfigured);
  if (unconfiguredNodes.length > 0) {
    issues.push({
      type: 'unconfigured_nodes',
      severity: 'warning',
      description: `${unconfiguredNodes.length} nó(s) podem precisar de configuração`,
      nodes: unconfiguredNodes.map(n => n.name)
    });
  }

  return issues;
}

/**
 * Gera sugestões de melhoria.
 */
function generateSuggestions(nodes, connections) {
  const suggestions = [];

  // Sugestão de error handling
  const hasErrorHandling = nodes.some(node => node.type.includes('error'));
  if (!hasErrorHandling && nodes.length > 2) {
    suggestions.push({
      type: 'add_error_handling',
      description: 'Considere adicionar tratamento de erros ao workflow',
      action: 'Adicione nós de Error Trigger ou IF para tratar falhas'
    });
  }

  // Sugestão de logging
  const hasLogging = nodes.some(node => 
    node.type.includes('set') && 
    node.name.toLowerCase().includes('log')
  );
  
  if (!hasLogging && nodes.length > 3) {
    suggestions.push({
      type: 'add_logging',
      description: 'Considere adicionar logs para debug',
      action: 'Use nós Set para registrar informações importantes'
    });
  }

  // Sugestão de otimização
  if (nodes.length > 10) {
    suggestions.push({
      type: 'workflow_optimization',
      description: 'Workflow complexo - considere dividi-lo',
      action: 'Divida em sub-workflows menores usando HTTP Request ou Webhook'
    });
  }

  return suggestions;
}

/**
 * NOVA FUNÇÃO: Obtém lista de nós disponíveis.
 * @returns {Array} - Lista simplificada dos nós disponíveis.
 */
function getAvailableNodes() {
  const nodeTypesStore = getNodeTypesStore();
  if (!nodeTypesStore) {
    return [];
  }

  try {
    const allNodeTypes = nodeTypesStore.getNodeTypes();
    
    // Filtra e simplifica os nós mais comuns/úteis
    const commonNodes = [
      'n8n-nodes-base.webhook',
      'n8n-nodes-base.httpRequest', 
      'n8n-nodes-base.code',
      'n8n-nodes-base.set',
      'n8n-nodes-base.if',
      'n8n-nodes-base.schedule',
      'n8n-nodes-base.gmail',
      'n8n-nodes-base.googleSheets',
      'n8n-nodes-base.slack',
      'n8n-nodes-base.discord',
      'n8n-nodes-base.telegram',
      'n8n-nodes-base.wait',
      'n8n-nodes-base.merge',
      'n8n-nodes-base.itemLists',
      'n8n-nodes-base.errorTrigger'
    ];

    return commonNodes.map(nodeType => {
      const nodeInfo = allNodeTypes.find(n => n.name === nodeType);
      return {
        type: nodeType,
        name: nodeInfo?.displayName || nodeType.split('.').pop(),
        description: nodeInfo?.description || '',
        category: nodeInfo?.group?.[0] || 'other'
      };
    }).filter(node => node.name); // Remove nós não encontrados

  } catch (error) {
    console.error("Erro ao obter nós disponíveis:", error);
    return [];
  }
}

/**
 * NOVA FUNÇÃO: Obtém schema de um nó específico.
 * @param {string} nodeType - Tipo do nó (ex: 'n8n-nodes-base.httpRequest').
 * @returns {object|null} - Schema do nó ou null.
 */
function getNodeSchema(nodeType) {
  const nodeTypesStore = getNodeTypesStore();
  if (!nodeTypesStore) {
    return null;
  }

  try {
    const nodeInfo = nodeTypesStore.getNodeType(nodeType);
    return nodeInfo;
  } catch (error) {
    console.error(`Erro ao obter schema do nó ${nodeType}:`, error);
    return null;
  }
}

// ===================================================================================
// ============================ MANIPULAÇÃO DO WORKFLOW ==============================
// ===================================================================================

/**
 * NOVA FUNÇÃO: Cria um workflow completo com múltiplos nós.
 * @param {object} workflowInfo - Informações do workflow com nós e conexões.
 */
async function createCompleteWorkflow(workflowInfo) {
  console.log("Criando workflow completo:", workflowInfo);
  
  const { nodes, connections, name } = workflowInfo;
  
  if (!nodes || !Array.isArray(nodes)) {
    console.error("Informações de nós inválidas para o workflow");
    return false;
  }

  try {
    // Reseta contador de posição para novo workflow
    nodePositionCounter = 0;
    
    // Cria todos os nós primeiro
    const createdNodes = [];
    for (const nodeInfo of nodes) {
      const success = await addNodeViaStore(nodeInfo);
      if (success) {
        createdNodes.push(nodeInfo.name || `${nodeInfo.type?.split(".").pop() || "Node"}`);
      }
      // Pequena pausa entre criações
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    // Aguarda um pouco para garantir que todos os nós foram criados
    await new Promise(resolve => setTimeout(resolve, 500));

    // Cria as conexões se fornecidas
    if (connections && Array.isArray(connections)) {
      for (const conn of connections) {
        const success = connectNodesViaStore(
          conn.source, 
          conn.target, 
          conn.sourceIndex || 0, 
          conn.targetIndex || 0
        );
        if (!success) {
          console.warn(`Falha ao conectar ${conn.source} -> ${conn.target}`);
        }
        // Pequena pausa entre conexões
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }

    console.log(`Workflow "${name || 'Sem nome'}" criado com ${createdNodes.length} nós`);
    return true;
    
  } catch (error) {
    console.error("Erro ao criar workflow completo:", error);
    return false;
  }
}

/**
 * NOVA FUNÇÃO: Obtém o workflow atual como uma string JSON.
 * @returns {string|null} - O workflow em JSON ou null em caso de erro.
 */
function getWorkflowAsJson() {
  const workflowStore = getWorkflowStore();
  if (!workflowStore || !workflowStore.workflow) {
    console.error("Injected Script: Workflow store ou workflow não encontrado para serialização.");
    return null;
  }
  try {
    const workflowData = {
      nodes: workflowStore.workflow.nodes,
      connections: workflowStore.workflow.connections,
    };
    return JSON.stringify(workflowData, null, 2);
  } catch (e) {
    console.error(`Injected Script: Erro ao serializar o workflow`, e);
    return null;
  }
}

/**
 * Combina dois objetos recursivamente (deep merge).
 * @param {object} target - O objeto de destino (com os padrões).
 * @param {object} source - O objeto de origem (com nossos valores).
 * @returns {object} - O objeto mesclado.
 */
function deepMerge(target, source) {
  const output = { ...target };
  if (target && typeof target === 'object' && source && typeof source === 'object') {
    Object.keys(source).forEach(key => {
      if (source[key] && typeof source[key] === 'object' && key in target && target[key] && typeof target[key] === 'object') {
        output[key] = deepMerge(target[key], source[key]);
      } else {
        output[key] = source[key];
      }
    });
  }
  return output;
}

/**
 * Adiciona um nó usando o store interno do n8n.
 * @param {object} nodeInfo - Informações sobre o nó. Ex: { type: 'n8n-nodes-base.noOp' }
 */
async function addNodeViaStore(nodeInfo) {
  const workflowStore = getWorkflowStore();
  const nodeTypesStore = getNodeTypesStore();
  if (!workflowStore || !nodeTypesStore) {
    console.error("Falha ao adicionar nó: workflow ou nodeTypes store não encontrado.");
    return false;
  }

  // Calcula uma posição dinâmica para o novo nó
  const x = 400 + (nodePositionCounter * 250); // Offset horizontal de 250px
  const y = 150;
  nodePositionCounter++;

  // --- LÓGICA APRIMORADA ---
  // Busca o "molde" do nó para obter os parâmetros padrão.
  const nodeType = nodeTypesStore.getNodeType(nodeInfo.type);
  const defaultParameters = {};
  if (nodeType && nodeType.properties) {
    nodeType.properties.forEach(prop => {
      if (prop.default !== undefined) {
        defaultParameters[prop.name] = JSON.parse(JSON.stringify(prop.default));
      }
    });
  }
  // Usa deepMerge para garantir que objetos aninhados (como 'values') sejam combinados corretamente.
  const finalParameters = deepMerge(defaultParameters, nodeInfo.parameters);

  // A outra extensão constrói um objeto de nó completo. Vamos fazer o mesmo.
  const nodeObject = {
    id: `gemini-node-${Date.now()}-${Math.random()}`,
    name: nodeInfo.name || `${nodeInfo.type?.split(".").pop() || "Node"}`,
    type: nodeInfo.type,
    position: [x, y], // Usa a posição dinâmica
    parameters: finalParameters, // Usa os parâmetros mesclados e completos
    credentials: {},
  };

  try {
    console.log("API Interna: Chamando workflowStore.addNode() com:", nodeObject);
    workflowStore.addNode(nodeObject);
    // A adição é síncrona, mas a UI pode demorar para atualizar.
    await new Promise(resolve => setTimeout(resolve, 100));
    return true;
  } catch (error) {
    console.error("API Interna: Erro ao chamar workflowStore.addNode().", error);
    return false;
  }
}

/**
 * Conecta dois nós usando o store interno do n8n.
 * @param {string} sourceNodeName - O nome do nó de origem.
 * @param {string} targetNodeName - O nome do nó de destino.
 * @param {number} [sourceIndex=0] - O índice da saída do nó de origem.
 * @param {number} [targetIndex=0] - O índice da entrada do nó de destino.
 * @returns {boolean} - Retorna true se a conexão foi bem-sucedida.
 */
function connectNodesViaStore(sourceNodeName, targetNodeName, sourceIndex = 0, targetIndex = 0) {
  const workflowStore = getWorkflowStore(); // A função getWorkflowStore já existe e está correta.
  if (!workflowStore) {
    console.error("Falha ao conectar nós: workflow store não encontrado.");
    return false;
  }
  try {
    // A função addConnection espera um objeto com a chave 'connection' contendo um array de dois pontos.
    workflowStore.addConnection({
      connection: [
        { node: sourceNodeName, type: 'main', index: sourceIndex }, // Ponto de partida
        { node: targetNodeName, type: 'main', index: targetIndex }  // Ponto de chegada
      ],
    });
    return true;
  } catch (error) {
    console.error("API Interna: Erro ao chamar workflowStore.addConnection().", error);
    console.error(`Detalhes da falha: ${sourceNodeName}[${sourceIndex}] -> ${targetNodeName}[${targetIndex}]`);
    return false;
  }
}

// --- Event Listener Principal ---

window.addEventListener('message', async (event) => {
  if (event.source !== window || !event.data || event.data.source !== 'n8n-gemini-extension') {
    return;
  }

  const { action, requestId, ...data } = event.data;
  console.log(`Injected Script: Mensagem recebida!`, event.data);
  
  let response = null;

  switch (action) {
    // Ações que não retornam resposta (fire-and-forget)
    case 'add-node':
      await addNodeViaStore(data.nodeInfo);
      return; // Sai da função

    // Ações que retornam uma resposta para o content script
    case 'create-workflow': {
      const success = await createCompleteWorkflow(data.workflowInfo);
      response = { success };
      break;
    }
    case 'connect-nodes': {
      const success = connectNodesViaStore(data.source, data.target, data.sourceIndex, data.targetIndex);
      response = { success };
      break;
    }
    case 'analyze-workflow':
      response = analyzeCurrentWorkflow();
      break;
    
    case 'get-available-nodes':
      response = getAvailableNodes();
      break;

    case 'get-node-schema':
      response = getNodeSchema(data.nodeType);
      break;

    case 'get-workflow-json':
      response = getWorkflowAsJson();
      break;

    default:
      console.warn(`Injected Script: Ação desconhecida recebida: '${action}'`);
      return;
  }

  // Envia resposta de volta se foi uma requisição com requestId
  if (requestId && response !== null) {
    window.postMessage({
      source: 'injected-script-response-' + requestId,
      requestId: requestId,
      payload: response
    }, '*');
  }
});