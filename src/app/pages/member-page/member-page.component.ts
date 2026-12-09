import { Component, DestroyRef, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { SeoService } from '../../core/seo.service';
import { AnalyticsService } from '../../core/analytics.service';
import { ViewCountService } from '../../core/view-count.service';
import { MemberTimelineComponent } from '../../shared/member-timeline/member-timeline.component';
import { MemberCareerGraphComponent } from '../../shared/member-career-graph/member-career-graph.component';
import { ProposalPanelComponent } from '../../shared/proposal-panel/proposal-panel.component';
import { Member, History, Proposal, MemberSong, Group } from '../../models';
import { GroupEventsComponent } from '../../shared/group-events/group-events.component';
import { ProposalService } from '../../core/proposal.service';
import { getDiffFields, getDeleteSummary, getRelatedSubjectName, buildSongReportPayload, DiffField } from '../../core/proposal-diff.utils';
import { formatRelativeTime } from '../../core/time.utils';
import { RecordEditHistoryComponent } from '../../shared/record-edit-history/record-edit-history.component';
import { GroupService } from '../../core/group.service';
import { MemberSongService } from '../../core/member-song.service';
import { SupabaseService } from '../../core/supabase.service';
import { MemberGroupColor, MemberGroupColorsService, groupColorSummary } from '../../core/member-group-colors.service';
import { isPublicGroupRecord } from '../../core/public-record.utils';
import { AdminRoleService } from '../../core/admin-role.service';
import { FormsModule } from '@angular/forms';
import { memberPath, siteUrl } from '../../core/public-url.utils';
import { MemberPageData } from '../../core/page-data.resolvers';
import { memberIndexabilitySignals, isAdEligible } from '../../core/indexability.utils';
import { normalizeSnsUrl } from '../../core/sns-url.utils';
import { hasCareerEnded } from '../../core/member-career.utils';
import { SupabaseImgPipe } from '../../shared/supabase-img.pipe';
import { FavoriteToggleComponent } from '../../shared/favorite-toggle/favorite-toggle.component';
import { PhotoLightboxComponent } from '../../shared/photo-lightbox/photo-lightbox.component';
import { CollectionEntryComponent } from '../../shared/collection-entry/collection-entry.component';
import { SukigaoEntryComponent } from '../../shared/sukigao-entry/sukigao-entry.component';
import {
  photographyBadgeColor,
  photographyBadgeTextColor,
  photographyBadgeBorderColor,
  photographyStatusLabel,
} from '../../core/photography-policy.utils';

@Component({
  selector: 'app-member-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, MemberTimelineComponent, MemberCareerGraphComponent, ProposalPanelComponent, RecordEditHistoryComponent, SupabaseImgPipe, GroupEventsComponent, FavoriteToggleComponent, PhotoLightboxComponent, SukigaoEntryComponent, CollectionEntryComponent],
  templateUrl: './member-page.component.html',
  styleUrl: './member-page.component.css',
})
export class MemberPageComponent implements OnInit {
  member: Member | null = null;
  histories: History[] = [];
  /** Per-group colour exceptions by group id; empty until loaded or when member_group_colors is unreadable. */
  groupColors: Record<string, MemberGroupColor> = {};
  activeGroups: Group[] = [];
  /** False once every history entry has ended (graduated/transferred/withdrawn). */
  showRecentEvents = false;

  loading = true;
  deferredLoading = false;
  error = false;
  historyView: 'timeline' | 'career' = 'timeline';
  showProposalPanel = false;
  showDeletePanel = false;
  showOverseasPanel = false;
  historyToDelete: History | null = null;
  historyToEdit: History | null = null;
  allGroupsList: { id: string; name: string }[] = [];
  lastProposal: Proposal | null = null;
  showEditHistory = false;
  linkCopied = false;
  companyName: string | null = null;
  companyId: string | null = null;
  adEligible = false;
  photographyBadgeColor = photographyBadgeColor;
  photographyBadgeTextColor = photographyBadgeTextColor;
  photographyBadgeBorderColor = photographyBadgeBorderColor;
  photographyStatusLabel = photographyStatusLabel;
  lightboxOpen = false;
  openLightbox(): void { this.lightboxOpen = true; }
  closeLightbox(): void { this.lightboxOpen = false; }
  snsUrls: { instagram: string | null; facebook: string | null; x: string | null; maid: string | null } = {
    instagram: null, facebook: null, x: null, maid: null,
  };

  // Songs section
  memberSongs: MemberSong[] = [];
  isLoggedIn = false;
  isAdmin = false;
  currentUserId: string | null = null;
  showAddSongForm = false;
  editingSong: MemberSong | null = null;
  songFormData: Partial<MemberSong> = {};
  private pendingEditSongId: string | null = null;
  songSaving = false;
  songError = '';
  reportingSong: MemberSong | null = null;
  songReportNote = '';
  songReportUrl = '';
  songReporterName = '';
  songReportSubmitting = false;
  songReportError = '';
  songReportDone = false;
  deletingSongId: string | null = null;
  private routeDataSub?: Subscription;
  private currentLoadId: string | null = null;

  get lastProposalDiffFields(): DiffField[] {
    return this.lastProposal ? getDiffFields(this.lastProposal) : [];
  }

  formatRelativeTime(date: string | null): string {
    return formatRelativeTime(date);
  }

  get latestEditSummary(): string {
    const p = this.lastProposal;
    if (!p) return '';
    const submitter = p.submitter_name || '貢獻者';
    const relative = this.formatRelativeTime(p.reviewed_at);
    const subject = getRelatedSubjectName(p, 'group_id', id => this.allGroupsList.find(g => g.id === id)?.name);
    if (p.table_name === 'member_group_colors') {
      const groupId = p.proposed_data?.['group_id'] ?? p.original_data?.['group_id'];
      return `${relative} · ${submitter} ${groupColorSummary(p, this.allGroupsList.find(g => g.id === groupId)?.name)}`;
    }
    if (p.operation === 'UPDATE' && this.lastProposalDiffFields.length > 0) {
      const target = subject ? `${subject}的` : '';
      return `${relative} · ${submitter} 更新了${target}「${this.lastProposalDiffFields[0].label}」`;
    }
    if (p.operation === 'DELETE') {
      return `${relative} · ${submitter} ${getDeleteSummary(p)}`;
    }
    if (p.operation === 'INSERT') {
      if (p.table_name === 'history') return `${relative} · ${submitter} 新增了${subject ? `${subject}的` : ''}歷程紀錄`;
      if (p.table_name === 'member_songs') return `${relative} · ${submitter} 新增了歌曲${subject ? `「${subject}」` : ''}`;
      if (p.table_name === 'members') return `${relative} · ${submitter} 建立頁面`;
      return `${relative} · ${submitter} 新增資料`;
    }
    return `${relative} · ${submitter} 補充`;
  }

  get editorialSuggestions(): string[] {
    if (!this.member) return [];
    const suggestions: string[] = [];
    const hasSocial = !!(this.member.instagram || this.member.facebook || this.member.x || this.member.maid_url) || this.member.no_sns === true;
    if (!this.member.photo_url) suggestions.push('可補上成員照片或公開宣材照');
    if (!hasSocial) suggestions.push('可補上官方社群或公開個人頁面');
    if (!this.histories.length) suggestions.push('可補上加入、畢業或移籍等活動歷程');
    if (!this.member.birthdate) suggestions.push('可補上公開生日資訊');
    return suggestions.slice(0, 3);
  }

  constructor(
    private route: ActivatedRoute,
    private seo: SeoService,
    private proposalService: ProposalService,
    private analytics: AnalyticsService,
    private viewCount: ViewCountService,
    private memberSongService: MemberSongService,
    private supabaseAuth: SupabaseService,
    private adminRole: AdminRoleService,
    private groupService: GroupService,
    private memberGroupColors: MemberGroupColorsService,
    private destroyRef: DestroyRef,
  ) {}

  async ngOnInit() {
    this.supabaseAuth.authState$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(s => {
      this.isLoggedIn = !!s?.user;
      this.currentUserId = s?.user?.id ?? null;
    });
    this.adminRole.isAdmin$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(v => { this.isAdmin = v; });
    this.routeDataSub = this.route.data.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(({ pageData }) => {
      const data = pageData as MemberPageData;
      this.applyPageData(data);
      if (data.member && !data.error) {
        this.loadDeferredData(data.member.id);
      }
    });
    this.route.queryParams.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      if (params['propose'] === 'true') {
        this.showProposalPanel = true;
      }
      if (params['editSongId']) {
        this.pendingEditSongId = params['editSongId'];
      }
    });
    this.route.fragment.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(fragment => {
      if (fragment === 'propose') {
        this.showProposalPanel = true;
      }
    });
  }

  private async loadDeferredData(memberId: string): Promise<void> {
    this.currentLoadId = memberId;
    this.deferredLoading = true;
    try {
      const [groups, proposals, historyProposals, songProposals, songs, groupColors, colourChanges] = await Promise.all([
        this.groupService.getAll().catch(() => []),
        this.proposalService.getApprovedByRecord('members', memberId).catch(() => []),
        this.proposalService.getApprovedHistoryByField('member_id', memberId).catch(() => [] as Proposal[]),
        this.proposalService.getApprovedSongsByField('member_songs', 'member_id', memberId).catch(() => [] as Proposal[]),
        this.memberSongService.getByMember(memberId).catch(() => []),
        this.memberGroupColors.byGroup(memberId).catch(() => ({})),
        this.memberGroupColors.changeLog(memberId).catch(() => [] as Proposal[]),
      ]);
      if (this.currentLoadId === memberId && !this.routeDataSub?.closed) {
        this.allGroupsList = groups
          .filter(isPublicGroupRecord)
          .map(g => ({ id: g.id, name: g.name }))
          .sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'));
        const allProposals = [...proposals, ...historyProposals, ...songProposals, ...colourChanges].sort((a, b) =>
          new Date(b.reviewed_at ?? b.created_at).getTime() -
          new Date(a.reviewed_at ?? a.created_at).getTime()
        );
        this.lastProposal = allProposals[0] ?? null;
        this.memberSongs = songs;
        this.groupColors = groupColors;
        if (this.pendingEditSongId) {
          const song = this.memberSongs.find(s => s.id === this.pendingEditSongId);
          if (song) this.openEditSong(song);
          this.pendingEditSongId = null;
        }
      }
    } finally {
      if (this.currentLoadId === memberId) {
        this.deferredLoading = false;
      }
    }
  }

  private applyPageData(pageData: MemberPageData) {
    this.loading = false;
    this.error = pageData.error;
    this.member = pageData.member;
    this.histories = pageData.histories;
    this.groupColors = {};
    this.activeGroups = this.buildActiveGroups(pageData.histories);
    this.showRecentEvents = !!pageData.member && !hasCareerEnded(pageData.histories);
    this.companyName = pageData.companyName;
    this.companyId = pageData.companyId;
    this.allGroupsList = pageData.allGroupsList;
    this.lastProposal = pageData.lastProposal;
    this.memberSongs = pageData.memberSongs;

    if (!pageData.member || pageData.error) {
      this.seo.setPage(
        '找不到成員 | Idol Maps',
        '很抱歉，您要查詢的成員不存在或已被移除。',
        siteUrl('/members')
      );
      this.seo.setRobotsNoIndex(true);
      this.seo.clearJsonLd();
      this.adEligible = false;
      this.activeGroups = [];
      this.snsUrls = { instagram: null, facebook: null, x: null, maid: null };
      return;
    }

    const member = pageData.member;
    const id = member.id;
    const displayName = member.name ?? member.name_roman ?? '';
    const hiraganaName = member.name_hiragana;
    const romanName = member.name_roman;

    const groupParts = pageData.histories
      .filter(h => h.group || h.external_group_name)
      .sort((a, b) => (a.joined_at ?? '').localeCompare(b.joined_at ?? ''))
      .map(h => {
        const gName = h.group?.name || h.external_group_name || '';
        const from = h.joined_at ? h.joined_at.slice(0, 4) : null;
        const to = h.left_at ? h.left_at.slice(0, 4) : (h.status === 'active' || h.status === 'trainee' || h.status === 'hiatus' ? '至今' : null);
        const range = from ? (to ? `${from}–${to}` : from) : '';
        return range ? `${gName}（${range}）` : gName;
      });
    const altNames = [hiraganaName, romanName].filter((v): v is string => !!v);
    const nameStr = altNames.length > 0 ? `${displayName}（${altNames.join(' / ')}）` : displayName;
    const description = groupParts.length > 0
      ? `${nameStr}是台灣地下偶像，曾隸屬${groupParts.join('、')}。查看活動歷程、所屬團體與近期演出資訊。`
      : `${displayName}的完整資料，包含所屬團體、活動記錄與近期演出資訊。`;

    this.seo.setPage(
      `${displayName} - Idol Maps`,
      description,
      siteUrl(memberPath(id)),
      member.photo_url ?? undefined,
      'profile'
    );

    const signals = memberIndexabilitySignals(member, pageData.histories.length);
    this.seo.setRobotsNoIndex(false);
    this.adEligible = isAdEligible(signals);

    this.snsUrls = {
      instagram: normalizeSnsUrl(member.instagram, 'instagram'),
      facebook: normalizeSnsUrl(member.facebook, 'facebook'),
      x: normalizeSnsUrl(member.x, 'x'),
      maid: member.maid_url?.trim() || null,
    };
    const sameAs: string[] = [
      this.snsUrls.instagram,
      this.snsUrls.facebook,
      this.snsUrls.x,
      this.snsUrls.maid,
    ].filter((v): v is string => !!v);

    const personSchema: Record<string, any> = {
      '@type': 'Person',
      name: displayName,
      url: siteUrl(memberPath(id)),
      ...(member.created_at && { datePublished: member.created_at }),
      ...(member.updated_at && { dateModified: member.updated_at }),
      ...((() => {
        const alternateNames = [hiraganaName, romanName, member.nickname].filter((v): v is string => !!v);
        return alternateNames.length > 0
          ? { alternateName: alternateNames.length === 1 ? alternateNames[0] : alternateNames }
          : {};
      })()),
      ...(member.birthdate && { birthDate: member.birthdate }),
      ...(member.photo_url && { image: member.photo_url }),
      description,
      ...(sameAs.length > 0 && { sameAs }),
    };
    const groupsForSchema = pageData.histories
      .filter(h => h.group)
      .map(h => ({ '@type': 'MusicGroup', name: h.group!.name }));
    if (groupsForSchema.length > 0) personSchema['memberOf'] = groupsForSchema;

    const breadcrumb = {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Idol Maps', item: siteUrl('/') },
        { '@type': 'ListItem', position: 2, name: '全部成員', item: siteUrl('/members') },
        { '@type': 'ListItem', position: 3, name: displayName, item: siteUrl(memberPath(id)) },
      ],
    };

    this.seo.setJsonLdGraph([personSchema, breadcrumb]);
    this.analytics.trackEvent('view_member', {
      member_id: id,
      member_name: displayName,
    });
    this.viewCount.increment('member', id).catch(() => {});
  }

  private buildActiveGroups(histories: History[]): Group[] {
    const statuses = new Set(['active', 'trainee', 'concurrent', 'support']);
    const seen = new Set<string>();
    return histories
      .filter(h => statuses.has(h.status ?? '') && h.group != null)
      .map(h => h.group!)
      .filter(g => !seen.has(g.id) && seen.add(g.id));
  }

  canEditSong(song: MemberSong): boolean {
    return this.isAdmin || (!!this.currentUserId && song.created_by === this.currentUserId);
  }

  openAddSong() {
    this.editingSong = null;
    const maxOrder = this.memberSongs.reduce((m, s) => Math.max(m, s.sort_order ?? 0), 0);
    this.songFormData = { member_id: this.member!.id, sort_order: maxOrder + 1 };
    this.showAddSongForm = true;
    this.songError = '';
  }

  openEditSong(song: MemberSong) {
    this.editingSong = song;
    this.songFormData = { ...song };
    this.showAddSongForm = true;
    this.songError = '';
  }

  cancelSongForm() {
    this.showAddSongForm = false;
    this.editingSong = null;
    this.songFormData = {};
    this.songError = '';
  }

  async saveSong() {
    if (!this.songFormData.title?.trim()) { this.songError = '請輸入歌曲名稱'; return; }
    if (!this.songFormData.sort_order || this.songFormData.sort_order < 1) { this.songError = '請輸入第幾首單曲（最小為 1）'; return; }
    this.songSaving = true;
    this.songError = '';
    try {
      const memberId = this.member?.id ?? this.route.snapshot.paramMap.get('id')!;
      if (this.editingSong) {
        const originalSong = this.editingSong;
        const updated = await this.memberSongService.update(this.editingSong.id, {
          title: this.songFormData.title,
          release_date: this.songFormData.release_date || null,
          youtube_url: this.songFormData.youtube_url || null,
          composer: this.songFormData.composer || null,
          lyricist: this.songFormData.lyricist || null,
          arranger: this.songFormData.arranger || null,
          choreographer: this.songFormData.choreographer || null,
          notes: this.songFormData.notes || null,
          sort_order: this.songFormData.sort_order ?? 1,
        });
        this.memberSongs = this.memberSongs.map(s => s.id === updated.id ? updated : s)
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
        await this.proposalService.recordDirectEdit('member_songs', originalSong.id, originalSong, { ...originalSong, ...updated }).catch(e => console.error('[EditHistory] recordDirectEdit failed:', e));
      } else {
        const created = await this.memberSongService.create({
          member_id: memberId,
          title: this.songFormData.title,
          release_date: this.songFormData.release_date || null,
          youtube_url: this.songFormData.youtube_url || null,
          composer: this.songFormData.composer || null,
          lyricist: this.songFormData.lyricist || null,
          arranger: this.songFormData.arranger || null,
          choreographer: this.songFormData.choreographer || null,
          notes: this.songFormData.notes || null,
          sort_order: this.songFormData.sort_order ?? 1,
        });
        this.memberSongs = [...this.memberSongs, created]
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
        await this.proposalService.recordDirectEdit('member_songs', created.id, {}, created, 'INSERT').catch(e => console.error('[EditHistory] recordDirectEdit failed:', e));
      }
      this.cancelSongForm();
    } catch (e: any) {
      this.songError = e.message ?? '儲存失敗';
    } finally {
      this.songSaving = false;
    }
  }

  async deleteSong(song: MemberSong) {
    if (this.deletingSongId) return;
    if (!confirm(`確定要刪除「${song.title}」嗎？`)) return;
    this.deletingSongId = song.id;
    try {
      await this.memberSongService.delete(song.id);
      await this.proposalService.recordDirectEdit('member_songs', song.id, song, {}, 'DELETE').catch(e => console.error('[EditHistory] recordDirectEdit failed:', e));
      this.memberSongs = this.memberSongs.filter(s => s.id !== song.id);
    } catch (e: any) {
      alert(e.message ?? '刪除失敗');
    } finally {
      this.deletingSongId = null;
    }
  }

  startReportSong(song: MemberSong) {
    this.reportingSong = song;
    this.songReportNote = '';
    this.songReportUrl = '';
    this.songReporterName = '';
    this.songReportError = '';
    this.songReportDone = false;
  }

  cancelSongReport() { this.reportingSong = null; }

  async submitSongReport() {
    if (!this.songReportNote.trim()) { this.songReportError = '請說明問題'; return; }
    this.songReportSubmitting = true;
    this.songReportError = '';
    try {
      const session = await this.supabaseAuth.getSessionOnce();
      const payload = buildSongReportPayload(this.reportingSong!, this.songReportUrl);
      await this.proposalService.submit({
        table_name: 'member_songs',
        record_id: this.reportingSong!.id,
        operation: 'UPDATE',
        proposed_data: payload.proposed_data,
        original_data: payload.original_data,
        submitter_id: session?.user?.id ?? null,
        submitter_name: this.songReporterName.trim() || (session?.user?.email ?? '匿名'),
        submitter_email: session?.user?.email ?? null,
        submitter_note: this.songReportNote.trim(),
      });
      this.analytics.trackEvent('proposal_submit', { table: 'member_songs', operation: 'UPDATE' });
      this.songReportDone = true;
      setTimeout(() => { this.reportingSong = null; this.songReportDone = false; }, 2000);
    } catch (e: any) {
      this.songReportError = e.message ?? '送出失敗';
    } finally {
      this.songReportSubmitting = false;
    }
  }

  extractYouTubeId(url: string): string | null {
    const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([A-Za-z0-9_-]{11})/);
    return m ? m[1] : null;
  }

  extractYouTubeThumbnail(url: string | null): string | null {
    if (!url) return null;
    const id = this.extractYouTubeId(url);
    return id ? `https://img.youtube.com/vi/${id}/mqdefault.jpg` : null;
  }

  getInitial(member: Member): string {
    if (member.name_roman) return member.name_roman.charAt(0);
    return member.name.charAt(0).toUpperCase();
  }

  setHistoryView(view: 'timeline' | 'career') {
    this.historyView = view;
    this.analytics.trackEvent('member_view_toggle', {
      view,
      member_id: this.member?.id ?? '',
    });
  }

  trackSnsClick(platform: string) {
    const memberId = this.member?.id ?? '';
    this.analytics.trackEvent('sns_link_click', {
      platform,
      entity_type: 'member',
      entity_id: memberId,
      member_id: memberId,
    });
  }

  copyLink() {
    const id = this.member?.id ?? this.route.snapshot.paramMap.get('id')!;
    const url = siteUrl(memberPath(id));
    navigator.clipboard.writeText(url).then(() => {
      this.analytics.trackEvent('share_copy', { entity_type: 'member', entity_id: id, member_id: id });
      this.linkCopied = true;
      setTimeout(() => { this.linkCopied = false; }, 2000);
    });
  }

  formatDate(dateStr: string | null): string {
    if (!dateStr) return '—';
    const mmdd = dateStr.match(/^(\d{1,2})-(\d{1,2})$/);
    if (mmdd) return `${+mmdd[1]}月${+mmdd[2]}日`;
    // fallback for old YYYY-MM-DD data
    const full = dateStr.match(/^\d{4}-(\d{1,2})-(\d{1,2})$/);
    if (full) return `${+full[1]}月${+full[2]}日`;
    return '—';
  }

  hexToRgb(hex: string): string {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.substring(0, 2), 16) || 232;
    const g = parseInt(clean.substring(2, 4), 16) || 121;
    const b = parseInt(clean.substring(4, 6), 16) || 160;
    return `${r},${g},${b}`;
  }

  fallbackPortraitStyle(color: string | null): Record<string, string> {
    const rgb = this.hexToRgb(color || '#e879a0');
    return {
      'background': `linear-gradient(135deg, rgba(${rgb}, 0.15) 0%, rgba(124,108,242,0.1) 100%)`,
      'color': `rgba(${rgb}, 0.6)`,
      'box-shadow': `0 0 0 1px rgba(${rgb}, 0.2), 0 12px 40px rgba(${rgb}, 0.15)`
    };
  }

  nicknameChipStyle(color: string | null): Record<string, string> {
    const rgb = this.hexToRgb(color || '#e879a0');
    return {
      'color': 'var(--text-primary)',
      'background': `rgba(${rgb}, 0.12)`,
      'border': `1px solid rgba(${rgb}, 0.35)`,
    };
  }
}
