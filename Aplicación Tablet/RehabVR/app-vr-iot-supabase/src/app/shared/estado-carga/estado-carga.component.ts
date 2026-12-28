import { Component, Input } from '@angular/core';
@Component({
 selector: 'app-estado-carga',
 template: '<div class="carga" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span><span>{{ mensaje }}</span></div>',
 styles: [`
 :host { display: block; }
 .carga { display:flex; align-items:center; justify-content:center; gap:14px; padding:32px 20px; min-height:96px; color:var(--ion-text-color); }
 .spinner { width:26px; height:26px; border:3px solid rgba(112,105,255,.22); border-top-color:#8179ff; border-radius:50%; animation:girar .8s linear infinite; flex-shrink:0; }
 @keyframes girar { to { transform:rotate(360deg); } }
 @media(prefers-reduced-motion:reduce) { .spinner { animation:none; } }
 `],
})
export class EstadoCargaComponent { @Input() mensaje = 'Cargando información…'; }
