import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditarEjercicioPage } from './editar-ejercicio.page';

describe('EditarEjercicioPage', () => {
  let component: EditarEjercicioPage;
  let fixture: ComponentFixture<EditarEjercicioPage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(EditarEjercicioPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
