import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge } from '../core/desktop-bridge.js';
import type { RuntimeEvent } from '../../gateway/service/index.js';

const bridge: DesktopBridge = {
  onEvent(listener: (event: RuntimeEvent) => void): () => void {
    const handler = (_event: Electron.IpcRendererEvent, runtimeEvent: RuntimeEvent): void => {
      listener(runtimeEvent);
    };
    ipcRenderer.on('testspec:event', handler);
    return () => {
      ipcRenderer.removeListener('testspec:event', handler);
    };
  },
  sendMessage(input) {
    return ipcRenderer.invoke('testspec:sendMessage', input);
  },
  cancelRun(runId) {
    return ipcRenderer.invoke('testspec:cancelRun', runId);
  },
  getEffectiveConfig() {
    return ipcRenderer.invoke('testspec:getEffectiveConfig');
  },
  updateConfig(patch) {
    return ipcRenderer.invoke('testspec:updateConfig', patch);
  },
  updateAgent(input) {
    return ipcRenderer.invoke('testspec:updateAgent', input);
  },
  setMasterAgent(agentName) {
    return ipcRenderer.invoke('testspec:setMasterAgent', agentName);
  },
  removeAgent(agentName) {
    return ipcRenderer.invoke('testspec:removeAgent', agentName);
  },
  listAgentTemplates() {
    return ipcRenderer.invoke('testspec:listAgentTemplates');
  },
  addAgentFromTemplate(input) {
    return ipcRenderer.invoke('testspec:addAgentFromTemplate', input);
  },
  getSkill(skillId) {
    return ipcRenderer.invoke('testspec:getSkill', skillId);
  },
  listSkills() {
    return ipcRenderer.invoke('testspec:listSkills');
  },
  importSkill(input) {
    return ipcRenderer.invoke('testspec:importSkill', input);
  },
  updateSkill(input) {
    return ipcRenderer.invoke('testspec:updateSkill', input);
  },
  getPrompt(promptId) {
    return ipcRenderer.invoke('testspec:getPrompt', promptId);
  },
  updatePrompt(input) {
    return ipcRenderer.invoke('testspec:updatePrompt', input);
  },
  listSessions(limit) {
    return ipcRenderer.invoke('testspec:listSessions', limit);
  },
  getSession(sessionId) {
    return ipcRenderer.invoke('testspec:getSession', sessionId);
  },
  updateSessionTitle(input) {
    return ipcRenderer.invoke('testspec:updateSessionTitle', input);
  },
  deleteSession(sessionId) {
    return ipcRenderer.invoke('testspec:deleteSession', sessionId);
  },
  getSessionMessages(sessionId) {
    return ipcRenderer.invoke('testspec:getSessionMessages', sessionId);
  },
  searchSessions(query) {
    return ipcRenderer.invoke('testspec:searchSessions', query);
  },
  listRuns(sessionId) {
    return ipcRenderer.invoke('testspec:listRuns', sessionId);
  },
  getRun(runId) {
    return ipcRenderer.invoke('testspec:getRun', runId);
  },
  listRunEvents(runId) {
    return ipcRenderer.invoke('testspec:listRunEvents', runId);
  },
  listSessionAgentEvents(sessionId) {
    return ipcRenderer.invoke('testspec:listSessionAgentEvents', sessionId);
  },
  listRawEvents(filter = {}) {
    return ipcRenderer.invoke('testspec:listRawEvents', filter);
  },
  listRunFileChanges(runId) {
    return ipcRenderer.invoke('testspec:listRunFileChanges', runId);
  },
  readFilePreview(filePath) {
    return ipcRenderer.invoke('testspec:readFilePreview', filePath);
  },
  listGoals() {
    return ipcRenderer.invoke('testspec:listGoals');
  },
  getGoalSnapshot(goalId) {
    return ipcRenderer.invoke('testspec:getGoalSnapshot', goalId);
  },
  createGoal(input) {
    return ipcRenderer.invoke('testspec:createGoal', input);
  },
  startGoal(goalId) {
    return ipcRenderer.invoke('testspec:startGoal', goalId);
  },
  pauseGoal(goalId) {
    return ipcRenderer.invoke('testspec:pauseGoal', goalId);
  },
  resumeGoal(goalId) {
    return ipcRenderer.invoke('testspec:resumeGoal', goalId);
  },
  cancelGoal(goalId) {
    return ipcRenderer.invoke('testspec:cancelGoal', goalId);
  },
  advanceGoal(goalId) {
    return ipcRenderer.invoke('testspec:advanceGoal', goalId);
  },
  selectDirectory(): Promise<string | null> {
    return ipcRenderer.invoke('testspec:selectDirectory') as Promise<string | null>;
  },
  selectFile(options = {}): Promise<string | null> {
    return ipcRenderer.invoke('testspec:selectFile', options) as Promise<string | null>;
  },
  getAppInfo() {
    return ipcRenderer.invoke('testspec:getAppInfo');
  },
};

contextBridge.exposeInMainWorld('testspec', bridge);
