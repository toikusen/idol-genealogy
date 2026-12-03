import { TestBed } from '@angular/core/testing';
import { PwaInstallPromptComponent } from './pwa-install-prompt.component';

describe('PwaInstallPromptComponent suppressed', () => {
  const setup = (suppressed: boolean) => {
    const fixture = TestBed.createComponent(PwaInstallPromptComponent);
    fixture.componentRef.setInput('suppressed', suppressed);
    fixture.componentInstance.visible.set(true);
    fixture.detectChanges();
    return fixture;
  };

  it('keeps the sheet hidden while suppressed and shows it once released, without remounting', () => {
    const fixture = setup(true);
    const cmp = fixture.componentInstance;
    expect(cmp.shown()).toBeFalse();
    expect(fixture.nativeElement.children.length).toBe(0);

    fixture.componentRef.setInput('suppressed', false);
    fixture.detectChanges();
    expect(fixture.componentInstance).toBe(cmp);
    expect(cmp.shown()).toBeTrue();
  });
});
