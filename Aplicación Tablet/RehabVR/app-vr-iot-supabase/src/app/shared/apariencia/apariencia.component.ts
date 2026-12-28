import { Component, inject } from '@angular/core';
import { ThemeService } from '../../services/theme.service';

@Component({
  selector: 'app-apariencia',
  standalone: true,
  template: `
    <section class="appearance-card">
      <h2>Apariencia</h2>
      <p>Elige cómo quieres ver RehabVR. Se guardará en este dispositivo.</p>
      <label> Tema de la aplicación
        <select [value]="theme.preferencia" (change)="theme.seleccionar($any($event.target).value)">
          <option value="claro">Claro</option>
          <option value="oscuro">Oscuro</option>
          <option value="sistema">Según el sistema</option>
        </select>
      </label>
    </section>
  `,
  styles: [`
    :host { display: block; margin-bottom: 18px; }
    .appearance-card { padding: 24px; border-radius: 22px; background: var(--rehab-surface); color: var(--rehab-text); }
    h2 { margin: 0 0 8px; font-size: 20px; }
    p { color: var(--rehab-muted); font-size: 14px; line-height: 1.5; }
    label { display: grid; gap: 10px; font-weight: 600; }
    select { width: 100%; min-height: 48px; padding: 12px; border: 1px solid var(--rehab-border); border-radius: 12px; background: var(--rehab-surface); color: var(--rehab-text); font: inherit; }
    select:focus-visible { outline: 2px solid #696cff; outline-offset: 3px; }
  `],
})
export class AparienciaComponent {
  readonly theme = inject(ThemeService);
}
