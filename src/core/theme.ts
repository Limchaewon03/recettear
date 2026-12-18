import { UIThemeData } from '../types/data';

export function applyUITheme(theme: UIThemeData): void {
  const root = document.documentElement;
  root.style.setProperty('--bg', theme.colors.bg);
  root.style.setProperty('--panel', theme.colors.panel);
  root.style.setProperty('--panel-border', theme.colors.panelBorder);
  root.style.setProperty('--text', theme.colors.text);
  root.style.setProperty('--muted', theme.colors.muted);
  root.style.setProperty('--accent', theme.colors.accent);
  root.style.setProperty('--danger', theme.colors.danger);
  root.style.setProperty('--success', theme.colors.success);
  root.style.setProperty('--warn', theme.colors.warn);
  root.style.setProperty('--font-family', theme.fontFamily);
}
