// Chinese (Simplified) messages, keyed by their English text. See lib/i18n.ts.
// Shell, settings, and words used all over the app.
const messages: Record<string, string> = {
  'Font size presets': '预设字号',
  'System': '系统字体',
  'Profile photo': '个人头像',
  'Upload photo': '上传头像',
  'Change photo': '更换头像',
  'Remove photo': '移除头像',
  'Choose a PNG, JPEG or WebP up to 10 MB.': '请选择不超过 10 MB 的 PNG、JPEG 或 WebP 图片。',
  'Clone, pull and push projects using a personal access token.': '使用个人访问令牌克隆、拉取和推送项目。',
  'Active tokens · {count}': '有效令牌 · {count}',
  'Manage tokens': '管理令牌',
  'Unavailable': '暂不可用',
  'Import libraries as .bib files and refresh them in your projects.': '将文库导入为 .bib 文件，并在项目中刷新。',
  'Not connected': '未连接',
  'AI management': 'AI 管理',

  // Shell
  'Shared with me': '与我共享',
  Workspace: '项目区',
  Settings: '设置',
  'New project': '新建项目',
  Member: '成员',
  'Sign out': '退出登录',
  Theme: '主题',
  Language: '语言',
  Light: '浅色',
  Dark: '深色',
  Forest: '森林',
  Moss: '苔藓',
  Lavender: '薰衣草',
  Plum: '梅子',
  'Toggle Sidebar': '展开/收起侧边栏',
  More: '更多',
  Loading: '加载中',

  // Settings navigation
  Personal: '个人',
  Administration: '管理',
  Users: '用户',
  Account: '账号',
  Appearance: '外观',
  Overview: '概览',
  Invitations: '邀请',
  'AI agent': 'AI 智能体',

  // Appearance

  // Account
  Profile: '个人资料',
  Name: '姓名',
  'Avatar colour': '头像颜色',
  Email: '邮箱',
  Save: '保存',
  'Name updated': '姓名已更新',
  Password: '密码',
  'Current password': '当前密码',
  'New password': '新密码',
  // Password rules and strength (components/auth/PasswordStrength.tsx)
  '8 or more characters': '至少 8 个字符',
  'An uppercase letter': '大写字母',
  'A lowercase letter': '小写字母',
  'A number': '数字',
  Weak: '弱',
  Fair: '一般',
  Good: '良好',
  Strong: '强',
  'Confirm password': '确认密码',
  'Sign out on my other devices': '同时退出我在其他设备上的登录',
  'Change password': '修改密码',
  'Password changed': '密码已修改',
  'Password changed. Other devices were signed out.': '密码已修改，其他设备已退出登录。',
}

export default messages
