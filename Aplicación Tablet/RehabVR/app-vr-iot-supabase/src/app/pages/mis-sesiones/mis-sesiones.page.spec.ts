import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MisSesionesPage } from './mis-sesiones.page';

describe('MisSesionesPage', () => {
  let component: MisSesionesPage;
  let fixture: ComponentFixture<MisSesionesPage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(MisSesionesPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
