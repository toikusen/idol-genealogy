import { ApplicationRef, NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SupabaseService } from './supabase.service';

describe('SupabaseService', () => {
  let service: SupabaseService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    // Created inside the Angular zone, as it is when a component injects it.
    service = TestBed.inject(NgZone).run(() => TestBed.inject(SupabaseService));
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should expose a supabase client', () => {
    expect(service.client).toBeTruthy();
  });

  it('lets the application become stable despite the auth refresh ticker', async () => {
    await service.getSessionOnce();
    const outcome = await Promise.race([
      TestBed.inject(ApplicationRef).whenStable().then(() => 'resolved'),
      new Promise(resolve => setTimeout(() => resolve('timed out'), 2000)),
    ]);
    expect(outcome).toBe('resolved');
  });

  it('should expose authState$ observable', () => {
    expect(service.authState$).toBeTruthy();
  });
});
