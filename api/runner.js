import Pdf4AgentClient from './client.js';
globalThis.Pdf4AgentClient = Pdf4AgentClient;
globalThis.pdf4agent = new Pdf4AgentClient({ hostUrl: new URL('./host.html', import.meta.url).href, allowNetwork: false });
globalThis.pdf4agentReady = globalThis.pdf4agent.ready();
globalThis.pdf4agentReady.catch(error => { globalThis.pdf4agentInitializationError = { code: error.code, message: error.message }; });
