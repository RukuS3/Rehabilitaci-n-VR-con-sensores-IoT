import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SesionVrPage } from './sesion-vr.page';

describe('SesionVrPage', () => {
  let component: SesionVrPage;
  let fixture: ComponentFixture<SesionVrPage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(SesionVrPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
