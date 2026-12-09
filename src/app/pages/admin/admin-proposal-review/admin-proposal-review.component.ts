// src/app/pages/admin/admin-proposal-review/admin-proposal-review.component.ts
import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AttachedHistoryError, ProposalService } from '../../../core/proposal.service';
import { MemberService } from '../../../core/member.service';
import { GroupService } from '../../../core/group.service';
import { PROPOSAL_ALLOWED_FIELDS, FIELD_LABELS } from '../../../core/proposal-fields.config';
import { normalizeHistoryNameAtTime } from '../../../core/history-name-at-time.utils';
import { isReportProposal } from '../../../core/proposal-diff.utils';
import { Proposal } from '../../../models';

/** One-tap reject reasons; the contributor sees the note on /my-contributions. */
export const REJECT_REASONS = [
  '目前只收錄以台灣為主要活動地的團體與成員',
  '資料已存在，請到原本的頁面修改',
  '缺少可查證的來源（官方公告或社群貼文）',
  '內容與公開資料不符',
] as const;

@Component({
  selector: 'app-admin-proposal-review',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './admin-proposal-review.component.html',
})
export class AdminProposalReviewComponent implements OnInit {
  proposal: Proposal | null = null;
  /** Live target row, loaded only for report proposals (they carry no field data). */
  reportTarget: Record<string, any> | null = null;
  memberMap = new Map<string, string>();
  currentMemberNameMap = new Map<string, string>();
  groupMap = new Map<string, string>();
  loading = true;
  error = '';
  saving = false;
  rejectNote = '';
  /** Optional note shown to the contributor with an approval (IDOL-400). */
  approveNote = '';
  showRejectForm = false;
  readonly REJECT_REASONS = REJECT_REASONS;

  /** Editable copy of proposed_data for inline editing before approval */
  editedData: Record<string, any> = {};

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private proposalService: ProposalService,
    private memberService: MemberService,
    private groupService: GroupService,
  ) {}

  async ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id')!;
    try {
      this.proposal = await this.proposalService.getById(id);
      if (this.proposal) {
        // Deep copy: edits inside _history must not mutate proposed_data, or the hasEdits compare misses them.
        this.editedData = structuredClone(this.proposal.proposed_data);
        if (this.proposal.table_name === 'history' || this.proposal.proposed_data?.['_history']) {
          const [members, groups] = await Promise.all([
            this.memberService.getAll(),
            this.groupService.getAll(),
          ]);
          for (const m of members) {
            this.memberMap.set(m.id, m.name ?? m.name_roman ?? m.id);
            this.currentMemberNameMap.set(m.id, m.name);
          }
          for (const g of groups) {
            this.groupMap.set(g.id, g.name ?? g.name_jp ?? g.id);
          }
        }
        if (this.isReport && this.proposal.record_id) {
          // Best-effort: a deleted target just renders as "not found".
          this.reportTarget = await this.proposalService
            .getTargetRecord(this.proposal.table_name, this.proposal.record_id)
            .catch(() => null);
        }
      }
    } catch (e: any) {
      this.error = e.message ?? '載入失敗';
    } finally {
      this.loading = false;
    }
  }

  resolveId(field: string, value: any): string {
    if (field === 'member_id' && value && this.memberMap.has(value)) {
      return this.memberMap.get(value)!;
    }
    if (field === 'group_id' && value && this.groupMap.has(value)) {
      return this.groupMap.get(value)!;
    }
    return value ?? '—';
  }

  get historySubject(): string {
    // For DELETE proposals, use original_data; otherwise prefer proposed_data
    const src = (this.proposal?.operation === 'DELETE')
      ? (this.proposal?.original_data ?? {})
      : (this.proposal?.proposed_data ?? this.proposal?.original_data ?? {});
    const group = src['group_id'] ? (this.groupMap.get(src['group_id']) ?? src['group_id'])
      : (src['external_group_name'] ?? null);
    const member = src['member_id'] ? (this.memberMap.get(src['member_id']) ?? src['member_id']) : null;
    if (group && member) return `${group} · ${member}`;
    return group ?? member ?? '—';
  }

  /** Rows of a new-member proposal's attached first history entry, in display order. */
  get attachedHistoryEntries(): { key: string; label: string }[] {
    // Rows come from the submitted entry so clearing a field while editing keeps its input on screen.
    const submitted = this.proposal?.proposed_data?.['_history'];
    if (!this.editedData['_history'] || !submitted) return [];
    return PROPOSAL_ALLOWED_FIELDS['history']
      .filter(k => submitted[k] != null && submitted[k] !== '')
      .map(k => ({ key: k, label: FIELD_LABELS['history']?.[k] ?? k }));
  }

  removeAttachedHistory(): void {
    const { _history, ...rest } = this.editedData;
    this.editedData = rest;
  }

  get fields(): string[] {
    if (!this.proposal) return [];
    return PROPOSAL_ALLOWED_FIELDS[this.proposal.table_name] ?? [];
  }

  /** Free-text report with no field changes (song 「回報問題」). Nothing to apply. */
  get isReport(): boolean {
    return !!this.proposal && isReportProposal(this.proposal);
  }

  /** Key-value pairs from original_data for DELETE proposal display */
  get deleteOriginalEntries(): { key: string; value: any }[] {
    return this.entriesFrom(this.proposal?.original_data);
  }

  /** The reported row as it stands now, so the reviewer knows what was reported. */
  get reportTargetEntries(): { key: string; value: any }[] {
    return this.entriesFrom(this.reportTarget);
  }

  private entriesFrom(src: Record<string, any> | null | undefined): { key: string; value: any }[] {
    const data = src ?? {};
    return this.fields
      .filter(f => data[f] != null && data[f] !== '')
      .map(f => ({ key: f, value: data[f] }));
  }

  fieldLabel(field: string): string {
    if (!this.proposal) return field;
    return FIELD_LABELS[this.proposal.table_name]?.[field] ?? field;
  }

  original(field: string): any {
    return this.proposal?.original_data?.[field] ?? '';
  }

  proposed(field: string): any {
    return this.proposal?.proposed_data?.[field] ?? '';
  }

  isChanged(field: string): boolean {
    return JSON.stringify(this.original(field)) !== JSON.stringify(this.proposed(field));
  }

  tableLabel(t: string): string {
    return {
      members: '成員', groups: '團體', history: '歷程', companies: '公司',
      venues: '場地', member_songs: '成員歌曲', group_songs: '團體歌曲',
    }[t] ?? t;
  }

  async approve() {
    if (!this.proposal) return;
    this.saving = true;
    this.error = '';
    try {
      // DELETE proposals: never pass editedData (proposed_data is just { reason } metadata)
      let reviewedData: Record<string, any> | undefined;
      if (this.proposal.operation !== 'DELETE') {
        const normalizedData = this.withoutBlankAttachedFields(this.normalizedHistoryData(this.editedData));
        const hasEdits = JSON.stringify(normalizedData) !== JSON.stringify(this.proposal.proposed_data);
        reviewedData = hasEdits ? normalizedData : undefined;
      }
      await this.proposalService.approve(this.proposal, reviewedData, this.approveNote.trim() || undefined);
      this.router.navigate(['/admin/proposals']);
    } catch (e: any) {
      // The proposal is already approved server-side; hide the approve button so the member is not inserted twice.
      if (e instanceof AttachedHistoryError) this.proposal.status = 'approved';
      this.error = e.message ?? '操作失敗';
    } finally {
      this.saving = false;
    }
  }

  private withoutBlankAttachedFields(data: Record<string, any>): Record<string, any> {
    const h = data['_history'];
    if (!h) return data;
    const cleaned = Object.fromEntries(
      Object.entries(h)
        .map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])
        .filter(([, v]) => v != null && v !== '')
    );
    if (Object.keys(cleaned).length > 0) return { ...data, _history: cleaned };
    const { _history, ...rest } = data;
    return rest;
  }

  private normalizedHistoryData(data: Record<string, any>): Record<string, any> {
    if (
      this.proposal?.table_name !== 'history'
      || !Object.prototype.hasOwnProperty.call(data, 'name_at_time')
    ) {
      return data;
    }

    const memberId = data['member_id'] ?? this.proposal.original_data?.['member_id'];
    const currentMemberName = memberId ? this.currentMemberNameMap.get(memberId) : undefined;
    return {
      ...data,
      name_at_time: normalizeHistoryNameAtTime(data['name_at_time'], currentMemberName),
    };
  }

  async reject() {
    if (!this.proposal) return;
    this.saving = true;
    this.error = '';
    try {
      await this.proposalService.reject(this.proposal.id, this.rejectNote.trim() || undefined);
      this.router.navigate(['/admin/proposals']);
    } catch (e: any) {
      this.error = e.message ?? '操作失敗';
    } finally {
      this.saving = false;
    }
  }
}
