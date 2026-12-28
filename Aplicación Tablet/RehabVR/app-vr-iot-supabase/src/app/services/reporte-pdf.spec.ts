import { TestBed } from '@angular/core/testing';

import { ReportePdfService } from './reporte-pdf';

describe('ReportePdfService', () => {
  let service: ReportePdfService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ReportePdfService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
