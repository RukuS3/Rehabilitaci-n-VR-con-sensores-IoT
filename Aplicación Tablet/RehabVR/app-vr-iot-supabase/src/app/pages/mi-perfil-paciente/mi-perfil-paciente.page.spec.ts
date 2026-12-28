import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MiPerfilPacientePage } from './mi-perfil-paciente.page';

describe('MiPerfilPacientePage', () => {
  let component: MiPerfilPacientePage;
  let fixture: ComponentFixture<MiPerfilPacientePage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(MiPerfilPacientePage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
