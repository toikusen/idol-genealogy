import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { MemberService } from '../../../core/member.service';
import { CompanyService } from '../../../core/company.service';
import { AdminRoleService } from '../../../core/admin-role.service';
import { SupabaseService } from '../../../core/supabase.service';
import { IgPhotoService } from '../../../core/ig-photo.service';
import { ProposalService } from '../../../core/proposal.service';
import { groupColorChanges, MemberGroupColor, MemberGroupColorsService } from '../../../core/member-group-colors.service';
import { Member, Company } from '../../../models';
import { PhotoUploadComponent } from '../../../shared/photo-upload/photo-upload.component';

@Component({
  selector: 'app-admin-members',
  standalone: true,
  imports: [CommonModule, FormsModule, PhotoUploadComponent],
  templateUrl: './admin-members.component.html',
})
export class AdminMembersComponent implements OnInit, OnDestroy {
  members: Member[] = [];
  private _searchQuery = '';
  get searchQuery() { return this._searchQuery; }
  set searchQuery(v: string) { this._searchQuery = v; this.currentPage = 1; }

  currentPage = 1;
  readonly pageSize = 50;

  get totalPages() { return Math.ceil(this.filteredMembers.length / this.pageSize); }

  get paginatedMembers(): Member[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredMembers.slice(start, start + this.pageSize);
  }

  get pageNumbers(): number[] {
    const total = this.totalPages;
    const cur = this.currentPage;
    const pages: number[] = [];
    for (let i = Math.max(1, cur - 2); i <= Math.min(total, cur + 2); i++) {
      pages.push(i);
    }
    return pages;
  }

  setPage(page: number) {
    if (page < 1 || page > this.totalPages) return;
    this.currentPage = page;
  }

  loading = true;
  showModal = false;
  editing: Partial<Member> = {};
  isEdit = false;
  saving = false;
  fetchingIg = false;
  igFetchError = '';
  error = '';
  private originalData: Record<string, any> = {};
  saveWarning = '';

  batchFetching = false;
  batchProgress = '';
  batchResult = '';
  isAdmin = false;
  allCompanies: Company[] = [];
  private _sub: Subscription;

  birthdateMonth = 0;
  birthdateDay = 0;

  /** Per-group colour exceptions of the member being edited (migration 128); null until loaded or when the table is missing. */
  groupColorGroups: { id: string; name: string }[] | null = null;
  groupColors: MemberGroupColor[] = [];
  private groupColorsBefore: MemberGroupColor[] = [];
  private groupColorNames: Record<string, string> = {};

  readonly months = Array.from({ length: 12 }, (_, i) => i + 1);
  get days(): number[] {
    const m = this.birthdateMonth;
    const max = m === 2 ? 29 : [4,6,9,11].includes(m) ? 30 : 31;
    return Array.from({ length: max }, (_, i) => i + 1);
  }

  constructor(
    private memberService: MemberService,
    private companyService: CompanyService,
    private adminRole: AdminRoleService,
    private route: ActivatedRoute,
    private supabase: SupabaseService,
    private igPhoto: IgPhotoService,
    private proposalService: ProposalService,
    private memberGroupColors: MemberGroupColorsService,
  ) {
    this._sub = this.adminRole.isAdmin$.subscribe(v => this.isAdmin = v);
  }

  ngOnDestroy(): void { this._sub.unsubscribe(); }

  async ngOnInit() {
    await this.load();
    this.companyService.getAll().then(c => { this.allCompanies = c; }).catch(() => {});
    const editId = this.route.snapshot.queryParamMap.get('editId');
    if (editId) {
      const m = this.members.find(m => m.id === editId);
      if (m) this.openEdit(m);
    }
  }

  get filteredMembers(): Member[] {
    const q = this.searchQuery.trim().toLowerCase();
    if (!q) return this.members;
    return this.members.filter(m =>
      m.name.toLowerCase().includes(q) ||
      (m.name_hiragana ?? '').toLowerCase().includes(q) ||
      (m.name_roman ?? '').toLowerCase().includes(q) ||
      (m.nickname ?? '').toLowerCase().includes(q) ||
      (m.emoji ?? '').includes(q)
    );
  }

  async load() {
    this.loading = true;
    try {
      this.members = await this.memberService.getAll();
    } finally {
      this.loading = false;
    }
  }

  openCreate() {
    this.editing = {};
    this.originalData = {};
    this.birthdateMonth = 0;
    this.birthdateDay = 0;
    this.isEdit = false;
    this.error = '';
    this.igFetchError = '';
    this.saveWarning = '';
    this.showModal = true;
  }

  openEdit(m: Member) {
    this.editing = { ...m };
    this.originalData = { ...m };
    this.isEdit = true;
    this.error = '';
    this.igFetchError = '';
    this.saveWarning = '';
    this.parseBirthdate(m.birthdate);
    this.showModal = true;
    this.loadGroupColors(m.id);
  }

  private async loadGroupColors(memberId: string) {
    this.groupColorGroups = null;
    this.groupColors = [];
    this.groupColorsBefore = [];
    this.groupColorNames = {};
    const edit = await this.memberGroupColors.forMember(memberId).catch(() => null);
    if (!edit || this.editing.id !== memberId) return;
    this.groupColorGroups = edit.groups;
    this.groupColorsBefore = edit.rows;
    this.groupColors = edit.rows.map(r => ({ ...r }));
    this.groupColorNames = edit.rowGroupNames;
  }

  /** Shown when there is a group to pick, or an old exception to see / remove. */
  get showGroupColors(): boolean {
    return !!this.groupColorGroups && (this.groupColorGroups.length > 0 || this.groupColorsBefore.length > 0 || this.groupColors.length > 0);
  }

  /** Groups not yet given an exception, for the "add" picker. */
  get groupsWithoutColor() {
    return (this.groupColorGroups ?? []).filter(g => !this.groupColors.some(r => r.group_id === g.id));
  }

  addGroupColor(groupId: string) {
    if (!groupId) return;
    this.groupColors = [...this.groupColors, { group_id: groupId, color: this.editing.color || '#e879a0', color_name: null }];
  }

  removeGroupColor(groupId: string) {
    this.groupColors = this.groupColors.filter(r => r.group_id !== groupId);
  }

  groupName(groupId: string) {
    return this.groupColorGroups?.find(g => g.id === groupId)?.name ?? this.groupColorNames[groupId] ?? groupId;
  }

  private parseBirthdate(value: string | null | undefined) {
    if (!value) { this.birthdateMonth = 0; this.birthdateDay = 0; return; }
    // MM-DD
    const mmdd = value.match(/^(\d{1,2})-(\d{1,2})$/);
    if (mmdd) { this.birthdateMonth = +mmdd[1]; this.birthdateDay = +mmdd[2]; return; }
    // YYYY-MM-DD (old data)
    const full = value.match(/^\d{4}-(\d{1,2})-(\d{1,2})$/);
    if (full) { this.birthdateMonth = +full[1]; this.birthdateDay = +full[2]; return; }
    this.birthdateMonth = 0; this.birthdateDay = 0;
  }

  async save() {
    if (!this.editing.name?.trim()) { this.error = '姓名為必填'; return; }
    // Combine month/day into MM-DD, or null if incomplete
    if (this.birthdateMonth && this.birthdateDay) {
      this.editing.birthdate = String(this.birthdateMonth).padStart(2, '0') + '-' + String(this.birthdateDay).padStart(2, '0');
    } else {
      this.editing.birthdate = null;
    }
    // A cleared input gives '', which fails maid_url's https:// check and the
    // photo_status/video_status enums. Blank means "no value" for every member field.
    for (const [key, value] of Object.entries(this.editing)) {
      if (value === '') (this.editing as any)[key] = null;
    }
    // Existing exceptions stay saveable even if their history row is no longer approved.
    const colorGroups = new Set([...(this.groupColorGroups ?? []).map(g => g.id), ...this.groupColorsBefore.map(r => r.group_id)]);
    const editColors = this.isEdit && !!this.editing.id && this.groupColorGroups !== null;
    if (editColors) {
      // Validate before the member is saved, so a bad colour never leaves a half-saved form.
      try { groupColorChanges(this.groupColorsBefore, this.groupColors, colorGroups); } catch (e: any) { this.error = e.message; return; }
    }
    this.saving = true;
    try {
      if (this.isEdit && this.editing.id) {
        await this.memberService.update(this.editing.id, this.editing);
        await this.proposalService.recordDirectEdit('members', this.editing.id, this.originalData, this.editing)
          .catch(e => { console.error('[EditHistory] Failed to record member edit:', e); this.saveWarning = '資料已儲存，但編輯紀錄寫入失敗'; setTimeout(() => { this.saveWarning = ''; }, 6000); });
        if (editColors) {
          try {
            await this.memberGroupColors.save(this.editing.id, this.groupColorsBefore, this.groupColors, colorGroups);
          } catch (e) {
            // The member is saved and its edit recorded: keep the form open so the colours can be retried.
            // A retry re-sends idempotent upserts / deletes, and records no second member edit.
            console.error('[MemberGroupColors] save failed:', e);
            this.originalData = { ...this.editing };
            this.error = '成員已儲存，團體代表色儲存失敗';
            // A failed list refresh must not overwrite the message above.
            await this.load().catch(e => console.error('[AdminMembers] reload failed:', e));
            return;
          }
        }
      } else {
        const newId = await this.memberService.create(this.editing);
        await this.proposalService.recordDirectEdit('members', newId, {}, this.editing, 'INSERT')
          .catch(e => { console.error('[EditHistory] Failed to record member create:', e); this.saveWarning = '資料已儲存，但編輯紀錄寫入失敗'; setTimeout(() => { this.saveWarning = ''; }, 6000); });
      }
      this.showModal = false;
      await this.load();
    } catch (e: any) {
      this.error = e.message || '儲存失敗';
    } finally { this.saving = false; }
  }

  formatBirthdate(value: string | null | undefined): string {
    if (!value) return '—';
    const mmdd = value.match(/^(\d{1,2})-(\d{1,2})$/);
    if (mmdd) return `${+mmdd[1]}月${+mmdd[2]}日`;
    const full = value.match(/^\d{4}-(\d{1,2})-(\d{1,2})$/);
    if (full) return `${+full[1]}月${+full[2]}日`;
    return value;
  }

  async fetchIgPhoto() {
    const igUrl = this.editing.instagram;
    if (!igUrl) return;
    this.fetchingIg = true;
    this.igFetchError = '';
    try {
      const result = await this.igPhoto.fetchPhotoUrl(igUrl);
      if (result.photo_url) {
        this.editing.photo_url = result.photo_url;
      } else {
        this.igFetchError = result.error ?? '抓取失敗';
      }
    } finally {
      this.fetchingIg = false;
    }
  }

  async batchFetchIgPhotos() {
    const targets = this.members.filter(m => !m.photo_url && m.instagram);
    if (targets.length === 0) { this.batchResult = '所有有 IG 帳號的成員都已有圖片。'; return; }
    if (!confirm(`找到 ${targets.length} 位成員沒有大頭貼，開始批量抓取？`)) return;

    this.batchFetching = true;
    this.batchResult = '';
    let ok = 0, fail = 0;

    for (let i = 0; i < targets.length; i++) {
      const m = targets[i];
      this.batchProgress = `(${i + 1}/${targets.length})`;
      try {
        const result = await this.igPhoto.fetchPhotoUrl(m.instagram!);
        if (result.photo_url) {
          await this.memberService.update(m.id, { photo_url: result.photo_url });
          await this.proposalService.recordDirectEdit('members', m.id, m, { ...m, photo_url: result.photo_url }).catch(e => console.error('[EditHistory] recordDirectEdit failed:', e));
          ok++;
        } else {
          fail++;
        }
      } catch {
        fail++;
      }
      // 避免太快被 IG 擋，每次間隔 1.5 秒
      if (i < targets.length - 1) await new Promise(r => setTimeout(r, 1500));
    }

    this.batchFetching = false;
    this.batchProgress = '';
    this.batchResult = `完成：成功 ${ok} 位，失敗 ${fail} 位。`;
    await this.load();
  }

  async delete(m: Member) {
    if (!confirm(`確定刪除「${m.name}」？若此成員有歷史記錄，刪除將失敗。`)) return;
    try {
      await this.memberService.delete(m.id);
      await this.load();
    } catch (e: any) {
      alert(e.message || '刪除失敗，請先刪除相關歷史記錄。');
    }
  }

  trackById(_index: number, item: { id: string }): string {
    return item.id;
  }
}
