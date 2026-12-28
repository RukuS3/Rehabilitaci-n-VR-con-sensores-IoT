import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ProgresoPacientePage } from './progreso-paciente.page';

describe('ProgresoPacientePage', () => {
  let component: ProgresoPacientePage;
  let fixture: ComponentFixture<ProgresoPacientePage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(ProgresoPacientePage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
