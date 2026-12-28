import { Component, Input, Output, EventEmitter, OnChanges, OnDestroy } from '@angular/core';
import { ElevacionDataService } from '../../services/elevacion-data.service';
import { RegistroElevacion, resumirElevacion, graficoElevacion, alertasElevacion, LIMITACION_ELEVACION } from './scaption';
export interface DatosElevacionSesion {sesionId:string;ejercicioId:string;estado:'cargando'|'listo'|'error';registro:RegistroElevacion;}
@Component({selector:'app-elevacion-frontal',standalone:true,templateUrl:'./elevacion-frontal.component.html',styleUrls:['./elevacion-frontal.component.scss']})
export class ElevacionFrontalComponent implements OnChanges,OnDestroy {
 @Input() sesionId='';@Input() ejercicioId='';@Input() actualizacion=0;@Input() enVivo=false;
 @Output() datosCargados=new EventEmitter<DatosElevacionSesion>();
 registro:RegistroElevacion={disponible:false,muestras:[],aviso:''};resumen=resumirElevacion([]);grafico=graficoElevacion([]);
 cargando=false;error='';actualizado='';limitacion=LIMITACION_ELEVACION;
 private revision=0;private timer?:ReturnType<typeof setTimeout>;
 alertas=alertasElevacion;
 ngOnChanges(){this.revision++;clearTimeout(this.timer);this.registro={disponible:false,muestras:[],aviso:''};this.resumen=resumirElevacion([]);this.grafico=graficoElevacion([]);this.actualizado='';void this.cargar();}
 ngOnDestroy(){this.revision++;clearTimeout(this.timer);}
 constructor(private datos:ElevacionDataService){}
 numero(n:number|null){return n===null?'Sin datos':n.toLocaleString('es-CL',{maximumFractionDigits:1});}
 fecha(s:string){return new Date(s).toLocaleTimeString('es-CL');}
 puntos(p:{x:number;y:number}[]){return p.map(v=>v.x.toFixed(2)+','+v.y.toFixed(2)).join(' ');}
 get ultimas(){return this.resumen.trabajo.slice(-20).reverse();}
 private emitir(estado:DatosElevacionSesion['estado']){this.datosCargados.emit({sesionId:this.sesionId,ejercicioId:this.ejercicioId,estado,registro:this.registro});}
 async cargar(){
  clearTimeout(this.timer);if(!this.sesionId||!this.ejercicioId)return;
  const revision=++this.revision;this.cargando=true;this.error='';this.emitir('cargando');
  try{const r=await this.datos.obtenerRegistro(this.sesionId,this.ejercicioId);if(revision!==this.revision)return;
   this.registro=r;this.resumen=resumirElevacion(r.muestras);this.grafico=graficoElevacion(r.muestras);this.actualizado=new Date().toLocaleTimeString('es-CL');this.emitir('listo');
  }catch(e){if(revision!==this.revision)return;this.error=e instanceof Error?e.message:'No se pudieron cargar las mediciones.';this.emitir('error');}
  finally{if(revision===this.revision){this.cargando=false;if(this.enVivo)this.timer=setTimeout(()=>{if(document.visibilityState==='hidden'){this.timer=setTimeout(()=>void this.cargar(),5000);}else void this.cargar();},5000);}}
 }
}
