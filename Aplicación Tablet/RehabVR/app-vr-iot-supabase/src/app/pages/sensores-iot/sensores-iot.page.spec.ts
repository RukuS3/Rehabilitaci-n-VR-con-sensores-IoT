import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SensoresIotPage } from './sensores-iot.page';

describe('SensoresIotPage', () => {
  let component: SensoresIotPage;
  let fixture: ComponentFixture<SensoresIotPage>;

  beforeEach(() => {
    fixture = TestBed.createComponent(SensoresIotPage);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
