import { Injectable } from '@angular/core';

export type Apariencia = 'claro' | 'oscuro' | 'sistema';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly key = 'rehabvr.apariencia';
  private readonly system = window.matchMedia('(prefers-color-scheme: dark)');
  preferencia: Apariencia = 'sistema';

  constructor() {
    try {
      const saved = localStorage.getItem(this.key);
      if (saved === 'claro' || saved === 'oscuro' || saved === 'sistema') this.preferencia = saved;
    } catch { /* Keep the system default if storage is unavailable. */ }
    this.aplicar();
    this.system.addEventListener('change', () => this.aplicar());
  }

  seleccionar(value: string): void {
    if (value !== 'claro' && value !== 'oscuro' && value !== 'sistema') return;
    this.preferencia = value;
    try { localStorage.setItem(this.key, value); } catch { /* Apply for this run. */ }
    this.aplicar();
  }

  private aplicar(): void {
    const dark = this.preferencia === 'oscuro' || (this.preferencia === 'sistema' && this.system.matches);
    document.documentElement.classList.toggle('ion-palette-dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  }
}
