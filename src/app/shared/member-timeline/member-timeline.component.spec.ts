import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MemberTimelineComponent } from './member-timeline.component';

describe('MemberTimelineComponent add-history card', () => {
  function render(histories: any[]) {
    TestBed.configureTestingModule({
      imports: [MemberTimelineComponent],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(MemberTimelineComponent);
    fixture.componentInstance.histories = histories;
    fixture.componentInstance.ngOnChanges();
    fixture.detectChanges();
    return fixture;
  }

  it('offers an add button when the member has no history', () => {
    const fixture = render([]);
    const emitted = jasmine.createSpy('addHistory');
    fixture.componentInstance.addHistory.subscribe(emitted);
    const btn: HTMLButtonElement | null = fixture.nativeElement.querySelector('[data-testid="add-history"]');
    expect(btn).not.toBeNull();
    btn!.click();
    expect(emitted).toHaveBeenCalled();
  });

  it('shows no add card once the member has history', () => {
    const fixture = render([{
      id: 'h1', member_id: 'm1', group_id: 'g1', status: 'active',
      joined_at: '2024-01-01', left_at: null, group: { id: 'g1', name: 'G', color: '#ff88aa' },
    }]);
    expect(fixture.nativeElement.querySelector('[data-testid="add-history"]')).toBeNull();
  });

  it('emits edit and delete-report separately for a history row', () => {
    const history = {
      id: 'h1', member_id: 'm1', group_id: 'g1', status: 'active',
      joined_at: '2024-01-01', left_at: null, group: { id: 'g1', name: 'G', color: '#ff88aa' },
    };
    const fixture = render([history]);
    const edited = jasmine.createSpy('editHistory');
    const reported = jasmine.createSpy('reportHistory');
    fixture.componentInstance.editHistory.subscribe(edited);
    fixture.componentInstance.reportHistory.subscribe(reported);

    fixture.nativeElement.querySelector('[data-testid="edit-history"]').click();
    expect(edited).toHaveBeenCalledWith(history);
    expect(reported).not.toHaveBeenCalled();

    fixture.nativeElement.querySelector('[data-testid="report-history"]').click();
    expect(reported).toHaveBeenCalledWith(history);
  });

  describe('per-group colour', () => {
    const history = (id: string, groupId: string) => ({
      id, member_id: 'm1', group_id: groupId, status: 'active',
      joined_at: '2024-01-01', left_at: null, group: { id: groupId, name: groupId.toUpperCase(), color: '#ff88aa' },
    });

    it('shows a swatch and the colour name next to the group that has an exception', () => {
      const fixture = TestBed.configureTestingModule({ imports: [MemberTimelineComponent], providers: [provideRouter([])] })
        .createComponent(MemberTimelineComponent);
      fixture.componentInstance.histories = [history('h1', 'g1'), history('h2', 'g2')] as any;
      fixture.componentInstance.groupColors = { g1: { group_id: 'g1', color: '#3366cc', color_name: '藍' } };
      fixture.componentInstance.ngOnChanges();
      fixture.detectChanges();
      const tags: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('[data-testid="group-color"]'));
      expect(tags.length).toBe(1);
      expect(tags[0].textContent!.trim()).toBe('藍');
      expect(tags[0].getAttribute('title')).toBe('團體內代表色：藍 #3366cc');
      const swatch = tags[0].querySelector('[data-testid="group-color-swatch"]') as HTMLElement;
      expect(swatch.style.background).toContain('rgb(51, 102, 204)');
    });

    it('shows only the swatch when the exception has no colour name', () => {
      const fixture = render([history('h1', 'g1')]);
      fixture.componentInstance.groupColors = { g1: { group_id: 'g1', color: '#3366cc', color_name: null } };
      fixture.detectChanges();
      const tag: HTMLElement = fixture.nativeElement.querySelector('[data-testid="group-color"]');
      expect(tag.textContent!.trim()).toBe('');
      expect(tag.getAttribute('title')).toBe('團體內代表色：#3366cc');
    });

    it('renders nothing extra without exceptions', () => {
      const fixture = render([history('h1', 'g1')]);
      expect(fixture.nativeElement.querySelector('[data-testid="group-color"]')).toBeNull();
    });
  });
});
