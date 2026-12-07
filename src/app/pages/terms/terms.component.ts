import { ViewportScroller } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink, Scroll } from '@angular/router';
import { SeoService } from '../../core/seo.service';
import { siteUrl } from '../../core/public-url.utils';

@Component({
  selector: 'app-terms',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './terms.component.html'
})
export class TermsComponent implements OnInit {
  today = new Date().toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric' });

  constructor(private seo: SeoService) {
    // The app scrolls every navigation to the top and has no anchor scrolling. For /terms#copyright (the
    // gacha's sound credit link) this waits for the router's Scroll event, then one more task: the
    // router's own scroll to the top handles the same event after this subscriber.
    const scroller = inject(ViewportScroller);
    inject(Router).events.pipe(takeUntilDestroyed()).subscribe(e => {
      if (e instanceof Scroll && e.anchor) setTimeout(() => scroller.scrollToAnchor(e.anchor!));
    });
  }

  ngOnInit(): void {
    const pageUrl = siteUrl('/terms');
    this.seo.setPage(
      '使用條款 | Idol Maps',
      'Idol Maps 服務使用條款，包含使用規範、投稿授權、廣告聲明與免責聲明。',
      pageUrl
    );
    this.seo.setJsonLdGraph([
      {
        '@type': 'TermsOfService',
        name: 'Idol Maps 使用條款',
        url: pageUrl,
      },
      {
        '@type': 'WebPage',
        name: '使用條款',
        url: pageUrl,
        isPartOf: {
          '@type': 'WebSite',
          name: 'Idol Maps',
          url: siteUrl('/'),
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Idol Maps', item: siteUrl('/') },
          { '@type': 'ListItem', position: 2, name: '使用條款', item: pageUrl },
        ],
      },
    ]);
  }
}
