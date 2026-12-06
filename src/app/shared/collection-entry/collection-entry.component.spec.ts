import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';
import { COLLECTION_ENTRY_ENABLED, CollectionEntryComponent } from './collection-entry.component';

describe('CollectionEntryComponent', () => {
  const render = (enabled: boolean) => {
    TestBed.configureTestingModule({
      imports: [CollectionEntryComponent],
      providers: [provideRouter([]), { provide: AnalyticsService, useValue: { trackEvent: () => {} } }],
    });
    const fixture = TestBed.createComponent(CollectionEntryComponent);
    (fixture.componentInstance as unknown as { enabled: boolean }).enabled = enabled;
    fixture.componentRef.setInput('page', 'member');
    fixture.componentRef.setInput('groupId', 'g1');
    fixture.componentRef.setInput('groupName', 'Group');
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('is switched off until COLLECTION is ready (IDOL-025)', () => {
    expect(COLLECTION_ENTRY_ENABLED).toBeFalse();
  });

  it('renders no entry on a member page while the switch is off', () => {
    expect(render(COLLECTION_ENTRY_ENABLED).querySelector('a')).toBeNull();
  });

  it('links to the pack when the switch is on', () => {
    expect(render(true).querySelector('a')?.getAttribute('href')).toBe('/gacha?group=g1');
  });
});
