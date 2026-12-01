// The panel's few strings, in English and Chinese; Orca's UI language picks one.
import type { WorktreeStatus } from '../types'

const EN = {
  filter: 'Filter projects',
  refresh: 'Refresh',
  collapseAll: 'Collapse all',
  expandAll: 'Expand all',
  toggleSidebar: 'Show or hide Orca’s left sidebar',
  loading: 'Loading projects…',
  empty: 'No projects yet. Add one in Orca’s left sidebar.',
  noMatch: 'Nothing matches the filter.',
  loadFailed: 'Could not load projects',
  openFailed: 'Could not open the workspace',
  hostSource: 'Limited view: the orca CLI was not reachable, so child worktrees and unread marks are hidden.',
  tree: 'Projects',
  colorMenu: 'Background colour',
  customColor: 'Custom colour',
  clearColor: 'No colour',
  statusFilter: 'Show worktrees by status',
  popoverTitle: 'Show worktrees',
  statusNeeds: 'Needs you',
  statusWorking: 'Working',
  statusDone: 'Done',
  statusIdle: 'Idle',
  needsYouShort: 'needs you',
  only: 'Only',
  showAll: 'Show all',
  showing: (list: string) => `Showing ${list}`,
  clear: 'Clear',
  attention: (n: number, hosts: number) =>
    `${n} ${n === 1 ? 'worktree needs' : 'worktrees need'} you · ${hosts} ${hosts === 1 ? 'host' : 'hosts'}`,
  jump: 'Jump',
  offline: (ago: string) => `offline · ${ago}`,
  hostOnline: 'online',
  hostOfflineWord: 'offline',
  hostOffline: (host: string, name: string) => `${host} is offline, so ${name} cannot be opened.`,
  openedRemote: (host: string, name: string) =>
    `${name} was opened in ${host}’s own Orca window. A worktree on another host does not open in this one.`,
  noWorktreesMatch: 'No worktrees match',
  noStatusSource: 'Agent status is unavailable, so the status filter is hidden.',
  hostLocal: 'this computer'
}

export type Strings = typeof EN

const ZH: Strings = {
  filter: '筛选项目',
  refresh: '刷新',
  collapseAll: '全部折叠',
  expandAll: '全部展开',
  toggleSidebar: '显示/隐藏 Orca 原来的左侧边栏',
  loading: '正在加载项目…',
  empty: '还没有项目，先在 Orca 左侧边栏添加一个。',
  noMatch: '没有匹配的项目。',
  loadFailed: '项目加载失败',
  openFailed: '打开工作区失败',
  hostSource: '精简视图：没连上 orca 命令行，子工作区和未读标记不显示。',
  tree: '项目',
  colorMenu: '背景色',
  customColor: '自定义颜色',
  clearColor: '清除颜色',
  statusFilter: '按状态显示工作区',
  popoverTitle: '显示工作区',
  statusNeeds: '需要你处理',
  statusWorking: '运行中',
  statusDone: '已完成',
  statusIdle: '空闲',
  needsYouShort: '待处理',
  only: '仅此项',
  showAll: '显示全部',
  showing: (list) => `正在显示：${list}`,
  clear: '清除',
  attention: (n, hosts) => `${n} 个工作区需要你处理 · ${hosts} 台主机`,
  jump: '跳转',
  offline: (ago) => `离线 · ${ago}`,
  hostOnline: '在线',
  hostOfflineWord: '离线',
  hostOffline: (host, name) => `${host} 已离线，无法打开 ${name}。`,
  openedRemote: (host, name) => `${name} 已在 ${host} 自己的 Orca 窗口中打开。其他主机上的工作区不会在本窗口打开。`,
  noWorktreesMatch: '没有匹配的工作区',
  noStatusSource: '读取不到 agent 状态，已隐藏状态筛选。',
  hostLocal: '本机'
}

/** The localized name of a status. */
export function statusName(t: Strings, status: WorktreeStatus): string {
  return { needs: t.statusNeeds, working: t.statusWorking, done: t.statusDone, idle: t.statusIdle }[status]
}

export function strings(locale: string): Strings {
  return locale.toLowerCase().startsWith('zh') ? ZH : EN
}
