import { NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AnalyticsService, analyticsPath } from './analytics.service';

describe('AnalyticsService', () => {
  let service: AnalyticsService;
  let gtagSpy: jasmine.Spy;

  beforeEach(() => {
    // Simulate browser environment with gtag
    (window as any).gtag = jasmine.createSpy('gtag');
    gtagSpy = (window as any).gtag;

    TestBed.configureTestingModule({ providers: [AnalyticsService] });
    service = TestBed.inject(AnalyticsService);
  });

  afterEach(() => {
    delete (window as any).gtag;
  });

  it('should be created', () => expect(service).toBeTruthy());

  it('trackPageView() should call gtag with page_view event', () => {
    service.trackPageView('/member/123');
    expect(gtagSpy).toHaveBeenCalledWith('event', 'page_view', {
      page_location: window.location.origin + '/member/123'
    });
  });

  it('drops the group from COLLECTION locations, for page views and for the events that follow', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    service.trackPageView(`/gacha?group=${id}`);
    expect(gtagSpy).toHaveBeenCalledWith('set', { page_location: window.location.origin + '/gacha' });
    expect(gtagSpy).toHaveBeenCalledWith('event', 'page_view', { page_location: window.location.origin + '/gacha' });
    expect(analyticsPath(`/collection/groups/${id}`)).toBe('/collection/groups');
    expect(analyticsPath('/collection?x=1')).toBe('/collection');
    expect(analyticsPath('/member/1?tab=a')).toBe('/member/1?tab=a');
    expect(analyticsPath('/gachapon')).toBe('/gachapon');
  });

  it('calls gtag outside the Angular zone so its timers cannot block stability', () => {
    const inZone: boolean[] = [];
    gtagSpy.and.callFake(() => inZone.push(NgZone.isInAngularZone()));

    TestBed.inject(NgZone).run(() => {
      service.trackPageView('/member/123');
      service.trackEvent('view_member');
    });

    expect(inZone).toEqual([false, false, false]);
  });

  it('trackPageView() should skip admin pages', () => {
    service.trackPageView('/admin/members');
    expect(gtagSpy).not.toHaveBeenCalled();
  });

  it('trackEvent() should call gtag with given event name and params', () => {
    service.trackEvent('view_member', { member_id: 'abc', member_name: '小花' });
    expect(gtagSpy).toHaveBeenCalledWith('event', 'view_member', {
      member_id: 'abc',
      member_name: '小花'
    });
  });

  it('trackPageView() should not throw if gtag is not defined', () => {
    delete (window as any).gtag;
    expect(() => service.trackPageView('/test')).not.toThrow();
  });
});
