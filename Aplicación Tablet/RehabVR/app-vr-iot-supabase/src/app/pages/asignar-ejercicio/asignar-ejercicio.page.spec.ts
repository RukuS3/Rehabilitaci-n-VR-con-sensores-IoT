import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AsignarEjercicioPage } from './asignar-ejercicio.page';

describe('AsignarEjercicioPage', () => {
  let component: AsignarEjercicioPage;
  let fixture: ComponentFixture<AsignarEjercicioPage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(AsignarEjercicioPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
