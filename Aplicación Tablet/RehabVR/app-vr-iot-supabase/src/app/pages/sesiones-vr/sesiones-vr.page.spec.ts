import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SesionesVrPage } from './sesiones-vr.page';

describe('SesionesVrPage', () => {
  let component: SesionesVrPage;
  let fixture: ComponentFixture<SesionesVrPage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(SesionesVrPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
