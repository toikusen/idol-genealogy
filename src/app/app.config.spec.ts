import { NgZone } from '@angular/core';
import { PlatformLocation } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { OutsideZonePlatformLocation } from './app.config';

describe('OutsideZonePlatformLocation', () => {
  it('calls the history API outside the Angular zone', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PlatformLocation, useClass: OutsideZonePlatformLocation }],
    });
    const inZone: boolean[] = [];
    const record = () => { inZone.push(NgZone.isInAngularZone()); };
    spyOn(window.history, 'pushState').and.callFake(record);
    spyOn(window.history, 'replaceState').and.callFake(record);
    const location = TestBed.inject(PlatformLocation);

    TestBed.inject(NgZone).run(() => {
      location.pushState(null, '', '/a');
      location.replaceState(null, '', '/b');
    });

    expect(inZone).toEqual([false, false]);
  });
});
