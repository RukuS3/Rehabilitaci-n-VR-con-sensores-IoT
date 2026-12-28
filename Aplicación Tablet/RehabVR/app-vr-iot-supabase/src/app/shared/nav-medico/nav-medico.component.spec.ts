import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { NavMedicoComponent } from './nav-medico.component';

describe('NavMedicoComponent', () => {
  let component: NavMedicoComponent;
  let fixture: ComponentFixture<NavMedicoComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      imports: [NavMedicoComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(NavMedicoComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }));

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
